import json
from typing import Mapping, TypeAlias

from auth_store import _connection

ProfileValue: TypeAlias = str | int | float | bool | list[str] | None
UserProfile: TypeAlias = dict[str, ProfileValue]


def save_profile(user_id: str, profile: Mapping[str, ProfileValue]) -> None:
    with _connection() as connection:
        connection.execute(
            "INSERT INTO profiles (email, profile_json) VALUES (?, ?) "
            "ON CONFLICT(email) DO UPDATE SET profile_json = excluded.profile_json",
            (user_id, json.dumps(dict(profile))),
        )


def get_profile(user_id: str) -> UserProfile | None:
    with _connection() as connection:
        row = connection.execute(
            "SELECT profile_json FROM profiles WHERE email = ?", (user_id,)
        ).fetchone()
    if row is None:
        return None
    profile = json.loads(row["profile_json"])
    if not isinstance(profile, dict):
        raise ValueError(f"Stored profile for {user_id} is not a JSON object.")
    return profile
