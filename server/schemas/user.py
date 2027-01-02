from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from typing import Annotated, Literal, Optional
from datetime import datetime

Identifier = Annotated[str, Field(min_length=1, max_length=128)]
UnitSystem = Literal["metric", "imperial"]


def normalize_unit_system(value: object) -> UnitSystem:
    """Keep legacy/missing profile documents readable without widening the API."""
    return "imperial" if value == "imperial" else "metric"


class UserBase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    profile_picture: Optional[str] = Field(default=None, max_length=2_048)
    bio: Optional[str] = Field(default=None, max_length=1_000)
    location: Optional[str] = Field(default=None, max_length=200)
    units: UnitSystem = "metric"
    faved_hike_ids: list[Identifier] = Field(default_factory=list, max_length=1_000)
    role: Literal["user", "editor", "admin"] = "user"

class UserCreate(UserBase):
    password: Optional[str] = Field(default=None, min_length=8, max_length=1_024)
    provider: Literal["google", "local", "dev"] = "local"
    google_id: Optional[Identifier] = None

class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    profile_picture: Optional[str] = Field(default=None, max_length=2_048)
    bio: Optional[str] = Field(default=None, max_length=1_000)
    location: Optional[str] = Field(default=None, max_length=200)
    units: Optional[UnitSystem] = None

    @field_validator("units", mode="before")
    @classmethod
    def reject_null_units(cls, value):
        if value is None:
            raise ValueError("units must be metric or imperial")
        return value

class UserOut(UserBase):
    id: str
    created_at: datetime
    last_login: datetime
    provider: str
    email_verified: bool = False

    model_config = {
        "from_attributes": True,
        "json_schema_extra": {
            "example": {
                "id": "68da8ca9de8c84d77af2e156",
                "email": "hiker@example.com",
                "name": "Jane Hiker",
                "profile_picture": "https://example.com/pic.jpg",
                "bio": "Love the outdoors!",
                "location": "Colorado, USA",
                "units": "metric",
                "role": "editor",
                "created_at": "2025-09-29T13:42:01Z",
                "last_login": "2025-09-30T10:00:00Z",
                "provider": "google"
            }
        }
    }
