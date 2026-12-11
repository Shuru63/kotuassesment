import httpx

from app.core.config import get_settings
from app.core.errors import AppError
from app.services.http_client import get_http_client

RAZORPAY_TIMEOUT_SECONDS = 10.0


async def create_razorpay_refund(payment_id: str | None, amount_paise: int, ticket_id: int) -> str:
    if not payment_id:
        raise AppError(502, "REFUND_FAILED", "Order has no Razorpay payment_id")

    settings = get_settings()
    url = f"{settings.razorpay_api_url.rstrip('/')}/payments/{payment_id}/refund"
    payload = {
        "amount": amount_paise,
        "notes": {"ticket_id": ticket_id},
    }

    try:
        async with get_http_client() as client:
            resp = await client.post(url, json=payload, timeout=RAZORPAY_TIMEOUT_SECONDS)
    except (httpx.TimeoutException, httpx.HTTPError) as exc:
        raise AppError(502, "REFUND_FAILED", f"Razorpay request failed: {exc}") from exc

    if resp.status_code < 200 or resp.status_code >= 300:
        raise AppError(502, "REFUND_FAILED", f"Razorpay returned HTTP {resp.status_code}")

    try:
        data = resp.json()
    except ValueError as exc:
        raise AppError(502, "REFUND_FAILED", "Razorpay returned invalid JSON") from exc

    refund_id = data.get("id")
    if not isinstance(refund_id, str) or not refund_id:
        raise AppError(502, "REFUND_FAILED", "Razorpay response missing refund id")

    return refund_id
