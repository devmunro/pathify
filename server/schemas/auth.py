from pydantic import BaseModel, ConfigDict, Field

class GoogleLoginSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_token: str = Field(min_length=1, max_length=8_192)
