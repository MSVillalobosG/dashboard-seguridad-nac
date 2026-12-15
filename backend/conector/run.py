"""
Conector NAC: lee Outlook (cuenta/carpetas NAC) en este PC con Windows y sube las
alertas a Supabase. Es el único componente que toca Outlook; la web (Vercel) solo
consulta Supabase.

Uso (desde la carpeta backend, con el venv activado):
    python -m conector.run

Configuración en backend/.env (o variables de entorno):
    NAC_SUPABASE_URL=https://xxxx.supabase.co
    NAC_SUPABASE_KEY=sb_publishable_...        (la clave pública/publishable)
    NAC_CONNECTOR_EMAIL=conector@nac.local     (usuario de Supabase con rol "connector")
    NAC_CONNECTOR_PASSWORD=...
    NAC_OUTLOOK_ACCOUNT=controlnac
    NAC_OUTLOOK_FOLDERS=MODERADA,BAJA,ALTA,CRITICA,EVENTO DE BLOQUEO,CONFIRMACION DE CUMPLIMIENTO
    NAC_SYNC_INTERVAL=60                       (segundos entre ciclos)

No usa la service_role key: el conector entra con su propio usuario y las políticas RLS
solo le permiten escribir en `alerts` y `sync_state`.
"""
from __future__ import annotations

import json
import os
import sys
import time
import traceback
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.etl.outlook_import import iter_outlook_alerts  # noqa: E402

BATCH = 200

# Sin ventana (pythonw) no hay consola: se escribe a un log que se recorta solo.
if sys.stdout is None or os.environ.get("NAC_LOG_TO_FILE") == "1":
    _log_dir = Path(os.environ.get("LOCALAPPDATA", str(BACKEND_DIR))) / "NAC"
    _log_dir.mkdir(parents=True, exist_ok=True)
    _log = _log_dir / "conector.log"
    try:
        if _log.exists() and _log.stat().st_size > 2_000_000:
            _log.replace(_log_dir / "conector.old.log")
    except OSError:
        pass
    sys.stdout = sys.stderr = open(_log, "a", encoding="utf-8", buffering=1)


def _load_env() -> None:
    env = BACKEND_DIR / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env()


def _need(name: str) -> str:
    v = os.environ.get(name, "").strip()
    if not v:
        print(f"[CONECTOR] Falta la variable {name} (defínela en backend/.env)")
        sys.exit(1)
    return v


URL = _need("NAC_SUPABASE_URL").rstrip("/")
KEY = _need("NAC_SUPABASE_KEY")
EMAIL = _need("NAC_CONNECTOR_EMAIL")
PASSWORD = _need("NAC_CONNECTOR_PASSWORD")
ACCOUNT = os.environ.get("NAC_OUTLOOK_ACCOUNT", "controlnac")
FOLDERS = [
    f.strip()
    for f in os.environ.get(
        "NAC_OUTLOOK_FOLDERS",
        "MODERADA,BAJA,ALTA,CRITICA,EVENTO DE BLOQUEO,CONFIRMACION DE CUMPLIMIENTO",
    ).split(",")
    if f.strip()
]
INTERVAL = int(os.environ.get("NAC_SYNC_INTERVAL", "60"))


class Session:
    def __init__(self) -> None:
        self.token = ""
        self.expires_at = 0.0

    def login(self) -> None:
        data = _http(
            "POST",
            f"{URL}/auth/v1/token?grant_type=password",
            body={"email": EMAIL, "password": PASSWORD},
            token=None,
        )
        self.token = data["access_token"]
        self.expires_at = time.time() + int(data.get("expires_in", 3600)) - 120

    def get(self) -> str:
        if not self.token or time.time() >= self.expires_at:
            self.login()
        return self.token


def _http(method: str, url: str, *, body=None, token: str | None, headers: dict | None = None):
    h = {"apikey": KEY, "Content-Type": "application/json"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    if headers:
        h.update(headers)
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:500]
        raise RuntimeError(f"{method} {url.split('?')[0]} -> HTTP {e.code}: {detail}") from None


def _clean(s: str | None) -> str:
    # Postgres no acepta el carácter NUL en texto.
    return (s or "").replace("\x00", "")


def _row(a) -> dict:
    return {
        "entry_id": _clean(a.entry_id),
        "folder": _clean(a.folder),
        "alert": _clean(a.alert),
        "severity_code": _clean(a.severity_code),
        "received_time": a.received_time.replace(microsecond=0).isoformat(),
        "hostname": _clean(a.hostname),
        "ip": _clean(a.ip),
        "mac": _clean(a.mac),
        "user": _clean(a.user),
        "segment": _clean(a.segment),
        "os": _clean(a.os),
        "nic_vendor": _clean(a.nic_vendor),
        "assigned_labels": _clean(getattr(a, "assigned_labels", "") or ""),
        "raw_subject": _clean(a.raw_subject),
        "raw_body_preview": _clean(a.raw_body_preview),
    }


def _upsert(sess: Session, rows: list[dict]) -> None:
    if not rows:
        return
    _http(
        "POST",
        f"{URL}/rest/v1/alerts?on_conflict=entry_id",
        body=rows,
        token=sess.get(),
        headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
    )


def _patch_state(sess: Session, fields: dict) -> None:
    _http(
        "PATCH",
        f"{URL}/rest/v1/sync_state?id=eq.1",
        body=fields,
        token=sess.get(),
        headers={"Prefer": "return=minimal"},
    )


def _get_state(sess: Session) -> dict:
    rows = _http("GET", f"{URL}/rest/v1/sync_state?id=eq.1&select=*", token=sess.get())
    return (rows or [{}])[0]


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# Correos ya subidos en esta ejecución: no se vuelven a enviar.
_SEEN: set[str] = set()


def _db_watermark(sess: Session) -> datetime | None:
    """Fecha del correo más reciente que ya está en Supabase (None si la tabla está vacía)."""
    rows = _http(
        "GET",
        f"{URL}/rest/v1/alerts?select=received_time&order=received_time.desc&limit=1",
        token=sess.get(),
    )
    if not rows:
        return None
    return datetime.fromisoformat(str(rows[0]["received_time"]).replace("Z", ""))


def _read_outlook(since: datetime, sess: Session) -> tuple[int, int, datetime | None]:
    """Lee Outlook desde `since` y sube SOLO lo que no se había subido.
    Devuelve (leidos, subidos, fecha_del_mas_reciente)."""
    try:
        import pythoncom  # type: ignore

        pythoncom.CoInitialize()
    except Exception:
        pythoncom = None  # type: ignore[assignment]
    read = 0
    sent = 0
    newest: datetime | None = None
    try:
        batch: list[dict] = []
        ids: list[str] = []
        for a in iter_outlook_alerts(outlook_account=ACCOUNT, folders=FOLDERS, since=since):
            read += 1
            if newest is None or a.received_time > newest:
                newest = a.received_time
            if a.entry_id in _SEEN:
                continue
            batch.append(_row(a))
            ids.append(a.entry_id)
            if len(batch) >= BATCH:
                _upsert(sess, batch)
                _SEEN.update(ids)
                sent += len(batch)
                batch, ids = [], []
        if batch:
            _upsert(sess, batch)
            _SEEN.update(ids)
            sent += len(batch)
        if len(_SEEN) > 50_000:
            _SEEN.clear()
    finally:
        try:
            import pythoncom  # type: ignore

            pythoncom.CoUninitialize()
        except Exception:
            pass
    return read, sent, newest


def main() -> None:
    print(f"[CONECTOR] Iniciando. Supabase={URL} cuenta={ACCOUNT} carpetas={len(FOLDERS)}")
    sess = Session()
    watermark: datetime | None = None  # correo más reciente ya guardado en Supabase
    last_sweep = 0.0  # última revisión amplia (2 días) por si algún correo llegó tarde
    last_request_handled = None
    last_beat = 0.0

    def _requested(st: dict) -> bool:
        ra = st.get("requested_at")
        return bool(ra) and ra != last_request_handled and (not st.get("last_run_at") or ra > st["last_run_at"])

    while True:
        try:
            st = _get_state(sess)
            manual = _requested(st)
            requested_at = st.get("requested_at")

            if watermark is None:
                watermark = _db_watermark(sess)  # lo que Supabase ya sabe

            now_ts = time.time()
            if manual:
                days = int(st.get("requested_days") or 7)
                since = datetime.now() - timedelta(days=days)
                mode = f"manual {days}d"
            elif watermark is None:
                since = datetime.now() - timedelta(days=56)
                mode = "inicial 56d"
            elif now_ts - last_sweep > 3600:
                since = datetime.now() - timedelta(days=2)
                mode = "barrido 2d"
            else:
                # Solo lo posterior a lo último guardado (con 15 min de margen).
                since = watermark - timedelta(minutes=15)
                mode = "incremental"

            t0 = time.time()
            try:
                read, sent, newest = _read_outlook(since, sess)
                if newest and (watermark is None or newest > watermark):
                    watermark = newest
                if mode in ("barrido 2d", "inicial 56d") or mode.startswith("manual"):
                    last_sweep = now_ts
                # Se escribe en Supabase solo si hubo algo nuevo o si fue una petición manual.
                if sent or manual or st.get("last_status") != "ok":
                    _patch_state(
                        sess,
                        {
                            "last_run_at": _now_iso(),
                            "last_status": "ok",
                            "last_processed": sent,
                            "last_error": None,
                            "connector_seen_at": _now_iso(),
                        },
                    )
                    last_beat = time.time()
                if manual:
                    last_request_handled = requested_at
                if sent or manual or mode != "incremental":
                    print(f"[CONECTOR] {datetime.now():%H:%M:%S} {mode}: leidos={read} nuevos={sent} ({time.time()-t0:.1f}s)")
            except Exception as e:
                traceback.print_exc()
                try:
                    _patch_state(
                        sess,
                        {"last_run_at": _now_iso(), "last_status": "error", "last_error": str(e)[:500]},
                    )
                except Exception:
                    pass
                if manual:
                    last_request_handled = requested_at
        except Exception as e:
            print(f"[CONECTOR] Error de conexión con Supabase: {e}")
            sess.token = ""
        # Espera: atiende pronto el botón "Actualizar" y avisa que sigue vivo solo cada ~60 s.
        waited = 0
        while waited < INTERVAL:
            time.sleep(5)
            waited += 5
            if waited % 15 != 0:
                continue
            try:
                st = _get_state(sess)
                if _requested(st):
                    break
                if time.time() - last_beat >= 60:
                    _patch_state(sess, {"connector_seen_at": _now_iso()})
                    last_beat = time.time()
            except Exception:
                sess.token = ""
                break


if __name__ == "__main__":
    main()
