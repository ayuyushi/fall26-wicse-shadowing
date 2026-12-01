import hashlib
import hmac
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

PASSWORD_ITERATIONS = 310_000
SESSION_DURATION_SECONDS = 60 * 60 * 24 * 30


def _connect() -> sqlite3.Connection:
    database_path = Path(
        os.environ.get("LUCI_DATABASE_PATH", Path(__file__).with_name("luci.sqlite3"))
    )
    database_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(database_path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            email TEXT PRIMARY KEY,
            password_salt BLOB NOT NULL,
            password_hash BLOB NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            google_subject TEXT
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash BLOB PRIMARY KEY,
            email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL,
            auth_method TEXT NOT NULL DEFAULT 'local'
        );
        CREATE TABLE IF NOT EXISTS chat_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
            role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
            text TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS chat_history_email_id
            ON chat_history(email, id);
        CREATE TABLE IF NOT EXISTS profiles (
            email TEXT PRIMARY KEY REFERENCES users(email) ON DELETE CASCADE,
            profile_json TEXT NOT NULL
        );
        """
    )
    user_columns = {
        str(row["name"]) for row in connection.execute("PRAGMA table_info(users)")
    }
    if "role" not in user_columns:
        connection.execute(
            "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'"
        )
    if "google_subject" not in user_columns:
        connection.execute("ALTER TABLE users ADD COLUMN google_subject TEXT")
    session_columns = {
        str(row["name"]) for row in connection.execute("PRAGMA table_info(sessions)")
    }
    if "auth_method" not in session_columns:
        connection.execute(
            "ALTER TABLE sessions ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'local'"
        )
    connection.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS users_google_subject "
        "ON users(google_subject) WHERE google_subject IS NOT NULL"
    )
    return connection


@contextmanager
def _connection() -> Iterator[sqlite3.Connection]:
    connection = _connect()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def _hash_password(password: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )


def admin_emails() -> set[str]:
    return {
        email.strip().lower()
        for email in os.environ.get("LUCI_ADMIN_EMAILS", "").split(",")
        if email.strip()
    }


def create_account(email: str, password: str, role: str = "user") -> str | None:
    normalized_email = email.strip().lower()
    if role not in {"user", "admin"}:
        raise ValueError("Unsupported account role.")
    if (role == "admin") != (normalized_email in admin_emails()):
        return None
    salt = secrets.token_bytes(16)
    password_hash = _hash_password(password, salt)
    with _connection() as connection:
        try:
            connection.execute(
                "INSERT INTO users (email, password_salt, password_hash, role) "
                "VALUES (?, ?, ?, ?)",
                (normalized_email, salt, password_hash, role),
            )
        except sqlite3.IntegrityError:
            return None
    return create_session(normalized_email, "local")


def authenticate(
    email: str, password: str, account_type: str = "user"
) -> tuple[str, str] | None:
    normalized_email = email.strip().lower()
    with _connection() as connection:
        user = connection.execute(
            "SELECT password_salt, password_hash, role, google_subject "
            "FROM users WHERE email = ?",
            (normalized_email,),
        ).fetchone()
    if user is None:
        _hash_password(password, bytes(16))
        return None
    candidate_hash = _hash_password(password, user["password_salt"])
    if not hmac.compare_digest(candidate_hash, user["password_hash"]):
        return None
    is_allowlisted = normalized_email in admin_emails()
    if account_type == "admin":
        if not is_allowlisted or user["google_subject"] is not None:
            return None
        if user["role"] != "admin":
            with _connection() as connection:
                connection.execute(
                    "UPDATE users SET role = 'admin' WHERE email = ?",
                    (normalized_email,),
                )
        role = "admin"
    else:
        if user["role"] == "admin" or is_allowlisted:
            return None
        role = "user"
    return create_session(normalized_email, "local"), role


def create_session(email: str, auth_method: str = "local") -> str:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("ascii")).digest()
    expires_at = int(time.time()) + SESSION_DURATION_SECONDS
    with _connection() as connection:
        connection.execute(
            "INSERT INTO sessions (token_hash, email, expires_at, auth_method) "
            "VALUES (?, ?, ?, ?)",
            (token_hash, email, expires_at, auth_method),
        )
    return token


def create_google_session(email: str, subject: str) -> tuple[str, bool] | None:
    normalized_email = email.strip().lower()
    if normalized_email in admin_emails():
        return None
    with _connection() as connection:
        by_subject = connection.execute(
            "SELECT email FROM users WHERE google_subject = ?", (subject,)
        ).fetchone()
        if by_subject is not None and by_subject["email"] != normalized_email:
            return None

        user = connection.execute(
            "SELECT role, google_subject FROM users WHERE email = ?",
            (normalized_email,),
        ).fetchone()
        is_new_user = user is None
        if user is not None:
            if user["role"] == "admin":
                return None
            if (
                user["google_subject"] is not None
                and user["google_subject"] != subject
            ):
                return None
            connection.execute(
                "UPDATE users SET google_subject = ? WHERE email = ?",
                (subject, normalized_email),
            )
        else:
            salt = secrets.token_bytes(16)
            unusable_password = secrets.token_urlsafe(48)
            password_hash = _hash_password(unusable_password, salt)
            connection.execute(
                "INSERT INTO users "
                "(email, password_salt, password_hash, role, google_subject) "
                "VALUES (?, ?, ?, 'user', ?)",
                (normalized_email, salt, password_hash, subject),
            )
    return create_session(normalized_email, "google"), is_new_user


def get_session_identity(token: str) -> dict[str, str] | None:
    token_hash = hashlib.sha256(token.encode("ascii")).digest()
    with _connection() as connection:
        session = connection.execute(
            "SELECT sessions.email, sessions.auth_method, users.role, "
            "sessions.expires_at FROM sessions "
            "JOIN users ON users.email = sessions.email "
            "WHERE sessions.token_hash = ?",
            (token_hash,),
        ).fetchone()
        if session is None:
            return None
        if session["expires_at"] <= int(time.time()):
            connection.execute(
                "DELETE FROM sessions WHERE token_hash = ?", (token_hash,)
            )
            return None
        return {
            "email": str(session["email"]),
            "role": str(session["role"]),
            "auth_method": str(session["auth_method"]),
        }


def get_session_email(token: str) -> str | None:
    identity = get_session_identity(token)
    return identity["email"] if identity is not None else None


def delete_session(token: str) -> None:
    token_hash = hashlib.sha256(token.encode("ascii")).digest()
    with _connection() as connection:
        connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))


def save_exchange(email: str, question: str, reply: str) -> None:
    with _connection() as connection:
        connection.executemany(
            "INSERT INTO chat_history (email, role, text) VALUES (?, ?, ?)",
            [(email, "user", question), (email, "assistant", reply)],
        )


def get_history(email: str) -> list[dict[str, str]]:
    with _connection() as connection:
        rows = connection.execute(
            "SELECT role, text, created_at FROM chat_history "
            "WHERE email = ? ORDER BY id",
            (email,),
        ).fetchall()
    return [
        {
            "role": str(row["role"]),
            "text": str(row["text"]),
            "created_at": str(row["created_at"]),
        }
        for row in rows
    ]


def list_users() -> list[dict[str, str]]:
    with _connection() as connection:
        rows = connection.execute(
            "SELECT email, role FROM users ORDER BY email"
        ).fetchall()
    return [
        {"email": str(row["email"]), "role": str(row["role"])}
        for row in rows
    ]
