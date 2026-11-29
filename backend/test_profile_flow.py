import os
import tempfile
import unittest
from uuid import uuid4
from unittest.mock import patch

from fastapi.testclient import TestClient

import api
from agent import get_spending_summary
from auth_store import get_history


class LiveProfileFlowTests(unittest.TestCase):
    def setUp(self):
        self.database_directory = tempfile.TemporaryDirectory()
        self.environment = patch.dict(
            os.environ,
            {
                "LUCI_DATABASE_PATH": os.path.join(
                    self.database_directory.name, "test.sqlite3"
                )
            },
        )
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.addCleanup(self.database_directory.cleanup)
        self.client = TestClient(api.app)
        self.user_id = f"{uuid4()}@example.test"
        signup = self.client.post(
            "/auth/signup",
            json={"email": self.user_id, "password": "secure-test-password"},
        )
        self.assertEqual(signup.status_code, 201)
        self.headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}
        self.profile = {
            "user_id": self.user_id,
            "user_name": "Test User",
            "account_age_months": 36,
            "credit_history_months": 60,
            "credit_account_types": ["credit_card", "student_loan"],
            "credit_limit": 10000,
            "current_balance": 2100,
            "on_time_payments": 30,
            "late_payments": 1,
            "num_open_accounts": 2,
            "hard_inquiries_last_12mo": 1,
            "avg_monthly_spend": 450,
            "annual_fee": 95,
            "apr": 19.99,
            "rewards_rate": 1.5,
            "age": 25,
            "country": "US",
            "annual_income": 50000,
            "num_cards": 2,
            "account_status": "good",
            "autopay_on": True,
            "subscriptions_monthly": 25,
            "subscription_details": "Video service $12.99; Music service $10.99",
        }

    def test_chat_tools_read_the_latest_submitted_profile(self):
        response = self.client.post(
            "/generate-data", json=self.profile, headers=self.headers
        )
        self.assertEqual(response.status_code, 200)

        first_answer = get_spending_summary.invoke({"user_id": self.user_id})
        self.assertIn("$2100.00", first_answer)

        updated_profile = {**self.profile, "current_balance": 4200}
        response = self.client.post(
            "/generate-data", json=updated_profile, headers=self.headers
        )
        self.assertEqual(response.status_code, 200)

        updated_answer = get_spending_summary.invoke({"user_id": self.user_id})
        self.assertIn("$4200.00", updated_answer)

    def test_inconsistent_account_status_returns_explanatory_validation(self):
        invalid_profile = {
            **self.profile,
            "current_balance": 11000,
            "account_status": "good",
        }
        response = self.client.post(
            "/generate-data", json=invalid_profile, headers=self.headers
        )

        self.assertEqual(response.status_code, 422)
        self.assertIn("above the credit limit", response.text)

    def test_chat_requires_a_submitted_profile(self):
        response = self.client.post(
            "/chat",
            json={"text": "What is my credit score?"},
            headers=self.headers,
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("update your profile", response.json()["reply"])

    def test_authentication_rejects_bad_credentials_and_requires_a_session(self):
        login = self.client.post(
            "/auth/login",
            json={"email": self.user_id, "password": "incorrect-password"},
        )
        self.assertEqual(login.status_code, 401)
        unauthenticated = self.client.get("/history")
        self.assertEqual(unauthenticated.status_code, 401)

    def test_login_creates_a_revocable_session(self):
        login = self.client.post(
            "/auth/login",
            json={"email": self.user_id, "password": "secure-test-password"},
        )
        self.assertEqual(login.status_code, 200)
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        self.assertEqual(self.client.get("/history", headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/auth/logout", headers=headers).status_code, 204)
        self.assertEqual(self.client.get("/history", headers=headers).status_code, 401)

    def test_history_is_persisted_and_isolated_between_users(self):
        response = self.client.post(
            "/chat", json={"text": "hi"}, headers=self.headers
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [message["role"] for message in get_history(self.user_id)],
            ["user", "assistant"],
        )

        other_email = f"{uuid4()}@example.test"
        other_signup = self.client.post(
            "/auth/signup",
            json={"email": other_email, "password": "different-password"},
        )
        other_headers = {
            "Authorization": f"Bearer {other_signup.json()['access_token']}"
        }
        other_history = self.client.get("/history", headers=other_headers)
        self.assertEqual(other_history.json()["messages"], [])
        own_history = self.client.get("/history", headers=self.headers)
        self.assertEqual(len(own_history.json()["messages"]), 2)

    def test_signup_rejects_duplicate_email_and_short_password(self):
        duplicate = self.client.post(
            "/auth/signup",
            json={"email": self.user_id, "password": "another-password"},
        )
        short_password = self.client.post(
            "/auth/signup",
            json={"email": f"{uuid4()}@example.test", "password": "short"},
        )
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(short_password.status_code, 422)

    def test_profile_identity_comes_from_the_authenticated_session(self):
        spoofed_profile = {
            **self.profile,
            "user_id": f"{uuid4()}@example.test",
        }
        response = self.client.post(
            "/generate-data", json=spoofed_profile, headers=self.headers
        )
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(api.get_profile(self.user_id))
        self.assertIsNone(api.get_profile(spoofed_profile["user_id"]))

    def test_profile_rejects_invalid_history_age_and_duplicate_account_types(self):
        invalid_history = {
            **self.profile,
            "credit_history_months": self.profile["account_age_months"] - 1,
        }
        duplicate_types = {
            **self.profile,
            "credit_account_types": ["credit_card", "credit_card"],
        }
        history_response = self.client.post(
            "/generate-data", json=invalid_history, headers=self.headers
        )
        types_response = self.client.post(
            "/generate-data", json=duplicate_types, headers=self.headers
        )
        self.assertEqual(history_response.status_code, 422)
        self.assertIn("at least as long", history_response.text)
        self.assertEqual(types_response.status_code, 422)
        self.assertIn("only once", types_response.text)

    def test_older_profile_requests_still_use_safe_defaults_for_new_fields(self):
        legacy_profile = {
            key: value
            for key, value in self.profile.items()
            if key not in {
                "credit_history_months",
                "credit_account_types",
                "subscription_details",
            }
        }
        response = self.client.post(
            "/generate-data", json=legacy_profile, headers=self.headers
        )
        self.assertEqual(response.status_code, 200)
        saved = api.get_profile(self.user_id)
        self.assertIsNotNone(saved)
        self.assertEqual(saved["credit_account_types"], [])
        self.assertEqual(saved["subscription_details"], "")

    def test_chat_answers_supported_profile_questions_without_model_guessing(self):
        response = self.client.post(
            "/generate-data", json=self.profile, headers=self.headers
        )
        self.assertEqual(response.status_code, 200)

        questions = {
            "What is my credit mix?": (
                "2 open credit accounts",
                "credit cards and student loans",
            ),
            "What is my credit history length?": (
                "60 months (5.0 years)",
            ),
            "What is my monthly subscription cost?": (
                "$25.00/month ($300.00/year)",
                "$95.00, separate",
                "Video service $12.99; Music service $10.99",
            ),
        }
        with patch.object(api.agent, "ainvoke") as model:
            for question, expected_phrases in questions.items():
                with self.subTest(question=question):
                    answer = self.client.post(
                        "/chat",
                        json={"text": question},
                        headers=self.headers,
                    )
                    self.assertEqual(answer.status_code, 200)
                    for phrase in expected_phrases:
                        self.assertIn(phrase, answer.json()["reply"])
            model.ainvoke.assert_not_called()


if __name__ == "__main__":
    unittest.main()
