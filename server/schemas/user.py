from pydantic import BaseModel, ConfigDict, EmailStr, Field
from typing import Optional
from datetime import datetime

class UserBase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    profile_picture: Optional[str] = Field(default=None, max_length=2_048)
    bio: Optional[str] = Field(default=None, max_length=1_000)
    location: Optional[str] = Field(default=None, max_length=200)
    units: str = Field(default="metric", pattern="^(metric|imperial)$")
    faved_hike_ids: list[str] = Field(default_factory=list, max_length=1_000)
    role: str = "user"

class UserCreate(UserBase):
    password: Optional[str] = None
    provider: str = "local"  # "google", "local", "dev"
    google_id: Optional[str] = None

class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    profile_picture: Optional[str] = Field(default=None, max_length=2_048)
    bio: Optional[str] = Field(default=None, max_length=1_000)
    location: Optional[str] = Field(default=None, max_length=200)
    units: Optional[str] = Field(default=None, pattern="^(metric|imperial)$")

class UserOut(UserBase):
    id: str
    created_at: datetime
    last_login: datetime
    provider: str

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
