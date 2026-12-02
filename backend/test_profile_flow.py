import asyncio
import os
import sqlite3
import tempfile
import unittest
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import patch

from fastapi.testclient import TestClient

import auth_store
import api
from agent import CURRENT_USER, get_spending_summary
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

        context_token = CURRENT_USER.set(self.user_id)
        try:
            first_answer = get_spending_summary.invoke({})
            self.assertIn("$2100.00", first_answer)

            updated_profile = {**self.profile, "current_balance": 4200}
            response = self.client.post(
                "/generate-data", json=updated_profile, headers=self.headers
            )
            self.assertEqual(response.status_code, 200)

            updated_answer = get_spending_summary.invoke({})
            self.assertIn("$4200.00", updated_answer)
        finally:
            CURRENT_USER.reset(context_token)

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

    def test_chat_stream_emits_model_text_and_persists_the_complete_reply(self):
        profile_response = self.client.post(
            "/generate-data", json=self.profile, headers=self.headers
        )
        self.assertEqual(profile_response.status_code, 200)

        async def fake_stream(*args, **kwargs):
            yield SimpleNamespace(content="A streamed "), {"langgraph_node": "model"}
            yield SimpleNamespace(content="reply."), {"langgraph_node": "model"}

        with patch.object(api.agent, "astream", fake_stream):
            response = self.client.post(
                "/chat/stream",
                json={
                    "text": (
                        "Can you explain how credit utilization may influence someone's "
                        "financial options when applying for a mortgage or other major loan?"
                    )
                },
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "text/event-stream; charset=utf-8")
        self.assertIn('"type": "chunk", "text": "A streamed "', response.text)
        self.assertIn('"type": "chunk", "text": "reply."', response.text)
        self.assertIn('"type": "done", "reply": "A streamed reply."', response.text)
        self.assertEqual(get_history(self.user_id)[-1]["text"], "A streamed reply.")

    def test_chat_stream_replaces_partial_text_with_the_timeout_reply(self):
        profile_response = self.client.post(
            "/generate-data", json=self.profile, headers=self.headers
        )
        self.assertEqual(profile_response.status_code, 200)

        async def fake_stream(*args, **kwargs):
            yield SimpleNamespace(content="Partial text"), {"langgraph_node": "model"}
            await asyncio.sleep(10)

        with patch.object(api, "AGENT_TIMEOUT_SECONDS", 0.2), patch.object(
            api.agent, "astream", fake_stream
        ):
            response = self.client.post(
                "/chat/stream",
                json={
                    "text": (
                        "Can you explain how credit utilization may influence someone's "
                        "financial options when applying for a mortgage or other major loan?"
                    )
                },
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 200)
        self.assertIn('"type": "chunk", "text": "Partial text"', response.text)
        self.assertIn(api.TIMEOUT_REPLY, response.text)
        self.assertEqual(get_history(self.user_id)[-1]["text"], api.TIMEOUT_REPLY)

    def test_authentication_rejects_bad_credentials_and_requires_a_session(self):
        login = self.client.post(
            "/auth/login",
            json={"email": self.user_id, "password": "incorrect-password"},
        )
        self.assertEqual(login.status_code, 401)
        unauthenticated = self.client.get("/history")
        self.assertEqual(unauthenticated.status_code, 401)

    def test_transcription_requires_an_authenticated_session(self):
        response = self.client.post(
            "/transcribe",
            files={"file": ("question.webm", b"audio", "audio/webm")},
        )
        self.assertEqual(response.status_code, 401)

    def test_transcription_accepts_authenticated_multipart_audio(self):
        with patch.object(
            api, "_transcribe_audio", return_value="Test transcript"
        ) as transcribe:
            response = self.client.post(
                "/transcribe",
                files={"file": ("question.webm", b"audio", "audio/webm")},
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"text": "Test transcript"})
        transcribe.assert_called_once()

    def test_transcription_rejects_empty_audio(self):
        with patch.object(api, "_transcribe_audio") as transcribe:
            response = self.client.post(
                "/transcribe",
                files={"file": ("question.webm", b"", "audio/webm")},
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 400)
        transcribe.assert_not_called()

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

    def test_admin_can_view_users_history_and_update_synced_profiles(self):
        admin_email = "admin@example.test"
        with patch.dict(os.environ, {"LUCI_ADMIN_EMAILS": admin_email}):
            unlisted_admin_signup = self.client.post(
                "/auth/signup",
                json={
                    "email": f"{uuid4()}@example.test",
                    "password": "secure-admin-password",
                    "account_type": "admin",
                },
            )
            self.assertEqual(unlisted_admin_signup.status_code, 403)

            signup = self.client.post(
                "/auth/signup",
                json={
                    "email": admin_email,
                    "password": "secure-admin-password",
                    "account_type": "admin",
                },
            )
            self.assertEqual(signup.status_code, 201)
            self.assertEqual(signup.json()["role"], "admin")
            admin_headers = {
                "Authorization": f"Bearer {signup.json()['access_token']}"
            }

            response = self.client.get("/admin/users", headers=admin_headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(
                [user["email"] for user in response.json()["users"]],
                [self.user_id],
            )
            self.assertEqual(
                self.client.get("/admin/users", headers=self.headers).status_code,
                403,
            )

            self.client.post("/chat", json={"text": "hi"}, headers=self.headers)
            history = self.client.get(
                f"/admin/users/{self.user_id}/history", headers=admin_headers
            )
            self.assertEqual(history.status_code, 200)
            self.assertEqual(len(history.json()["messages"]), 2)
            self.assertIn("created_at", history.json()["messages"][0])

            update = self.client.put(
                f"/admin/users/{self.user_id}/profile",
                json=self.profile,
                headers=admin_headers,
            )
            self.assertEqual(update.status_code, 200)
            self.assertEqual(
                self.client.get("/profile", headers=self.headers).json()["profile"][
                    "user_name"
                ],
                self.profile["user_name"],
            )
            self.assertEqual(
                self.client.get(
                    f"/admin/users/{admin_email}/history", headers=admin_headers
                ).status_code,
                404,
            )

        self.assertEqual(self.client.get("/admin/users", headers=admin_headers).status_code, 403)

    def test_google_sign_in_creates_a_standard_user_and_rejects_admin_email(self):
        admin_email = "admin@example.test"
        google_email = "google@example.test"
        claims = {
            "email": google_email,
            "email_verified": True,
            "sub": "google-subject-123",
        }
        with patch.dict(
            os.environ,
            {
                "LUCI_ADMIN_EMAILS": admin_email,
                "GOOGLE_OAUTH_CLIENT_ID": "web-client-id",
            },
        ), patch.object(api, "verify_google_id_token", return_value=claims):
            response = self.client.post(
                "/auth/google", json={"id_token": "verified-google-token"}
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["role"], "user")
            self.assertTrue(response.json()["is_new_user"])
            returning_response = self.client.post(
                "/auth/google", json={"id_token": "verified-google-token"}
            )
            self.assertEqual(returning_response.status_code, 200)
            self.assertFalse(returning_response.json()["is_new_user"])
            google_headers = {
                "Authorization": f"Bearer {response.json()['access_token']}"
            }
            self.assertEqual(
                self.client.get("/admin/users", headers=google_headers).status_code,
                403,
            )

            admin_claims = {**claims, "email": admin_email, "sub": "admin-subject"}
            with patch.object(api, "verify_google_id_token", return_value=admin_claims):
                blocked = self.client.post(
                    "/auth/google", json={"id_token": "verified-google-token"}
                )
            self.assertEqual(blocked.status_code, 403)

    def test_google_token_must_be_verified_by_google_for_the_configured_client(self):
        claims = {
            "email": "google@example.test",
            "email_verified": False,
            "sub": "google-subject-123",
        }
        with patch.dict(
            os.environ, {"GOOGLE_OAUTH_CLIENT_ID": "web-client-id"}
        ), patch.object(
            api.id_token, "verify_oauth2_token", return_value=claims
        ) as verify_token:
            response = self.client.post(
                "/auth/google", json={"id_token": "unverified-id-token"}
            )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(verify_token.call_args.args[0], "unverified-id-token")
        self.assertEqual(verify_token.call_args.kwargs["audience"], "web-client-id")

    def test_existing_auth_database_is_migrated_without_losing_local_accounts(self):
        email = "legacy@example.test"
        password = "legacy-test-password"
        with tempfile.TemporaryDirectory() as directory:
            database_path = os.path.join(directory, "legacy.sqlite3")
            salt = bytes(16)
            password_hash = auth_store._hash_password(password, salt)
            connection = sqlite3.connect(database_path)
            try:
                with connection:
                    connection.executescript(
                        """
                        CREATE TABLE users (
                            email TEXT PRIMARY KEY,
                            password_salt BLOB NOT NULL,
                            password_hash BLOB NOT NULL
                        );
                        CREATE TABLE sessions (
                            token_hash BLOB PRIMARY KEY,
                            email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
                            expires_at INTEGER NOT NULL
                        );
                        CREATE TABLE chat_history (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
                            role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
                            text TEXT NOT NULL,
                            created_at TEXT NOT NULL DEFAULT
                                (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
                        );
                        """
                    )
                    connection.execute(
                        "INSERT INTO users (email, password_salt, password_hash) "
                        "VALUES (?, ?, ?)",
                        (email, salt, password_hash),
                    )
            finally:
                connection.close()

            with patch.dict(
                os.environ,
                {"LUCI_DATABASE_PATH": database_path, "LUCI_ADMIN_EMAILS": ""},
            ):
                authentication = auth_store.authenticate(email, password)
                self.assertIsNotNone(authentication)
                token, role = authentication
                self.assertEqual(role, "user")
                identity = auth_store.get_session_identity(token)
                self.assertEqual(identity["email"], email)
                self.assertEqual(identity["auth_method"], "local")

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
