from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

import httpx


_shared_client: httpx.AsyncClient | None = None


async def init_http_client() -> None:
    global _shared_client
    if _shared_client is None or _shared_client.is_closed:
        _shared_client = httpx.AsyncClient(
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=20)
        )


async def close_http_client() -> None:
    global _shared_client
    if _shared_client is not None and not _shared_client.is_closed:
        await _shared_client.aclose()
    _shared_client = None


@asynccontextmanager
async def get_http_client() -> AsyncIterator[httpx.AsyncClient]:
    if _shared_client is not None and not _shared_client.is_closed:
        yield _shared_client
    else:
        async with httpx.AsyncClient() as fallback:
            yield fallback
