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
            password_hash BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash BLOB PRIMARY KEY,
            email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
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
        """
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


def create_account(email: str, password: str) -> str | None:
    normalized_email = email.strip().lower()
    salt = secrets.token_bytes(16)
    password_hash = _hash_password(password, salt)
    with _connection() as connection:
        try:
            connection.execute(
                "INSERT INTO users (email, password_salt, password_hash) VALUES (?, ?, ?)",
                (normalized_email, salt, password_hash),
            )
        except sqlite3.IntegrityError:
            return None
    return create_session(normalized_email)


def authenticate(email: str, password: str) -> str | None:
    normalized_email = email.strip().lower()
    with _connection() as connection:
        user = connection.execute(
            "SELECT password_salt, password_hash FROM users WHERE email = ?",
            (normalized_email,),
        ).fetchone()
    if user is None:
        _hash_password(password, bytes(16))
        return None
    candidate_hash = _hash_password(password, user["password_salt"])
    if not hmac.compare_digest(candidate_hash, user["password_hash"]):
        return None
    return create_session(normalized_email)


def create_session(email: str) -> str:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("ascii")).digest()
    expires_at = int(time.time()) + SESSION_DURATION_SECONDS
    with _connection() as connection:
        connection.execute(
            "INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)",
            (token_hash, email, expires_at),
        )
    return token


def get_session_email(token: str) -> str | None:
    token_hash = hashlib.sha256(token.encode("ascii")).digest()
    with _connection() as connection:
        session = connection.execute(
            "SELECT email, expires_at FROM sessions WHERE token_hash = ?",
            (token_hash,),
        ).fetchone()
        if session is None:
            return None
        if session["expires_at"] <= int(time.time()):
            connection.execute(
                "DELETE FROM sessions WHERE token_hash = ?", (token_hash,)
            )
            return None
        return str(session["email"])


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
