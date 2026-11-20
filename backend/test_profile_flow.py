import unittest
from uuid import uuid4

from fastapi.testclient import TestClient

import api
from agent import get_spending_summary


class LiveProfileFlowTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(api.app)
        self.user_id = f"{uuid4()}@example.test"
        self.profile = {
            "user_id": self.user_id,
            "user_name": "Test User",
            "account_age_months": 36,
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
        }

    def test_chat_tools_read_the_latest_submitted_profile(self):
        response = self.client.post("/generate-data", json=self.profile)
        self.assertEqual(response.status_code, 200)

        first_answer = get_spending_summary.invoke({"user_id": self.user_id})
        self.assertIn("$2100.00", first_answer)

        updated_profile = {**self.profile, "current_balance": 4200}
        response = self.client.post("/generate-data", json=updated_profile)
        self.assertEqual(response.status_code, 200)

        updated_answer = get_spending_summary.invoke({"user_id": self.user_id})
        self.assertIn("$4200.00", updated_answer)

    def test_inconsistent_account_status_returns_explanatory_validation(self):
        invalid_profile = {
            **self.profile,
            "current_balance": 11000,
            "account_status": "good",
        }
        response = self.client.post("/generate-data", json=invalid_profile)

        self.assertEqual(response.status_code, 422)
        self.assertIn("above the credit limit", response.text)

    def test_chat_requires_a_submitted_profile(self):
        response = self.client.post(
            "/chat",
            json={"user_id": self.user_id, "text": "What is my credit score?"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("update your profile", response.json()["reply"])


if __name__ == "__main__":
    unittest.main()
