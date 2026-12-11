import asyncio
from weakref import WeakValueDictionary


class KeyedLockMap:
    """Memory-safe per-ID asyncio.Lock registry that reclaims unused locks via WeakValueDictionary."""

    def __init__(self) -> None:
        self._locks: WeakValueDictionary[int | str, asyncio.Lock] = WeakValueDictionary()

    def get(self, key: int | str) -> asyncio.Lock:
        lock = self._locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[key] = lock
        return lock
