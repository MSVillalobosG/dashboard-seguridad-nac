"""Endpoints de sesión (/api/auth/*) y administración de usuarios (/api/users, solo admin)."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import (
    PAGES,
    ROLES,
    check_rate_limit,
    clear_failures,
    create_token,
    dummy_hash,
    effective_permissions,
    get_current_user,
    hash_password,
    register_failure,
    require_admin,
    validate_password,
    validate_username,
    verify_password,
)
from app.db import get_db
from app.models import User

router = APIRouter(prefix="/api")


# --------------------------------------------------------------------------- esquemas
class LoginIn(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str
    permissions: list[str]
    is_active: bool
    must_change_password: bool
    created_at: datetime
    last_login: datetime | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str


class UserCreate(BaseModel):
    username: str
    full_name: str = ""
    password: str
    role: str = "user"
    permissions: list[str] = []
    must_change_password: bool = True


class UserUpdate(BaseModel):
    full_name: str | None = None
    role: str | None = None
    permissions: list[str] | None = None
    is_active: bool | None = None
    password: str | None = None  # restablece la contraseña
    must_change_password: bool | None = None


def to_out(u: User) -> UserOut:
    return UserOut(
        id=u.id,
        username=u.username,
        full_name=u.full_name,
        role=u.role,
        permissions=effective_permissions(u),
        is_active=u.is_active,
        must_change_password=u.must_change_password,
        created_at=u.created_at,
        last_login=u.last_login,
    )


def _clean_permissions(perms: list[str]) -> str:
    wanted = {p.strip() for p in perms}
    return ",".join(p for p in PAGES if p in wanted)


def _other_active_admins(db: Session, exclude_id: int) -> int:
    return int(
        db.scalar(
            select(func.count()).select_from(User).where(User.role == "admin", User.is_active.is_(True), User.id != exclude_id)
        )
        or 0
    )


# --------------------------------------------------------------------------- sesión
@router.post("/auth/login", response_model=TokenOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    username = body.username.strip().lower()
    client = request.client.host if request.client else "?"
    key = f"{username}|{client}"
    check_rate_limit(key)

    user = db.scalar(select(User).where(User.username == username))
    ok = verify_password(body.password, user.password_hash if user else dummy_hash())
    if not user or not ok or not user.is_active:
        register_failure(key)
        raise HTTPException(status_code=401, detail="Usuario o contraseña incorrectos")

    clear_failures(key)
    # El registro del último acceso es secundario: si la base está ocupada no debe impedir el login.
    try:
        user.last_login = datetime.now()
        db.commit()
    except Exception:
        db.rollback()
    return TokenOut(access_token=create_token(user), user=to_out(user))


@router.get("/auth/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return to_out(user)


@router.post("/auth/change-password", response_model=TokenOut)
def change_password(body: ChangePasswordIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="La contraseña actual no es correcta")
    if body.new_password == body.current_password:
        raise HTTPException(status_code=400, detail="La nueva contraseña debe ser distinta de la actual")
    err = validate_password(body.new_password, user.username)
    if err:
        raise HTTPException(status_code=400, detail=err)

    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.token_version += 1  # cierra las demás sesiones; se devuelve un token nuevo para esta
    db.commit()
    return TokenOut(access_token=create_token(user), user=to_out(user))


# --------------------------------------------------------------------------- administración de usuarios
@router.get("/users", response_model=list[UserOut])
def list_users(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(User).order_by(User.username)).all()
    return [to_out(u) for u in rows]


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    username = body.username.strip().lower()
    err = validate_username(username) or validate_password(body.password, username)
    if err:
        raise HTTPException(status_code=400, detail=err)
    if body.role not in ROLES:
        raise HTTPException(status_code=400, detail="Rol no válido")
    if db.scalar(select(User.id).where(User.username == username)):
        raise HTTPException(status_code=409, detail="Ya existe un usuario con ese nombre")

    u = User(
        username=username,
        full_name=body.full_name.strip(),
        password_hash=hash_password(body.password),
        role=body.role,
        permissions=_clean_permissions(body.permissions),
        is_active=True,
        must_change_password=body.must_change_password,
        created_at=datetime.now(),
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return to_out(u)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    data = body.model_dump(exclude_unset=True)
    if "role" in data and data["role"] not in ROLES:
        raise HTTPException(status_code=400, detail="Rol no válido")

    new_role = data.get("role", u.role)
    new_active = data.get("is_active", u.is_active)
    if u.role == "admin" and u.is_active and (new_role != "admin" or not new_active) and _other_active_admins(db, u.id) == 0:
        raise HTTPException(status_code=400, detail="Debe existir al menos un administrador activo")

    invalidate = False
    if "full_name" in data and data["full_name"] is not None:
        u.full_name = data["full_name"].strip()
    if "role" in data and data["role"] != u.role:
        u.role = data["role"]
        invalidate = True
    if "permissions" in data and data["permissions"] is not None:
        u.permissions = _clean_permissions(data["permissions"])
    if "is_active" in data and data["is_active"] is not None and data["is_active"] != u.is_active:
        u.is_active = data["is_active"]
        invalidate = True
    if data.get("password"):
        err = validate_password(data["password"], u.username)
        if err:
            raise HTTPException(status_code=400, detail=err)
        u.password_hash = hash_password(data["password"])
        u.must_change_password = data.get("must_change_password", True)
        invalidate = True
    elif "must_change_password" in data and data["must_change_password"] is not None:
        u.must_change_password = data["must_change_password"]

    if invalidate:
        u.token_version += 1
    db.commit()
    db.refresh(u)
    return to_out(u)


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if u.id == admin.id:
        raise HTTPException(status_code=400, detail="No puedes eliminar tu propio usuario")
    if u.role == "admin" and u.is_active and _other_active_admins(db, u.id) == 0:
        raise HTTPException(status_code=400, detail="Debe existir al menos un administrador activo")
    db.delete(u)
    db.commit()
    return None
