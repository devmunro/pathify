from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, field_validator


class GoogleLoginSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_token: str = Field(min_length=1, max_length=8_192)
    # Google may require the matching nonce when exchanging its ID token.
    nonce: str | None = Field(default=None, min_length=1, max_length=256)


class EmailLoginSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=1_024)


class EmailRegistrationSchema(EmailLoginSchema):
    password: SecretStr = Field(min_length=12, max_length=1_024)
    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def normalized_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Name is required")
        return value.strip()
