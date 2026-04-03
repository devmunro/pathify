from pydantic import BaseModel, EmailStr
from typing import Optional
from datetime import datetime

class UserBase(BaseModel):
    email: EmailStr
    name: str
    profile_picture: Optional[str] = None
    bio: Optional[str] = None
    location: Optional[str] = None
    units: str = "metric"  # "metric" or "imperial"
    faved_hike_ids: list[str] = []
    role: str = "user"

class UserCreate(UserBase):
    password: Optional[str] = None
    provider: str = "local"  # "google", "local", "dev"
    google_id: Optional[str] = None

class UserUpdate(BaseModel):
    name: Optional[str] = None
    profile_picture: Optional[str] = None
    bio: Optional[str] = None
    location: Optional[str] = None
    units: Optional[str] = None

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
