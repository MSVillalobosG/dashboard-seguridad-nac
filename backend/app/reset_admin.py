"""Restablece (o crea) el usuario `admin`. Útil si se pierde el acceso.

Uso, desde la carpeta backend:
    .venv\\Scripts\\python.exe -m app.reset_admin                 (genera una contraseña temporal)
    .venv\\Scripts\\python.exe -m app.reset_admin MiClave123      (usa la que indiques)
"""

from __future__ import annotations

import secrets
import sys
from datetime import datetime

from sqlalchemy import select

from app.auth import hash_password, validate_password
from app.db import SessionLocal, engine, ensure_sqlite_schema
from app.models import Base, User


def main() -> None:
    password = sys.argv[1] if len(sys.argv) > 1 else secrets.token_urlsafe(9)
    err = validate_password(password, "admin")
    if err:
        print(f"Contraseña no válida: {err}")
        raise SystemExit(1)

    Base.metadata.create_all(bind=engine)
    ensure_sqlite_schema()
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.username == "admin"))
        if u is None:
            u = User(username="admin", full_name="Administrador", role="admin", created_at=datetime.now(), password_hash="")
            db.add(u)
        u.password_hash = hash_password(password)
        u.role = "admin"
        u.is_active = True
        u.must_change_password = True
        u.token_version = (u.token_version or 0) + 1
        db.commit()
    print("Usuario admin restablecido.")
    print(f"  usuario:    admin")
    print(f"  contraseña temporal: {password}")
    print("  Se pedirá cambiarla al iniciar sesión.")


if __name__ == "__main__":
    main()
