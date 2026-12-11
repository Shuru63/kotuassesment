from pydantic import BaseModel


class TicketItemInput(BaseModel):
    line_item_id: int
    quantity: int


class CreateTicketRequest(BaseModel):
    order_id: int
    type: str
    reason: str
    items: list[TicketItemInput]
    note: str | None = None
