"""Autenticación con la librería estándar (sin dependencias nuevas).

- Contraseñas: PBKDF2-HMAC-SHA256 con sal aleatoria.
- Sesión: token firmado con HMAC-SHA256 (formato `payload.firma`), con vencimiento.
- Permisos: rol `admin` (todo) o `user` con una lista de pestañas permitidas.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import threading
import time
from datetime import datetime
from pathlib import Path

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.settings import settings

PAGES: tuple[str, ...] = ("dashboard", "search", "reincidences", "blocks", "update")
ROLES: tuple[str, ...] = ("admin", "user")

_ITERATIONS = 600_000
_USERNAME_RE = re.compile(r"^[a-z0-9._@-]{3,64}$")

_bearer = HTTPBearer(auto_error=False)


# --------------------------------------------------------------------------- contraseñas
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _ITERATIONS)
    return f"pbkdf2_sha256${_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


_dummy_hash: str | None = None


def dummy_hash() -> str:
    """Hash de relleno: se verifica aunque el usuario no exista, para no revelar usuarios por tiempo de respuesta."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = hash_password(secrets.token_hex(8))
    return _dummy_hash


def validate_username(username: str) -> str | None:
    if not _USERNAME_RE.match(username):
        return "El usuario debe tener 3-64 caracteres: letras minúsculas, números, punto, guion, guion bajo o @."
    return None


def validate_password(password: str, username: str = "") -> str | None:
    if len(password) < 8:
        return "La contraseña debe tener al menos 8 caracteres."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "La contraseña debe incluir letras y números."
    if username and password.lower() == username.lower():
        return "La contraseña no puede ser igual al usuario."
    return None


# --------------------------------------------------------------------------- tokens
def _secret_path() -> Path:
    p = Path(settings.sqlite_path)
    if not p.is_absolute():
        p = Path(__file__).resolve().parent.parent / p
    return p.parent / "secret.key"


def _load_secret() -> bytes:
    if settings.secret_key:
        return settings.secret_key.encode("utf-8")
    path = _secret_path()
    try:
        if path.exists():
            v = path.read_text(encoding="utf-8").strip()
            if v:
                return v.encode("utf-8")
        path.parent.mkdir(parents=True, exist_ok=True)
        v = secrets.token_hex(32)
        path.write_text(v, encoding="utf-8")
        return v.encode("utf-8")
    except Exception:
        print("[NAC] No se pudo guardar secret.key: las sesiones se cerrarán al reiniciar el backend.")
        return secrets.token_hex(32).encode("utf-8")


_SECRET = _load_secret()


def _b64e(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def _b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def create_token(user: User) -> str:
    payload = {
        "sub": user.id,
        "tv": user.token_version,
        "exp": int(time.time()) + max(1, settings.token_ttl_hours) * 3600,
    }
    body = _b64e(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _b64e(hmac.new(_SECRET, body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{sig}"


def decode_token(token: str) -> dict | None:
    try:
        body, sig = token.split(".", 1)
        expected = _b64e(hmac.new(_SECRET, body.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64d(body))
        if int(payload["exp"]) < time.time():
            return None
        return payload
    except Exception:
        return None


# --------------------------------------------------------------------------- límite de intentos de login
_FAILS: dict[str, list[float]] = {}
_FAILS_LOCK = threading.Lock()
_MAX_FAILS = 5
_WINDOW_SECONDS = 300


def check_rate_limit(key: str) -> None:
    now = time.time()
    with _FAILS_LOCK:
        recent = [t for t in _FAILS.get(key, []) if now - t < _WINDOW_SECONDS]
        _FAILS[key] = recent
        if len(recent) >= _MAX_FAILS:
            raise HTTPException(status_code=429, detail="Demasiados intentos fallidos. Espera 5 minutos e inténtalo de nuevo.")


def register_failure(key: str) -> None:
    with _FAILS_LOCK:
        _FAILS.setdefault(key, []).append(time.time())


def clear_failures(key: str) -> None:
    with _FAILS_LOCK:
        _FAILS.pop(key, None)


# --------------------------------------------------------------------------- permisos
def parse_permissions(raw: str | None) -> list[str]:
    wanted = {p.strip() for p in (raw or "").split(",")}
    return [p for p in PAGES if p in wanted]


def effective_permissions(user: User) -> list[str]:
    return list(PAGES) if user.role == "admin" else parse_permissions(user.permissions)


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(status_code=401, detail="Sesión no válida o vencida", headers={"WWW-Authenticate": "Bearer"})
    if not creds:
        raise unauthorized
    data = decode_token(creds.credentials)
    if not data:
        raise unauthorized
    user = db.get(User, data.get("sub"))
    if not user or not user.is_active or user.token_version != data.get("tv"):
        raise unauthorized
    return user


def require_perm(page: str):
    """Dependencia: exige sesión válida, contraseña ya cambiada y permiso sobre `page` (o ser admin)."""

    def dep(user: User = Depends(get_current_user)) -> User:
        if user.must_change_password:
            raise HTTPException(status_code=403, detail="password_change_required")
        if user.role != "admin" and page not in parse_permissions(user.permissions):
            raise HTTPException(status_code=403, detail="No tienes permiso para esta sección")
        return user

    return dep


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.must_change_password:
        raise HTTPException(status_code=403, detail="password_change_required")
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Solo un administrador puede hacer esto")
    return user


# --------------------------------------------------------------------------- arranque
def bootstrap_admin(db: Session) -> None:
    """Si no existe ningún usuario, crea `admin` (contraseña de settings o temporal aleatoria)."""
    if (db.scalar(select(func.count()).select_from(User)) or 0) > 0:
        return
    from_env = bool(settings.admin_password)
    password = settings.admin_password or secrets.token_urlsafe(9)
    db.add(
        User(
            username="admin",
            full_name="Administrador",
            password_hash=hash_password(password),
            role="admin",
            permissions="",
            is_active=True,
            must_change_password=not from_env,
            created_at=datetime.now(),
        )
    )
    db.commit()
    print("=" * 64)
    print("[NAC] Se creó el usuario administrador inicial")
    print("      usuario:    admin")
    if from_env:
        print("      contraseña: (la definida en NAC_ADMIN_PASSWORD)")
    else:
        print(f"      contraseña temporal: {password}")
        print("      Se te pedirá cambiarla en el primer inicio de sesión.")
    print("=" * 64)
