from threading import RLock
from typing import Mapping, TypeAlias

ProfileValue: TypeAlias = str | int | float | bool | list[str] | None
UserProfile: TypeAlias = dict[str, ProfileValue]

_profiles: dict[str, UserProfile] = {}
_profiles_lock = RLock()


def save_profile(user_id: str, profile: Mapping[str, ProfileValue]) -> None:
    with _profiles_lock:
        _profiles[user_id] = dict(profile)


def get_profile(user_id: str) -> UserProfile | None:
    with _profiles_lock:
        profile = _profiles.get(user_id)
        if profile is None:
            return None
        return {
            key: value.copy() if isinstance(value, list) else value
            for key, value in profile.items()
        }
