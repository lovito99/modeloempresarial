"""Small HTTP client for public data sources: identifies itself, times out and caches."""
import json
import time
import urllib.request
from threading import Lock

AGENT = "AngeloSimulator/1.0 (local research tool)"
_cache: dict[str, tuple[float, bytes]] = {}
_lock = Lock()


class SourceError(RuntimeError):
    """The external source is unreachable, rejected the request or changed its format."""


def get(url, ttl=600, timeout=15, headers=None):
    now = time.time()
    with _lock:
        hit = _cache.get(url)
        if hit and now - hit[0] < ttl:
            return hit[1]
    request = urllib.request.Request(url, headers={"User-Agent": AGENT, **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read()
    except Exception as e:
        raise SourceError(f"No se pudo consultar {url.split('?')[0]}: {e}") from e
    with _lock:
        if len(_cache) > 256:
            _cache.clear()
        _cache[url] = (now, body)
    return body


def get_json(url, **kwargs):
    try:
        return json.loads(get(url, **kwargs))
    except json.JSONDecodeError as e:
        raise SourceError("La fuente devolvió un formato inesperado") from e
