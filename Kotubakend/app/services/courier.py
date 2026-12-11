import asyncio
from typing import Any

import httpx

from app.core.config import get_settings
from app.services.http_client import get_http_client

DELIVERY_PINCODE = "121001"
COURIER_TIMEOUT_SECONDS = 2.0


async def _fetch_single_courier_rate(
    client: httpx.AsyncClient,
    courier_name: str,
    base_url: str,
    payload: dict[str, Any],
) -> tuple[str, dict[str, Any] | None, str | None]:
    url = f"{base_url.rstrip('/')}/rates"
    try:
        resp = await asyncio.wait_for(
            client.post(url, json=payload, timeout=COURIER_TIMEOUT_SECONDS),
            timeout=COURIER_TIMEOUT_SECONDS + 0.15,
        )
    except (asyncio.TimeoutError, httpx.TimeoutException):
        return courier_name, None, "TIMEOUT"
    except httpx.HTTPError:
        return courier_name, None, "ERROR"

    if resp.status_code != 200:
        return courier_name, None, "ERROR"

    try:
        data = resp.json()
    except ValueError:
        return courier_name, None, "ERROR"

    rate_paise = data.get("rate_paise")
    eta_days = data.get("eta_days")
    if (
        not isinstance(rate_paise, int)
        or isinstance(rate_paise, bool)
        or not isinstance(eta_days, int)
        or isinstance(eta_days, bool)
    ):
        return courier_name, None, "ERROR"

    return courier_name, {"courier": courier_name, "rate_paise": rate_paise, "eta_days": eta_days}, None


async def compare_courier_rates(pickup_pincode: str, total_units: int) -> dict[str, list[dict[str, Any]]]:
    settings = get_settings()
    payload = {
        "pickup_pincode": pickup_pincode,
        "delivery_pincode": DELIVERY_PINCODE,
        "weight_grams": 500 * total_units,
    }

    async with get_http_client() as client:
        results = await asyncio.gather(
            _fetch_single_courier_rate(client, "ITHINK", settings.courier_ithink_url, payload),
            _fetch_single_courier_rate(client, "SHIPDELIGHT", settings.courier_shipdelight_url, payload),
        )

    rates: list[dict[str, Any]] = []
    unavailable: list[dict[str, str]] = []

    for courier_name, rate_obj, failure_reason in results:
        if rate_obj is not None:
            rates.append(rate_obj)
        else:
            unavailable.append({"courier": courier_name, "reason": failure_reason or "ERROR"})

    rates.sort(key=lambda item: (item["rate_paise"], item["eta_days"]))
    return {"rates": rates, "unavailable": unavailable}
