from pydantic import BaseModel


class TransitionBody(BaseModel):
    to: str
    note: str | None = None
