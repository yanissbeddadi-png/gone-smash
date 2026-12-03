"""Middlewares ASGI : identifiant de requête + journal d'accès, erreurs internes, limite de taille du corps,
limitation de débit."""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import uuid
from collections import defaultdict, deque
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .errors import error_body
from .log_config import request_id_var

log = logging.getLogger("sonar.access")

_RID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


async def _send_json(
    send: Send, status: int, body: dict[str, Any], headers: list[tuple[bytes, bytes]] | None = None
) -> None:
    raw = json.dumps(body, ensure_ascii=False).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(raw)).encode()),
                *(headers or []),
            ],
        }
    )
    await send({"type": "http.response.body", "body": raw})


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        incoming = dict(scope["headers"]).get(b"x-request-id", b"").decode("latin-1")
        rid = incoming if _RID.match(incoming) else uuid.uuid4().hex[:16]
        token = request_id_var.set(rid)
        start = time.perf_counter()
        status = 0

        async def _send(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message.setdefault("headers", [])
                message["headers"] = [*message["headers"], (b"x-request-id", rid.encode())]
            await send(message)

        try:
            await self.app(scope, receive, _send)
        finally:
            path = scope.get("path", "")
            if not path.startswith("/health"):
                log.info(
                    "request",
                    extra={
                        "method": scope.get("method"),
                        "path": path,
                        "status": status,
                        "duration_ms": round((time.perf_counter() - start) * 1000, 1),
                    },
                )
            request_id_var.reset(token)


class InternalErrorMiddleware:
    """Convertit une exception non gérée en réponse JSON 500 au format d'erreur de l'API.

    Placé à l'intérieur de CORS : sans lui, la réponse 500 de Starlette est produite à l'extérieur
    de CORSMiddleware, sans en-tête Access-Control-Allow-Origin, et le navigateur ne montre qu'une
    « erreur CORS » au lieu de l'erreur réelle.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracking_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception:
            log.exception("unhandled_error", extra={"path": scope.get("path")})
            if started:
                raise
            await _send_json(send, 500, error_body("INTERNAL", "Erreur interne du serveur."))


class BodySizeLimitMiddleware:
    """Refuse (413) les corps trop gros AVANT leur lecture complète : Content-Length et flux sont contrôlés."""

    def __init__(self, app: ASGIApp, max_bytes: int, path_pattern: str) -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.pattern = re.compile(path_pattern)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope.get("method") not in ("POST", "PUT")
            or not self.pattern.search(scope.get("path", ""))
        ):
            await self.app(scope, receive, send)
            return
        limit = self.max_bytes
        message = f"Fichier trop volumineux (limite : {limit // (1024 * 1024) - 1} Mo)."
        declared = dict(scope["headers"]).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > limit:
            await _send_json(send, 413, error_body("FILE_TOO_LARGE", message, {"maxBytes": limit}))
            return
        received = 0
        too_big = False
        started = False

        async def _receive() -> Message:
            nonlocal received, too_big
            msg = await receive()
            if msg["type"] == "http.request":
                received += len(msg.get("body", b""))
                if received > limit:
                    too_big = True
                    raise _TooLarge()
            return msg

        async def _send(msg: Message) -> None:
            nonlocal started
            if msg["type"] == "http.response.start":
                started = True
            await send(msg)

        try:
            await self.app(scope, _receive, _send)
        except _TooLarge:
            if not started:
                await _send_json(send, 413, error_body("FILE_TOO_LARGE", message, {"maxBytes": limit}))
        except Exception:
            if too_big and not started:
                await _send_json(send, 413, error_body("FILE_TOO_LARGE", message, {"maxBytes": limit}))
            else:
                raise


class _TooLarge(Exception):
    pass


class RateLimitMiddleware:
    """Fenêtre glissante d'une minute par IP sur les requêtes coûteuses (POST/DELETE). Mémoire du processus."""

    def __init__(self, app: ASGIApp, per_minute: int) -> None:
        self.app = app
        self.per_minute = per_minute
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.lock = threading.Lock()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") not in ("POST", "DELETE"):
            await self.app(scope, receive, send)
            return
        client = scope.get("client")
        key = client[0] if client else "unknown"
        now = time.monotonic()
        with self.lock:
            q = self.hits[key]
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= self.per_minute:
                retry = max(1, int(60 - (now - q[0])))
                limited = True
            else:
                q.append(now)
                limited = False
        if limited:
            await _send_json(
                send,
                429,
                error_body(
                    "RATE_LIMITED", "Trop de requêtes, réessayez dans un instant.", {"retryAfterSeconds": retry}
                ),
                [(b"retry-after", str(retry).encode())],
            )
            return
        await self.app(scope, receive, send)
