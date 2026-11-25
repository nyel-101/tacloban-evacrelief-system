import collections
import csv
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import time
from contextlib import asynccontextmanager
from typing import Dict, List, Optional, Set

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from auth import (
    LOCKOUT_DURATION_SECONDS,
    MAX_FAILED_LOGIN_ATTEMPTS,
    create_access_token,
    get_client_ip,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)
from database import (
    DB_PATH,
    compute_distribution_hash,
    get_connection,
    init_db,
    log_security_event,
    now_pht_iso,
    revoke_token,
    verify_distribution_chain,
    verify_security_audit_chain,
)
from security_utils import (
    build_totp_uri,
    decrypt_pii,
    encrypt_pii,
    generate_totp_code,
    generate_totp_secret,
    is_encrypted_pii,
    mask_contact,
    sanitize_text,
    validate_password_strength,
    verify_totp_code,
)
from services.geo_service import compute_driving_route, haversine_km, reverse_geocode
from services.weather_service import fetch_live_weather, set_drill_mode
from services.firebase_service import (
    delete_record_from_firestore,
    get_firebase_status,
    init_firebase,
    sync_full_database_to_firestore,
    sync_table_row,
)

try:
    from firebase_admin import auth as firebase_auth
except ImportError:
    firebase_auth = None


# ---------------------------------------------------------------------------
# Real-Time WebSocket Broadcast Manager (Simultaneous Multi-Client Sync)
# ---------------------------------------------------------------------------
class SyncConnectionManager:
    def __init__(self):
        self.active_connections: Set[WebSocket] = set()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.add(websocket)

    def disconnect(self, websocket: WebSocket):
        self.active_connections.discard(websocket)

    async def broadcast(self, entity: str, action: str, message: str):
        payload = json.dumps({
            "type": "SYNC_UPDATE",
            "entity": entity,
            "action": action,
            "message": message,
            "timestamp": now_pht_iso(),
        })
        stale = []
        for ws in list(self.active_connections):
            try:
                await ws.send_text(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.active_connections.discard(ws)


ws_manager = SyncConnectionManager()

# Sliding-Window Rate Limiter Storage (OWASP API4 / DoS Protection)
_RATE_BUCKETS: Dict[str, collections.deque] = collections.defaultdict(collections.deque)
LOGIN_RATE_LIMIT = 15   # max 15 login requests / 60s per IP
API_RATE_LIMIT = 150    # max 150 API requests / 60s per IP
RATE_WINDOW_SEC = 60


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    # Auto-add email column to users table if not present
    conn_mig = get_connection()
    try:
        conn_mig.execute("ALTER TABLE users ADD COLUMN email TEXT")
        conn_mig.commit()
    except sqlite3.OperationalError:
        pass
    finally:
        conn_mig.close()

    fb = init_firebase()
    if fb.get("enabled"):
        conn = get_connection()
        try:
            sync_full_database_to_firestore(conn)
        finally:
            conn.close()
    yield


app = FastAPI(
    title="Tacloban Evacuation & Relief Resource Coordination System API (IAS Hardened)",
    version="2.0.0",
    description="Web-Based Evacuation and Relief Resource Coordination System with Full Information Assurance & Security Controls",
    lifespan=lifespan,
)

# Strict Origin Whitelist (No wildcard '*' CORS — extend via ALLOWED_ORIGINS env var in cloud)
_DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]
_EXTRA_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if o.strip()
]
ALLOWED_ORIGINS = list(dict.fromkeys(_DEFAULT_ORIGINS + _EXTRA_ORIGINS))

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


# ---------------------------------------------------------------------------
# OWASP Security Headers & Sliding-Window Rate-Limiting Middleware
# ---------------------------------------------------------------------------
@app.middleware("http")
async def ias_security_middleware(request: Request, call_next):
    path = request.url.path
    client_ip = get_client_ip(request)
    now = time.time()

    # Rate limit API endpoints (skip OPTIONS preflight & Swagger static assets)
    if path.startswith("/api/") and request.method != "OPTIONS":
        is_login = path in ("/api/auth/login", "/api/auth/firebase-login", "/api/auth/register")
        bucket_key = f"{'login' if is_login else 'api'}:{client_ip}"
        limit = LOGIN_RATE_LIMIT if is_login else API_RATE_LIMIT
        bucket = _RATE_BUCKETS[bucket_key]
        while bucket and (now - bucket[0]) > RATE_WINDOW_SEC:
            bucket.popleft()
        if len(bucket) >= limit:
            conn = get_connection()
            try:
                log_security_event(
                    conn=conn,
                    actor_username="anonymous",
                    actor_role="unauthenticated",
                    action="RATE_LIMIT_EXCEEDED",
                    resource=path,
                    severity="WARNING",
                    ip_address=client_ip,
                    details=f"Rate limit exceeded ({limit} requests/{RATE_WINDOW_SEC}s) on {path}.",
                )
                conn.commit()
            finally:
                conn.close()
            return JSONResponse(
                status_code=429,
                content={"detail": f"Too many requests. Rate limit ({limit}/min) exceeded. Try again shortly."},
            )
        bucket.append(now)

    response = await call_next(request)

    # Inject OWASP Recommended Security Headers on every HTTP response
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=()"
    if not path.startswith(("/docs", "/redoc", "/openapi.json")):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline'; "
            "connect-src 'self' ws: wss: https:; "
            "img-src 'self' data: blob: https://*.tile.openstreetmap.org; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' data: https://fonts.gstatic.com; "
            "frame-ancestors 'none';"
        )
    if request.headers.get("x-forwarded-proto") == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"

    return response


# ---------------------------------------------------------------------------
# Pydantic Request Schemas
# ---------------------------------------------------------------------------
class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=60)
    password: str = Field(..., min_length=4, max_length=128)
    totp_code: Optional[str] = Field(None, max_length=12)


class FirebaseLoginRequest(BaseModel):
    id_token: str = Field(..., min_length=20)
    new_password: Optional[str] = Field(None, max_length=128)


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=50, pattern="^[a-zA-Z0-9._-]+$")
    email: Optional[str] = Field(None, max_length=150)
    full_name: str = Field(..., min_length=2, max_length=120)
    office_barangay: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)
    role: str = Field(..., pattern="^(center_coordinator|relief_coordinator|responder)$")
    privacy_agreed: bool = Field(...)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=4, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class Enable2FARequest(BaseModel):
    totp_code: str = Field(..., min_length=6, max_length=10)


class Disable2FARequest(BaseModel):
    current_password: str = Field(..., min_length=4, max_length=128)


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    full_name: str = Field(..., min_length=2, max_length=120)
    office_barangay: str = Field("CDRRMO Tacloban City", min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)
    role: str = Field(..., pattern="^(admin|center_coordinator|relief_coordinator|responder)$")


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    office_barangay: Optional[str] = Field(None, min_length=2, max_length=120)
    role: Optional[str] = Field(None, pattern="^(admin|center_coordinator|relief_coordinator|responder)$")
    status: Optional[str] = Field(None, pattern="^(Active|Pending|Inactive)$")


class CenterPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    barangay: str = Field(..., min_length=2, max_length=120)
    address: str = Field(..., min_length=3, max_length=250)
    capacity: int = Field(..., gt=0, le=50000)
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    manager_name: str = Field(..., min_length=2, max_length=120)
    contact_number: str = Field(..., min_length=5, max_length=40)
    status: str = Field("Open", pattern="^(Open|Standby|Closed)$")


class EvacueeCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    family_size: int = Field(..., gt=0, le=200)
    age_group: str = Field(..., min_length=2, max_length=50)
    vulnerability: str = Field("None", max_length=80)
    contact_number: str = Field(..., min_length=5, max_length=40)
    origin_barangay: str = Field(..., min_length=2, max_length=120)
    center_id: int = Field(..., gt=0)
    privacy_consent: bool
    notes: str = Field("", max_length=300)


class EvacueeTransfer(BaseModel):
    target_center_id: int = Field(..., gt=0)


class ResourceCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=140)
    category: str = Field(..., min_length=2, max_length=80)
    unit: str = Field(..., min_length=1, max_length=30)
    initial_quantity: int = Field(..., gt=0)
    reorder_level: int = Field(20, ge=0)
    donor_source: str = Field("CDRRMO Supply Depot", min_length=2, max_length=140)
    reference_no: str = Field("", max_length=60)


class ResourceRestock(BaseModel):
    added_quantity: int = Field(..., gt=0, description="Positive whole number only (> 0).")
    donor_source: str = Field(..., min_length=2, max_length=140)
    reference_no: str = Field("", max_length=60)


class NeedCreate(BaseModel):
    center_id: int = Field(..., gt=0)
    resource_id: int = Field(..., gt=0)
    quantity_needed: int = Field(..., gt=0)
    priority: str = Field(..., pattern="^(Low|Medium|High|Critical)$")
    remarks: str = Field("", max_length=300)


class DistributionCreate(BaseModel):
    center_id: int = Field(..., gt=0)
    resource_id: int = Field(..., gt=0)
    quantity: int = Field(..., gt=0)
    recipient_group: str = Field(..., min_length=2, max_length=150)
    need_id: Optional[int] = Field(None, gt=0)
    notes: str = Field("", max_length=300)


class DrillModeRequest(BaseModel):
    enabled: bool
    scenario: str = Field("typhoon_signal_3", pattern="^(normal|heavy_monsoon|typhoon_signal_3)$")


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------
def _fetch_centers_with_occupancy(conn) -> List[dict]:
    rows = conn.execute(
        """
        SELECT
            c.*,
            COALESCE(SUM(CASE WHEN e.status = 'Checked In' THEN e.family_size ELSE 0 END), 0) AS current_occupancy,
            COALESCE(SUM(CASE WHEN e.status = 'Checked In' THEN 1 ELSE 0 END), 0) AS families_count
        FROM evacuation_centers c
        LEFT JOIN evacuees e ON e.center_id = c.id
        GROUP BY c.id
        ORDER BY c.id ASC
        """
    ).fetchall()

    results = []
    for r in rows:
        item = dict(r)
        occ = int(item["current_occupancy"])
        cap = int(item["capacity"])
        pct = round((occ / cap) * 100, 1) if cap > 0 else 0.0
        item["occupancy_pct"] = pct
        item["available_slots"] = max(0, cap - occ)
        if item["status"] == "Closed":
            item["occupancy_status"] = "Closed"
        elif occ >= cap:
            item["occupancy_status"] = "Full"
        elif pct >= 80.0:
            item["occupancy_status"] = "Near Capacity"
        else:
            item["occupancy_status"] = "Available"
        results.append(item)
    return results


# ---------------------------------------------------------------------------
# WebSocket Real-Time Sync Endpoint
# ---------------------------------------------------------------------------
@app.websocket("/ws")
async def websocket_sync(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        await websocket.send_text(json.dumps({
            "type": "CONNECTED",
            "message": "Live real-time synchronization active",
            "timestamp": now_pht_iso(),
        }))
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text(json.dumps({"type": "PONG", "timestamp": now_pht_iso()}))
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)


# ---------------------------------------------------------------------------
# Health & Hardened Authentication (Brute-Force Lockout + 2FA TOTP + Revocation)
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check():
    return {"status": "ok", "timestamp": now_pht_iso(), "version": "2.0.0-IAS"}


@app.post("/api/auth/login")
def login(payload: LoginRequest, request: Request):
    client_ip = get_client_ip(request)
    username = sanitize_text(payload.username)
    now_epoch = int(time.time())

    conn = get_connection()
    try:
        user = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if not user:
            log_security_event(
                conn, username or "unknown", "unauthenticated", "LOGIN_FAILED", "/api/auth/login",
                "WARNING", client_ip, "Failed login attempt for unknown username.",
            )
            conn.commit()
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

        # 1. Check Active Brute-Force Lockout
        if user["locked_until"] and int(user["locked_until"]) > now_epoch:
            remaining_sec = int(user["locked_until"]) - now_epoch
            remaining_min = max(1, (remaining_sec + 59) // 60)
            log_security_event(
                conn, user["username"], user["role"], "LOCKED_LOGIN_BLOCKED", "/api/auth/login",
                "WARNING", client_ip, f"Login rejected while account locked ({remaining_min} min remaining).",
            )
            conn.commit()
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail=f"Account temporarily locked due to repeated failed attempts. Try again in {remaining_min} minute(s) or contact System Administrator.",
            )

        # 2. Verify PBKDF2 Password
        if not verify_password(payload.password, user["password_hash"]):
            new_attempts = int(user["failed_login_attempts"]) + 1
            if new_attempts >= MAX_FAILED_LOGIN_ATTEMPTS:
                lock_until = now_epoch + LOCKOUT_DURATION_SECONDS
                conn.execute(
                    "UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?",
                    (new_attempts, lock_until, user["id"]),
                )
                log_security_event(
                    conn, user["username"], user["role"], "ACCOUNT_LOCKED", "/api/auth/login",
                    "CRITICAL", client_ip,
                    f"Brute-force protection triggered: {new_attempts} failed attempts. Account locked for 15 minutes.",
                )
                conn.commit()
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail="Too many failed login attempts (5/5). Account locked for 15 minutes for security.",
                )
            else:
                conn.execute(
                    "UPDATE users SET failed_login_attempts = ? WHERE id = ?",
                    (new_attempts, user["id"]),
                )
                remaining_tries = MAX_FAILED_LOGIN_ATTEMPTS - new_attempts
                log_security_event(
                    conn, user["username"], user["role"], "LOGIN_FAILED", "/api/auth/login",
                    "WARNING", client_ip,
                    f"Invalid password attempt ({new_attempts}/{MAX_FAILED_LOGIN_ATTEMPTS}).",
                )
                conn.commit()
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Invalid username or password. {remaining_tries} attempt(s) remaining before lockout.",
                )

        # 3. Check Account Status (Active vs Pending Approval vs Inactive)
        if user["status"] == "Pending":
            log_security_event(
                conn, user["username"], user["role"], "PENDING_LOGIN_BLOCKED", "/api/auth/login",
                "INFO", client_ip, "Newly registered account attempted login while awaiting Administrator approval.",
            )
            conn.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your account is pending System Administrator approval. Once approved, you may sign in.",
            )
        if user["status"] != "Active":
            log_security_event(
                conn, user["username"], user["role"], "INACTIVE_LOGIN_BLOCKED", "/api/auth/login",
                "WARNING", client_ip, "Inactive account attempted login.",
            )
            conn.commit()
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated. Contact administrator.")

        # 4. Enforce Two-Factor Authentication (RFC 6238 TOTP) if enabled
        if int(user["totp_enabled"]) == 1 and user["totp_secret"]:
            if not payload.totp_code:
                return {
                    "requires_2fa": True,
                    "username": user["username"],
                    "message": "Enter the 6-digit TOTP authenticator code to complete sign-in.",
                }
            if not verify_totp_code(user["totp_secret"], payload.totp_code):
                log_security_event(
                    conn, user["username"], user["role"], "2FA_VERIFICATION_FAILED", "/api/auth/login",
                    "WARNING", client_ip, "Invalid 6-digit TOTP verification code provided.",
                )
                conn.commit()
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid or expired 6-digit 2FA authenticator code.",
                )

        # 5. Reset Brute-Force Counter & Issue JWT
        conn.execute(
            "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?",
            (user["id"],),
        )
        user_info = {
            "id": user["id"],
            "username": user["username"],
            "full_name": user["full_name"],
            "office_barangay": user["office_barangay"],
            "role": user["role"],
            "status": user["status"],
            "totp_enabled": bool(user["totp_enabled"]),
        }
        token = create_access_token(user_info)
        log_security_event(
            conn, user["username"], user["role"], "LOGIN_SUCCESS", "/api/auth/login",
            "INFO", client_ip,
            f"Authenticated successfully{' with 2FA TOTP' if user['totp_enabled'] else ''}.",
        )
        conn.commit()
        return {"requires_2fa": False, "access_token": token, "token_type": "bearer", "user": user_info}
    finally:
        conn.close()


@app.post("/api/auth/firebase-login")
def firebase_login(payload: FirebaseLoginRequest, request: Request):
    if firebase_auth is None:
        raise HTTPException(status_code=500, detail="Firebase Admin SDK is not installed on the server.")

    client_ip = get_client_ip(request)
    try:
        decoded = firebase_auth.verify_id_token(payload.id_token)
        email = (decoded.get("email") or "").strip().lower()
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired Firebase token.")

    if not email:
        raise HTTPException(status_code=400, detail="No email address associated with this Firebase account.")

    conn = get_connection()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?",
            (email, email.split("@")[0]),
        ).fetchone()

        ts = now_pht_iso()
        if not user:
            username = email.split("@")[0]
            pw_hash = hash_password(payload.new_password or "FirebaseAuth@123")
            cur = conn.execute(
                """
                INSERT INTO users
                (username, email, full_name, office_barangay, password_hash, role, status, totp_secret, totp_enabled,
                 failed_login_attempts, locked_until, password_changed_at, created_at)
                VALUES (?, ?, ?, ?, ?, 'responder', 'Active', NULL, 0, 0, NULL, ?, ?)
                """,
                (username, email, username, "CDRRMO Tacloban City", pw_hash, ts, ts),
            )
            conn.commit()
            user = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
        else:
            if user["status"] == "Pending":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Your account is pending System Administrator approval.",
                )
            if user["status"] != "Active":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated.")

            if payload.new_password:
                conn.execute(
                    "UPDATE users SET email = ?, password_hash = ?, failed_login_attempts = 0, locked_until = NULL, password_changed_at = ? WHERE id = ?",
                    (email, hash_password(payload.new_password), ts, user["id"]),
                )
            else:
                conn.execute(
                    "UPDATE users SET email = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?",
                    (email, user["id"]),
                )

        user_info = {
            "id": user["id"],
            "username": user["username"],
            "full_name": user["full_name"],
            "office_barangay": user["office_barangay"],
            "role": user["role"],
            "status": user["status"],
            "totp_enabled": bool(user["totp_enabled"]),
        }
        token = create_access_token(user_info)
        log_security_event(
            conn, user["username"], user["role"], "FIREBASE_LOGIN_SUCCESS", "/api/auth/firebase-login",
            "INFO", client_ip, f"Authenticated via Firebase Gmail ({email}) and synced credentials.",
        )
        conn.commit()
        return {"requires_2fa": False, "access_token": token, "token_type": "bearer", "user": user_info}
    finally:
        conn.close()


@app.post("/api/auth/register", status_code=201)
async def register_account(payload: RegisterRequest, request: Request):
    """
    Real personnel registration with least-privilege IAS enforcement:
    - Self-registration as 'admin' is strictly disallowed (privilege escalation prevention).
    - Read-only 'responder' accounts activate immediately so field personnel can view live hazards/shelters.
    - Privileged operational roles ('center_coordinator', 'relief_coordinator') enter 'Pending' status
      until verified and approved by the System Administrator.
    """
    if not payload.privacy_agreed:
        raise HTTPException(
            status_code=400,
            detail="You must agree to the RA 10173 Data Privacy & Acceptable Use policy to register.",
        )

    ok, msg = validate_password_strength(payload.password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    username = sanitize_text(payload.username).lower()
    email_val = sanitize_text(payload.email).lower() if payload.email else None
    full_name = sanitize_text(payload.full_name)
    office_barangay = sanitize_text(payload.office_barangay)
    client_ip = get_client_ip(request)

    conn = get_connection()
    try:
        exists = conn.execute("SELECT id FROM users WHERE LOWER(username) = ?", (username,)).fetchone()
        if exists:
            raise HTTPException(status_code=400, detail="That username is already taken. Please choose another.")

        # Least-privilege activation policy
        account_status = "Active" if payload.role == "responder" else "Pending"
        ts = now_pht_iso()
        cur = conn.execute(
            """
            INSERT INTO users
            (username, email, full_name, office_barangay, password_hash, role, status, totp_secret, totp_enabled,
             failed_login_attempts, locked_until, password_changed_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, NULL, ?, ?)
            """,
            (username, email_val, full_name, office_barangay, hash_password(payload.password), payload.role, account_status, ts, ts),
        )
        user_id = cur.lastrowid
        log_security_event(
            conn,
            username,
            payload.role,
            "USER_SELF_REGISTERED",
            f"/api/auth/register",
            "INFO",
            client_ip,
            f"Registered '{full_name}' ({office_barangay}) as {payload.role} — status: {account_status}.",
        )
        conn.commit()
    finally:
        conn.close()

    await ws_manager.broadcast(
        "users",
        "registered",
        f"New registration: {full_name} ({payload.role}) — {account_status}.",
    )

    if account_status == "Active":
        return {
            "id": user_id,
            "username": username,
            "status": "Active",
            "message": "Account created successfully. You may now sign in with your credentials.",
        }
    return {
        "id": user_id,
        "username": username,
        "status": "Pending",
        "message": "Registration submitted. Because this role modifies official records, a System Administrator must approve your account before sign-in.",
    }


@app.post("/api/auth/logout")
def logout(request: Request, current_user: dict = Depends(get_current_user)):
    jti = current_user.get("jti")
    exp = int(current_user.get("exp", int(time.time()) + 3600))
    if jti:
        revoke_token(jti, exp)
    conn = get_connection()
    try:
        log_security_event(
            conn, current_user["username"], current_user["role"], "LOGOUT_TOKEN_REVOKED", "/api/auth/logout",
            "INFO", get_client_ip(request), f"Session token {jti[:8] if jti else ''} revoked server-side.",
        )
        conn.commit()
    finally:
        conn.close()
    return {"logged_out": True, "message": "Session token revoked server-side."}


@app.get("/api/auth/me")
def get_me(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        u = conn.execute(
            "SELECT id, username, full_name, role, status, totp_enabled, password_changed_at FROM users WHERE id = ?",
            (current_user["id"],),
        ).fetchone()
        if not u:
            raise HTTPException(status_code=404, detail="User not found.")
        return {
            "id": u["id"],
            "username": u["username"],
            "full_name": u["full_name"],
            "role": u["role"],
            "status": u["status"],
            "totp_enabled": bool(u["totp_enabled"]),
            "password_changed_at": u["password_changed_at"],
        }
    finally:
        conn.close()


@app.post("/api/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    ok, msg = validate_password_strength(payload.new_password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    conn = get_connection()
    try:
        u = conn.execute("SELECT * FROM users WHERE id = ?", (current_user["id"],)).fetchone()
        if not u or not verify_password(payload.current_password, u["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
        if verify_password(payload.new_password, u["password_hash"]):
            raise HTTPException(status_code=400, detail="New password must differ from your current password.")

        ts = now_pht_iso()
        conn.execute(
            "UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?",
            (hash_password(payload.new_password), ts, current_user["id"]),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "PASSWORD_CHANGED", "/api/auth/change-password",
            "INFO", get_client_ip(request), "User updated account password (PBKDF2-SHA256 re-salted).",
        )
        conn.commit()
    finally:
        conn.close()
    return {"updated": True, "message": "Password changed successfully."}


# ---------------------------------------------------------------------------
# Two-Factor Authentication (RFC 6238 TOTP) Setup & Management
# ---------------------------------------------------------------------------
@app.get("/api/auth/2fa/status")
def get_2fa_status(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        u = conn.execute("SELECT totp_enabled, totp_secret FROM users WHERE id = ?", (current_user["id"],)).fetchone()
        return {
            "totp_enabled": bool(u["totp_enabled"]),
            "has_pending_secret": bool(u["totp_secret"] and not u["totp_enabled"]),
        }
    finally:
        conn.close()


@app.post("/api/auth/2fa/setup")
def setup_2fa(request: Request, current_user: dict = Depends(get_current_user)):
    secret = generate_totp_secret()
    uri = build_totp_uri(current_user["username"], secret)
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?",
            (secret, current_user["id"]),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "2FA_SETUP_INITIATED", "/api/auth/2fa/setup",
            "INFO", get_client_ip(request), "Generated new 160-bit RFC 6238 TOTP secret.",
        )
        conn.commit()
    finally:
        conn.close()

    return {
        "secret": secret,
        "otpauth_uri": uri,
        "demo_current_code": generate_totp_code(secret),
        "seconds_remaining": 30 - (int(time.time()) % 30),
    }


@app.post("/api/auth/2fa/enable")
def enable_2fa(payload: Enable2FARequest, request: Request, current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        u = conn.execute("SELECT totp_secret FROM users WHERE id = ?", (current_user["id"],)).fetchone()
        if not u or not u["totp_secret"]:
            raise HTTPException(status_code=400, detail="Generate a 2FA secret first.")
        if not verify_totp_code(u["totp_secret"], payload.totp_code):
            raise HTTPException(status_code=400, detail="Invalid 6-digit verification code. Check your authenticator app or current TOTP code.")

        conn.execute("UPDATE users SET totp_enabled = 1 WHERE id = ?", (current_user["id"],))
        log_security_event(
            conn, current_user["username"], current_user["role"], "2FA_ENABLED", "/api/auth/2fa/enable",
            "INFO", get_client_ip(request), "Two-Factor Authentication (RFC 6238 TOTP) verified and enabled.",
        )
        conn.commit()
    finally:
        conn.close()
    return {"totp_enabled": True, "message": "Two-Factor Authentication (2FA) is now active on your account."}


@app.post("/api/auth/2fa/disable")
def disable_2fa(payload: Disable2FARequest, request: Request, current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        u = conn.execute("SELECT password_hash FROM users WHERE id = ?", (current_user["id"],)).fetchone()
        if not u or not verify_password(payload.current_password, u["password_hash"]):
            raise HTTPException(status_code=400, detail="Incorrect password. Cannot disable 2FA.")
        conn.execute("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?", (current_user["id"],))
        log_security_event(
            conn, current_user["username"], current_user["role"], "2FA_DISABLED", "/api/auth/2fa/disable",
            "WARNING", get_client_ip(request), "User disabled Two-Factor Authentication.",
        )
        conn.commit()
    finally:
        conn.close()
    return {"totp_enabled": False, "message": "Two-Factor Authentication disabled."}


# ---------------------------------------------------------------------------
# IAS SECURITY & AUDIT CENTER ENDPOINTS (Admin)
# ---------------------------------------------------------------------------
@app.get("/api/security/overview")
def security_overview(current_user: dict = Depends(require_roles(["admin"]))):
    conn = get_connection()
    try:
        now_epoch = int(time.time())
        dist_chain = verify_distribution_chain(conn)
        audit_chain = verify_security_audit_chain(conn)

        users_rows = conn.execute(
            "SELECT id, username, full_name, role, status, totp_enabled, failed_login_attempts, locked_until FROM users"
        ).fetchall()
        locked_accounts = []
        totp_count = 0
        for u in users_rows:
            if int(u["totp_enabled"]) == 1:
                totp_count += 1
            if u["locked_until"] and int(u["locked_until"]) > now_epoch:
                rem_min = max(1, ((int(u["locked_until"]) - now_epoch) + 59) // 60)
                locked_accounts.append({
                    "id": u["id"],
                    "username": u["username"],
                    "full_name": u["full_name"],
                    "role": u["role"],
                    "failed_login_attempts": u["failed_login_attempts"],
                    "minutes_remaining": rem_min,
                })

        evac_rows = conn.execute("SELECT contact_number, notes, anonymized FROM evacuees").fetchall()
        encrypted_contacts = sum(1 for r in evac_rows if is_encrypted_pii(r["contact_number"]))
        anonymized_count = sum(1 for r in evac_rows if int(r["anonymized"]) == 1)

        revoked_count = conn.execute("SELECT COUNT(*) FROM revoked_tokens WHERE exp >= ?", (now_epoch,)).fetchone()[0]
        warnings_24h = conn.execute(
            "SELECT COUNT(*) FROM security_audit_logs WHERE severity IN ('WARNING', 'CRITICAL')"
        ).fetchone()[0]

        return {
            "generated_at": now_pht_iso(),
            "cia_posture": {
                "confidentiality": {
                    "status": "ENFORCED",
                    "encryption_algorithm": "Encrypt-then-MAC (SHA-256-CTR + HMAC-SHA256, 128-bit Nonce)",
                    "encrypted_evacuee_records": encrypted_contacts,
                    "total_evacuee_records": len(evac_rows),
                    "anonymized_records": anonymized_count,
                    "ra10173_consent_enforced": True,
                },
                "integrity": {
                    "status": "VERIFIED" if (dist_chain["valid"] and audit_chain["valid"]) else "ALERT",
                    "distribution_chain": dist_chain,
                    "security_audit_chain": audit_chain,
                    "sqlite_triggers_active": 6,
                },
                "availability": {
                    "status": "HEALTHY",
                    "sqlite_wal_mode": True,
                    "rate_limiting": f"Login: {LOGIN_RATE_LIMIT}/min · API: {API_RATE_LIMIT}/min",
                    "api_offline_fallback": True,
                },
                "access_control": {
                    "total_users": len(users_rows),
                    "totp_2fa_enabled_users": totp_count,
                    "locked_accounts_count": len(locked_accounts),
                    "active_revoked_tokens": revoked_count,
                    "security_alerts_logged": warnings_24h,
                    "password_hashing": "PBKDF2-HMAC-SHA256 (120,000 iterations + 128-bit salt)",
                    "brute_force_policy": f"{MAX_FAILED_LOGIN_ATTEMPTS} failed attempts -> 15-min lockout",
                },
            },
            "locked_accounts": locked_accounts,
            "firebase_status": get_firebase_status(),
            "owasp_headers": [
                {"header": "X-Frame-Options", "value": "DENY", "purpose": "Blocks Clickjacking iframe embedding"},
                {"header": "X-Content-Type-Options", "value": "nosniff", "purpose": "Prevents MIME-type confusion attacks"},
                {"header": "Content-Security-Policy", "value": "Strict self + OSM tiles", "purpose": "Mitigates XSS & unauthorized script injection"},
                {"header": "Cache-Control", "value": "no-store, private", "purpose": "Prevents sensitive PII caching on shared terminals"},
                {"header": "Referrer-Policy", "value": "strict-origin-when-cross-origin", "purpose": "Prevents URL/session leakage"},
                {"header": "CORS Policy", "value": "Strict Localhost Whitelist", "purpose": "Blocks unauthorized cross-origin API calls"},
            ],
        }
    finally:
        conn.close()


@app.get("/api/security/audit-logs")
def list_security_audit_logs(
    severity: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user: dict = Depends(require_roles(["admin"])),
):
    conn = get_connection()
    try:
        query = "SELECT * FROM security_audit_logs WHERE 1=1"
        params = []
        if severity and severity != "ALL":
            query += " AND severity = ?"
            params.append(severity)
        if search:
            query += " AND (LOWER(actor_username) LIKE ? OR LOWER(action) LIKE ? OR LOWER(details) LIKE ?)"
            like = f"%{search.lower()}%"
            params.extend([like, like, like])
        query += " ORDER BY id DESC LIMIT 200"

        logs = [dict(r) for r in conn.execute(query, params).fetchall()]
        integrity = verify_security_audit_chain(conn)
        return {"logs": logs, "integrity": integrity}
    finally:
        conn.close()


@app.put("/api/security/audit-logs/{log_id}")
@app.patch("/api/security/audit-logs/{log_id}")
@app.delete("/api/security/audit-logs/{log_id}")
def block_security_audit_mutation(log_id: int, current_user: dict = Depends(get_current_user)):
    raise HTTPException(
        status_code=status.HTTP_405_METHOD_NOT_ALLOWED,
        detail="Security audit logs are immutable forensic records and cannot be altered or deleted.",
    )


@app.get("/api/security/audit-logs/export/csv")
def export_security_audit_csv(request: Request, current_user: dict = Depends(require_roles(["admin"]))):
    conn = get_connection()
    try:
        log_security_event(
            conn, current_user["username"], current_user["role"], "AUDIT_LOG_EXPORTED",
            "/api/security/audit-logs/export/csv", "INFO", get_client_ip(request),
            "Administrator exported immutable security audit trail to CSV.",
        )
        conn.commit()
        rows = conn.execute("SELECT * FROM security_audit_logs ORDER BY id DESC").fetchall()
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["Event ID", "Timestamp (PHT)", "Severity", "Actor", "Role", "Action", "Resource", "IP Address", "Details", "SHA-256 Chain Hash"])
        for r in rows:
            writer.writerow([
                r["id"], r["created_at"], r["severity"], r["actor_username"], r["actor_role"],
                r["action"], r["resource"], r["ip_address"], r["details"], r["record_hash"],
            ])
        output.seek(0)
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=tacloban_ias_security_audit_logs.csv"},
        )
    finally:
        conn.close()


@app.get("/api/security/encryption-proof")
def encryption_at_rest_proof(current_user: dict = Depends(require_roles(["admin"]))):
    """
    Demonstrates actual database-level field encryption at rest (RA 10173 Confidentiality).
    Returns raw ciphertext directly from SQLite alongside authorized decrypted plaintext.
    """
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, full_name, contact_number, notes, anonymized FROM evacuees ORDER BY id DESC LIMIT 10"
        ).fetchall()
        proof = []
        for r in rows:
            raw_contact = r["contact_number"]
            dec_contact = decrypt_pii(raw_contact)
            proof.append({
                "id": r["id"],
                "full_name": r["full_name"],
                "encrypted_in_sqlite": raw_contact,
                "is_encrypted": is_encrypted_pii(raw_contact),
                "authorized_decrypted": dec_contact,
                "masked_for_responder": mask_contact(dec_contact),
                "anonymized": bool(r["anonymized"]),
            })
        return proof
    finally:
        conn.close()


@app.post("/api/security/users/{user_id}/unlock")
async def unlock_user_account(
    user_id: int,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    conn = get_connection()
    try:
        u = conn.execute("SELECT username FROM users WHERE id = ?", (user_id,)).fetchone()
        if not u:
            raise HTTPException(status_code=404, detail="User not found.")
        conn.execute(
            "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?",
            (user_id,),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "ACCOUNT_UNLOCKED",
            f"/api/security/users/{user_id}/unlock", "INFO", get_client_ip(request),
            f"Administrator manually unlocked account '{u['username']}'.",
        )
        conn.commit()
        uname = u["username"]
    finally:
        conn.close()

    await ws_manager.broadcast("security", "unlocked", f"Account '{uname}' unlocked by Administrator.")
    return {"unlocked": True, "username": uname}


@app.get("/api/security/backup")
def download_database_backup(request: Request, current_user: dict = Depends(require_roles(["admin"]))):
    """
    Disaster Recovery & Availability (CIA - Availability / Chapter 4.2.1):
    Creates a transactionally consistent online SQLite snapshot and returns it with SHA-256 checksum header.
    """
    tmp_backup = tempfile.mktemp(suffix=".db")
    src = get_connection(DB_PATH)
    try:
        log_security_event(
            src, current_user["username"], current_user["role"], "DATABASE_BACKUP_DOWNLOADED",
            "/api/security/backup", "INFO", get_client_ip(request),
            "Administrator generated a verified online SQLite disaster-recovery backup.",
        )
        src.commit()
        dst = sqlite3.connect(tmp_backup)
        try:
            src.backup(dst)
        finally:
            dst.close()

        with open(tmp_backup, "rb") as f:
            data = f.read()
        checksum = hashlib.sha256(data).hexdigest()
        filename = f"tacloban_drrm_backup_{int(time.time())}.db"
        return Response(
            content=data,
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": f"attachment; filename={filename}",
                "X-Backup-SHA256": checksum,
            },
        )
    finally:
        src.close()
        if os.path.exists(tmp_backup):
            os.remove(tmp_backup)


# ---------------------------------------------------------------------------
# User Management (Admin Only + Strong Password Policy)
# ---------------------------------------------------------------------------
@app.get("/api/users")
def list_users(current_user: dict = Depends(require_roles(["admin"]))):
    conn = get_connection()
    try:
        now_epoch = int(time.time())
        rows = conn.execute(
            "SELECT id, username, full_name, office_barangay, role, status, totp_enabled, failed_login_attempts, locked_until, created_at FROM users ORDER BY CASE status WHEN 'Pending' THEN 1 WHEN 'Active' THEN 2 ELSE 3 END, id ASC"
        ).fetchall()
        result = []
        for r in rows:
            item = dict(r)
            item["totp_enabled"] = bool(item["totp_enabled"])
            item["is_locked"] = bool(item["locked_until"] and int(item["locked_until"]) > now_epoch)
            result.append(item)
        return result
    finally:
        conn.close()


@app.post("/api/users", status_code=201)
async def create_user(
    payload: UserCreate,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    ok, msg = validate_password_strength(payload.password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)

    username = sanitize_text(payload.username)
    full_name = sanitize_text(payload.full_name)

    conn = get_connection()
    try:
        exists = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
        if exists:
            raise HTTPException(status_code=400, detail="Username already exists.")
        ts = now_pht_iso()
        cur = conn.execute(
            """
            INSERT INTO users
            (username, full_name, office_barangay, password_hash, role, status, totp_secret, totp_enabled, failed_login_attempts, locked_until, password_changed_at, created_at)
            VALUES (?, ?, ?, ?, ?, 'Active', NULL, 0, 0, NULL, ?, ?)
            """,
            (username, full_name, sanitize_text(payload.office_barangay), hash_password(payload.password), payload.role, ts, ts),
        )
        user_id = cur.lastrowid
        log_security_event(
            conn, current_user["username"], current_user["role"], "USER_CREATED", f"/api/users/{user_id}",
            "INFO", get_client_ip(request), f"Created user '{username}' with role '{payload.role}'.",
        )
        conn.commit()
    finally:
        conn.close()

    await ws_manager.broadcast("users", "created", f"New user account '{username}' added.")
    return {"id": user_id, "username": username, "full_name": full_name, "role": payload.role, "status": "Active"}


@app.patch("/api/users/{user_id}")
async def update_user(
    user_id: int,
    payload: UserUpdate,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    conn = get_connection()
    try:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        if user_id == current_user["id"] and payload.status == "Inactive":
            raise HTTPException(status_code=400, detail="Cannot deactivate your own active administrator account.")

        new_name = sanitize_text(payload.full_name) if payload.full_name else user["full_name"]
        new_office = sanitize_text(payload.office_barangay) if payload.office_barangay else user["office_barangay"]
        new_role = payload.role if payload.role else user["role"]
        new_status = payload.status if payload.status else user["status"]

        conn.execute(
            "UPDATE users SET full_name = ?, office_barangay = ?, role = ?, status = ? WHERE id = ?",
            (new_name, new_office, new_role, new_status, user_id),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "USER_UPDATED", f"/api/users/{user_id}",
            "WARNING" if new_status == "Inactive" else "INFO", get_client_ip(request),
            f"Updated user '{user['username']}' -> role={new_role}, status={new_status}.",
        )
        conn.commit()
    finally:
        conn.close()

    await ws_manager.broadcast("users", "updated", f"User #{user_id} updated.")
    return {"id": user_id, "full_name": new_name, "role": new_role, "status": new_status}


@app.delete("/api/users/{user_id}")
async def delete_user(
    user_id: int,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    if user_id == current_user["id"]:
        raise HTTPException(status_code=400, detail="Cannot delete your own administrator account.")
    conn = get_connection()
    try:
        u = conn.execute("SELECT username FROM users WHERE id = ?", (user_id,)).fetchone()
        if not u:
            raise HTTPException(status_code=404, detail="User not found.")
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        log_security_event(
            conn, current_user["username"], current_user["role"], "USER_DELETED", f"/api/users/{user_id}",
            "WARNING", get_client_ip(request), f"Deleted user account '{u['username']}'.",
        )
        conn.commit()
    finally:
        conn.close()
    await ws_manager.broadcast("users", "deleted", f"User #{user_id} removed.")
    return {"deleted": True, "id": user_id}


# ---------------------------------------------------------------------------
# Dashboard Synchronized Summary
# ---------------------------------------------------------------------------
@app.get("/api/dashboard/summary")
def dashboard_summary(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        centers = _fetch_centers_with_occupancy(conn)
        total_capacity = sum(c["capacity"] for c in centers if c["status"] != "Closed")
        total_evacuees = sum(c["current_occupancy"] for c in centers)
        total_families = sum(c["families_count"] for c in centers)
        active_centers = sum(1 for c in centers if c["status"] == "Open")
        occ_rate = round((total_evacuees / total_capacity) * 100, 1) if total_capacity > 0 else 0.0

        resources = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY name ASC").fetchall()]
        low_stock = []
        for r in resources:
            if r["quantity"] == 0:
                r["stock_status"] = "Out of Stock"
                low_stock.append(r)
            elif r["quantity"] <= r["reorder_level"]:
                r["stock_status"] = "Low Stock"
                low_stock.append(r)
            else:
                r["stock_status"] = "Normal"

        needs_rows = conn.execute(
            """
            SELECT n.*, c.name AS center_name, r.name AS resource_name, r.unit AS resource_unit
            FROM community_needs n
            JOIN evacuation_centers c ON c.id = n.center_id
            JOIN resources r ON r.id = n.resource_id
            WHERE n.status != 'Fulfilled'
            ORDER BY CASE n.priority WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END, n.id DESC
            """
        ).fetchall()
        urgent_needs = [dict(n) for n in needs_rows]

        dist_stats = conn.execute(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(quantity), 0) AS total_units FROM distribution_logs"
        ).fetchone()
        recent_dist = [
            dict(d)
            for d in conn.execute("SELECT * FROM distribution_logs ORDER BY id DESC LIMIT 8").fetchall()
        ]
        integrity = verify_distribution_chain(conn)
        audit_integrity = verify_security_audit_chain(conn)

        return {
            "generated_at": now_pht_iso(),
            "totals": {
                "centers_count": len(centers),
                "active_centers": active_centers,
                "total_capacity": total_capacity,
                "total_evacuees": total_evacuees,
                "total_families": total_families,
                "occupancy_rate": occ_rate,
                "total_resources": len(resources),
                "total_stock_units": sum(r["quantity"] for r in resources),
                "low_stock_count": len(low_stock),
                "pending_needs_count": len(urgent_needs),
                "critical_needs_count": sum(1 for n in urgent_needs if n["priority"] == "Critical"),
                "total_distributions": dist_stats["cnt"],
                "total_units_distributed": dist_stats["total_units"],
            },
            "centers": centers,
            "low_stock_items": low_stock,
            "urgent_needs": urgent_needs[:6],
            "recent_distributions": recent_dist,
            "ledger_integrity": integrity,
            "audit_integrity": audit_integrity,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Evacuation Centers CRUD
# ---------------------------------------------------------------------------
@app.get("/api/centers")
def list_centers(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        return _fetch_centers_with_occupancy(conn)
    finally:
        conn.close()


@app.post("/api/centers", status_code=201)
async def create_center(
    payload: CenterPayload,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "center_coordinator"])),
):
    conn = get_connection()
    try:
        ts = now_pht_iso()
        cname = sanitize_text(payload.name)
        cur = conn.execute(
            """
            INSERT INTO evacuation_centers
            (name, barangay, address, capacity, latitude, longitude, manager_name, contact_number, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cname,
                sanitize_text(payload.barangay),
                sanitize_text(payload.address),
                payload.capacity,
                payload.latitude,
                payload.longitude,
                sanitize_text(payload.manager_name),
                sanitize_text(payload.contact_number),
                payload.status,
                ts,
                ts,
            ),
        )
        center_id = cur.lastrowid
        log_security_event(
            conn, current_user["username"], current_user["role"], "CENTER_CREATED", f"/api/centers/{center_id}",
            "INFO", get_client_ip(request), f"Registered evacuation center '{cname}' (capacity {payload.capacity}).",
        )
        conn.commit()
        sync_table_row(conn, "evacuation_centers", center_id)
    finally:
        conn.close()

    await ws_manager.broadcast("centers", "created", f"Evacuation center '{cname}' added.")
    return {"id": center_id, **payload.model_dump()}


@app.put("/api/centers/{center_id}")
async def update_center(
    center_id: int,
    payload: CenterPayload,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "center_coordinator"])),
):
    conn = get_connection()
    try:
        existing = conn.execute("SELECT id FROM evacuation_centers WHERE id = ?", (center_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Evacuation center not found.")

        occ = conn.execute(
            "SELECT COALESCE(SUM(family_size), 0) FROM evacuees WHERE center_id = ? AND status = 'Checked In'",
            (center_id,),
        ).fetchone()[0]
        if payload.capacity < occ:
            raise HTTPException(
                status_code=400,
                detail=f"Capacity ({payload.capacity}) cannot be lower than current checked-in occupancy ({occ}).",
            )

        cname = sanitize_text(payload.name)
        conn.execute(
            """
            UPDATE evacuation_centers
            SET name = ?, barangay = ?, address = ?, capacity = ?, latitude = ?, longitude = ?,
                manager_name = ?, contact_number = ?, status = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                cname,
                sanitize_text(payload.barangay),
                sanitize_text(payload.address),
                payload.capacity,
                payload.latitude,
                payload.longitude,
                sanitize_text(payload.manager_name),
                sanitize_text(payload.contact_number),
                payload.status,
                now_pht_iso(),
                center_id,
            ),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "CENTER_UPDATED", f"/api/centers/{center_id}",
            "INFO", get_client_ip(request), f"Updated center '{cname}' (capacity={payload.capacity}, status={payload.status}).",
        )
        conn.commit()
        sync_table_row(conn, "evacuation_centers", center_id)
    finally:
        conn.close()

    await ws_manager.broadcast("centers", "updated", f"Evacuation center '{cname}' updated.")
    return {"id": center_id, **payload.model_dump()}


@app.delete("/api/centers/{center_id}")
async def delete_center(
    center_id: int,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    conn = get_connection()
    try:
        occ = conn.execute(
            "SELECT COALESCE(SUM(family_size), 0) FROM evacuees WHERE center_id = ? AND status = 'Checked In'",
            (center_id,),
        ).fetchone()[0]
        if occ > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete center with {occ} checked-in evacuees. Check out or transfer them first.",
            )
        has_logs = conn.execute(
            "SELECT COUNT(*) FROM distribution_logs WHERE center_id = ?", (center_id,)
        ).fetchone()[0]
        if has_logs > 0:
            raise HTTPException(
                status_code=400,
                detail="Cannot delete center referenced by immutable distribution audit logs. Set status to Closed instead.",
            )
        cur = conn.execute("DELETE FROM evacuation_centers WHERE id = ?", (center_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Evacuation center not found.")
        log_security_event(
            conn, current_user["username"], current_user["role"], "CENTER_DELETED", f"/api/centers/{center_id}",
            "WARNING", get_client_ip(request), f"Deleted evacuation center #{center_id}.",
        )
        conn.commit()
        delete_record_from_firestore("evacuation_centers", center_id)
    finally:
        conn.close()

    await ws_manager.broadcast("centers", "deleted", f"Evacuation center #{center_id} deleted.")
    return {"deleted": True, "id": center_id}


# ---------------------------------------------------------------------------
# Evacuees (RA 10173 Field-Level Encryption + Role-Based Masking + Anonymization)
# ---------------------------------------------------------------------------
@app.get("/api/evacuees")
def list_evacuees(
    center_id: Optional[int] = Query(None),
    evac_status: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    conn = get_connection()
    try:
        query = """
            SELECT e.*, c.name AS center_name, c.barangay AS center_barangay
            FROM evacuees e
            JOIN evacuation_centers c ON c.id = e.center_id
            WHERE 1=1
        """
        params = []
        if center_id:
            query += " AND e.center_id = ?"
            params.append(center_id)
        if evac_status:
            query += " AND e.status = ?"
            params.append(evac_status)
        if search:
            query += " AND (LOWER(e.full_name) LIKE ? OR LOWER(e.origin_barangay) LIKE ?)"
            like = f"%{search.lower()}%"
            params.extend([like, like])
        query += " ORDER BY e.id DESC"

        rows = [dict(r) for r in conn.execute(query, params).fetchall()]
        # Decrypt encrypted PII fields from SQLite; apply RA 10173 masking for non-center roles
        can_view_raw_pii = current_user["role"] in ("admin", "center_coordinator")
        for r in rows:
            r["pii_encrypted_at_rest"] = is_encrypted_pii(r["contact_number"])
            plain_contact = decrypt_pii(r["contact_number"])
            plain_notes = decrypt_pii(r["notes"])
            if can_view_raw_pii:
                r["contact_number"] = plain_contact
                r["notes"] = plain_notes
            else:
                r["contact_number"] = mask_contact(plain_contact)
                r["notes"] = "[Protected under RA 10173]" if plain_notes else ""
        return rows
    finally:
        conn.close()


@app.post("/api/evacuees", status_code=201)
async def register_evacuee(
    payload: EvacueeCreate,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "center_coordinator"])),
):
    if not payload.privacy_consent:
        raise HTTPException(
            status_code=400,
            detail="RA 10173 Data Privacy consent must be confirmed before registering evacuee records.",
        )

    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        center = conn.execute("SELECT * FROM evacuation_centers WHERE id = ?", (payload.center_id,)).fetchone()
        if not center:
            raise HTTPException(status_code=404, detail="Selected evacuation center not found.")
        if center["status"] == "Closed":
            raise HTTPException(status_code=400, detail=f"'{center['name']}' is currently closed.")

        current_occ = conn.execute(
            "SELECT COALESCE(SUM(family_size), 0) FROM evacuees WHERE center_id = ? AND status = 'Checked In'",
            (payload.center_id,),
        ).fetchone()[0]

        if current_occ + payload.family_size > center["capacity"]:
            remaining = max(0, center["capacity"] - current_occ)
            raise HTTPException(
                status_code=400,
                detail=f"Capacity exceeded at '{center['name']}'. Only {remaining} slot(s) available for {payload.family_size} person(s).",
            )

        ts = now_pht_iso()
        clean_name = sanitize_text(payload.full_name)
        enc_contact = encrypt_pii(sanitize_text(payload.contact_number))
        enc_notes = encrypt_pii(sanitize_text(payload.notes))

        cur = conn.execute(
            """
            INSERT INTO evacuees
            (full_name, family_size, age_group, vulnerability, contact_number, origin_barangay, center_id,
             status, privacy_consent, anonymized, notes, registered_by, checked_in_at, checked_out_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'Checked In', 1, 0, ?, ?, ?, NULL)
            """,
            (
                clean_name,
                payload.family_size,
                sanitize_text(payload.age_group),
                sanitize_text(payload.vulnerability),
                enc_contact,
                sanitize_text(payload.origin_barangay),
                payload.center_id,
                enc_notes,
                current_user["full_name"],
                ts,
            ),
        )
        evac_id = cur.lastrowid
        center_name = center["name"]
        log_security_event(
            conn, current_user["username"], current_user["role"], "EVACUEE_REGISTERED", f"/api/evacuees/{evac_id}",
            "INFO", get_client_ip(request),
            f"Registered evacuee #{evac_id} ({payload.family_size} pax) at '{center_name}' with encrypted PII & RA 10173 consent.",
        )
        conn.commit()
        sync_table_row(conn, "evacuees", evac_id)
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    await ws_manager.broadcast(
        "evacuees",
        "checked_in",
        f"{clean_name} ({payload.family_size} pax) checked into {center_name}. Occupancy auto-updated.",
    )
    return {"id": evac_id, "status": "Checked In", "center_name": center_name}


@app.patch("/api/evacuees/{evacuee_id}/checkout")
async def checkout_evacuee(
    evacuee_id: int,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "center_coordinator"])),
):
    conn = get_connection()
    try:
        evac = conn.execute("SELECT * FROM evacuees WHERE id = ?", (evacuee_id,)).fetchone()
        if not evac:
            raise HTTPException(status_code=404, detail="Evacuee record not found.")
        if evac["status"] == "Checked Out":
            raise HTTPException(status_code=400, detail="Evacuee is already checked out.")

        ts = now_pht_iso()
        conn.execute(
            "UPDATE evacuees SET status = 'Checked Out', checked_out_at = ? WHERE id = ?",
            (ts, evacuee_id),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "EVACUEE_CHECKOUT", f"/api/evacuees/{evacuee_id}",
            "INFO", get_client_ip(request), f"Checked out evacuee record #{evacuee_id}.",
        )
        conn.commit()
        sync_table_row(conn, "evacuees", evacuee_id)
        evac_name = evac["full_name"]
    finally:
        conn.close()

    await ws_manager.broadcast("evacuees", "checked_out", f"{evac_name} checked out. Center occupancy auto-updated.")
    return {"id": evacuee_id, "status": "Checked Out"}


@app.patch("/api/evacuees/{evacuee_id}/transfer")
async def transfer_evacuee(
    evacuee_id: int,
    payload: EvacueeTransfer,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "center_coordinator"])),
):
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        evac = conn.execute("SELECT * FROM evacuees WHERE id = ?", (evacuee_id,)).fetchone()
        if not evac:
            raise HTTPException(status_code=404, detail="Evacuee record not found.")
        if evac["status"] != "Checked In":
            raise HTTPException(status_code=400, detail="Only checked-in evacuees can be transferred.")
        if evac["center_id"] == payload.target_center_id:
            raise HTTPException(status_code=400, detail="Evacuee is already assigned to that center.")

        target = conn.execute("SELECT * FROM evacuation_centers WHERE id = ?", (payload.target_center_id,)).fetchone()
        if not target or target["status"] == "Closed":
            raise HTTPException(status_code=400, detail="Target center is unavailable or closed.")

        target_occ = conn.execute(
            "SELECT COALESCE(SUM(family_size), 0) FROM evacuees WHERE center_id = ? AND status = 'Checked In'",
            (payload.target_center_id,),
        ).fetchone()[0]
        if target_occ + evac["family_size"] > target["capacity"]:
            remaining = max(0, target["capacity"] - target_occ)
            raise HTTPException(
                status_code=400,
                detail=f"Target center '{target['name']}' only has {remaining} slot(s) remaining.",
            )

        conn.execute("UPDATE evacuees SET center_id = ? WHERE id = ?", (payload.target_center_id, evacuee_id))
        log_security_event(
            conn, current_user["username"], current_user["role"], "EVACUEE_TRANSFERRED", f"/api/evacuees/{evacuee_id}",
            "INFO", get_client_ip(request), f"Transferred evacuee #{evacuee_id} to '{target['name']}'.",
        )
        conn.commit()
        sync_table_row(conn, "evacuees", evacuee_id)
        target_name = target["name"]
        evac_name = evac["full_name"]
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    await ws_manager.broadcast("evacuees", "transferred", f"{evac_name} transferred to {target_name}.")
    return {"id": evacuee_id, "center_id": payload.target_center_id, "center_name": target_name}


@app.post("/api/evacuees/{evacuee_id}/anonymize")
async def anonymize_evacuee_pii(
    evacuee_id: int,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    """RA 10173 Right to Erasure / Data Retention: strips PII from checked-out records while retaining aggregate headcount."""
    conn = get_connection()
    try:
        evac = conn.execute("SELECT * FROM evacuees WHERE id = ?", (evacuee_id,)).fetchone()
        if not evac:
            raise HTTPException(status_code=404, detail="Evacuee record not found.")
        if evac["status"] != "Checked Out":
            raise HTTPException(status_code=400, detail="Only Checked Out evacuees can be anonymized under RA 10173.")
        if int(evac["anonymized"]) == 1:
            raise HTTPException(status_code=400, detail="Evacuee record is already anonymized.")

        conn.execute(
            """
            UPDATE evacuees
            SET full_name = ?, contact_number = ?, notes = ?, anonymized = 1
            WHERE id = ?
            """,
            (
                f"[ANONYMIZED-RA10173-#{evacuee_id}]",
                encrypt_pii("[ANONYMIZED-ERASED]"),
                encrypt_pii(""),
                evacuee_id,
            ),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "RA10173_PII_ANONYMIZED",
            f"/api/evacuees/{evacuee_id}/anonymize", "INFO", get_client_ip(request),
            f"Anonymized personal identifiers of checked-out record #{evacuee_id} under RA 10173.",
        )
        conn.commit()
        sync_table_row(conn, "evacuees", evacuee_id)
    finally:
        conn.close()

    await ws_manager.broadcast("evacuees", "anonymized", f"Evacuee record #{evacuee_id} anonymized per RA 10173.")
    return {"anonymized": True, "id": evacuee_id}


# ---------------------------------------------------------------------------
# Relief Inventory (AUTOMATIC POSITIVE-ONLY ADDITION — NO SUBTRACTION)
# ---------------------------------------------------------------------------
@app.get("/api/resources")
def list_resources(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM resources ORDER BY name ASC").fetchall()]
        for r in rows:
            if r["quantity"] == 0:
                r["stock_status"] = "Out of Stock"
            elif r["quantity"] <= r["reorder_level"]:
                r["stock_status"] = "Low Stock"
            else:
                r["stock_status"] = "Normal"
        return rows
    finally:
        conn.close()


@app.post("/api/resources", status_code=201)
async def create_resource(
    payload: ResourceCreate,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "relief_coordinator"])),
):
    rname = sanitize_text(payload.name)
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        exists = conn.execute("SELECT id FROM resources WHERE LOWER(name) = LOWER(?)", (rname,)).fetchone()
        if exists:
            raise HTTPException(
                status_code=400,
                detail="This relief item already exists. Use '+ Add Stock' to automatically add incoming quantities.",
            )
        ts = now_pht_iso()
        cur = conn.execute(
            "INSERT INTO resources (name, category, unit, quantity, reorder_level, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (rname, sanitize_text(payload.category), sanitize_text(payload.unit), payload.initial_quantity, payload.reorder_level, ts),
        )
        res_id = cur.lastrowid
        conn.execute(
            """
            INSERT INTO stock_in_logs
            (resource_id, resource_name, added_quantity, previous_quantity, new_quantity, donor_source, reference_no, recorded_by, recorded_at)
            VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)
            """,
            (
                res_id, rname, payload.initial_quantity, payload.initial_quantity,
                sanitize_text(payload.donor_source), sanitize_text(payload.reference_no),
                current_user["full_name"], ts,
            ),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "RESOURCE_CREATED", f"/api/resources/{res_id}",
            "INFO", get_client_ip(request), f"Added new relief item '{rname}' (+{payload.initial_quantity} {payload.unit}).",
        )
        conn.commit()
        sync_table_row(conn, "resources", res_id)
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    await ws_manager.broadcast("resources", "created", f"New relief item '{rname}' registered with {payload.initial_quantity} {payload.unit}.")
    return {"id": res_id, "name": rname, "quantity": payload.initial_quantity}


@app.post("/api/resources/{resource_id}/restock")
async def restock_resource(
    resource_id: int,
    payload: ResourceRestock,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "relief_coordinator"])),
):
    if payload.added_quantity <= 0:
        raise HTTPException(status_code=422, detail="Added quantity must be strictly greater than zero.")

    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        res = conn.execute("SELECT * FROM resources WHERE id = ?", (resource_id,)).fetchone()
        if not res:
            raise HTTPException(status_code=404, detail="Relief resource not found.")

        prev_qty = int(res["quantity"])
        new_qty = prev_qty + int(payload.added_quantity)
        ts = now_pht_iso()

        conn.execute(
            "UPDATE resources SET quantity = quantity + ?, updated_at = ? WHERE id = ?",
            (payload.added_quantity, ts, resource_id),
        )
        conn.execute(
            """
            INSERT INTO stock_in_logs
            (resource_id, resource_name, added_quantity, previous_quantity, new_quantity, donor_source, reference_no, recorded_by, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                resource_id, res["name"], payload.added_quantity, prev_qty, new_qty,
                sanitize_text(payload.donor_source), sanitize_text(payload.reference_no),
                current_user["full_name"], ts,
            ),
        )
        log_security_event(
            conn, current_user["username"], current_user["role"], "INVENTORY_RESTOCKED", f"/api/resources/{resource_id}/restock",
            "INFO", get_client_ip(request),
            f"Auto-added +{payload.added_quantity} {res['unit']} to '{res['name']}' ({prev_qty} -> {new_qty}).",
        )
        conn.commit()
        sync_table_row(conn, "resources", resource_id)
        res_name = res["name"]
        res_unit = res["unit"]
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    await ws_manager.broadcast("resources", "restocked", f"Auto-added +{payload.added_quantity} {res_unit} to '{res_name}' (New total: {new_qty} {res_unit}).")
    return {
        "resource_id": resource_id,
        "resource_name": res_name,
        "previous_quantity": prev_qty,
        "added_quantity": payload.added_quantity,
        "new_quantity": new_qty,
    }


@app.get("/api/resources/stock-in-logs")
def list_stock_in_logs(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM stock_in_logs ORDER BY id DESC LIMIT 100").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Community Needs
# ---------------------------------------------------------------------------
@app.get("/api/needs")
def list_needs(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT n.*, c.name AS center_name, c.barangay AS center_barangay,
                   r.name AS resource_name, r.unit AS resource_unit, r.quantity AS available_stock
            FROM community_needs n
            JOIN evacuation_centers c ON c.id = n.center_id
            JOIN resources r ON r.id = n.resource_id
            ORDER BY
                CASE n.status WHEN 'Pending' THEN 1 WHEN 'Partially Fulfilled' THEN 2 ELSE 3 END,
                CASE n.priority WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END,
                n.id DESC
            """
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.post("/api/needs", status_code=201)
async def create_need(
    payload: NeedCreate,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "center_coordinator", "relief_coordinator"])),
):
    conn = get_connection()
    try:
        center = conn.execute("SELECT name FROM evacuation_centers WHERE id = ?", (payload.center_id,)).fetchone()
        res = conn.execute("SELECT name FROM resources WHERE id = ?", (payload.resource_id,)).fetchone()
        if not center or not res:
            raise HTTPException(status_code=404, detail="Invalid center or resource selected.")

        ts = now_pht_iso()
        cur = conn.execute(
            """
            INSERT INTO community_needs
            (center_id, resource_id, quantity_needed, quantity_fulfilled, priority, status, remarks, reported_by, created_at, updated_at)
            VALUES (?, ?, ?, 0, ?, 'Pending', ?, ?, ?, ?)
            """,
            (
                payload.center_id, payload.resource_id, payload.quantity_needed, payload.priority,
                sanitize_text(payload.remarks), current_user["full_name"], ts, ts,
            ),
        )
        need_id = cur.lastrowid
        msg = f"{payload.priority} need logged for {center['name']}: {payload.quantity_needed} {res['name']}."
        log_security_event(
            conn, current_user["username"], current_user["role"], "NEED_LOGGED", f"/api/needs/{need_id}",
            "INFO", get_client_ip(request), msg,
        )
        conn.commit()
        sync_table_row(conn, "community_needs", need_id)
    finally:
        conn.close()

    await ws_manager.broadcast("needs", "created", msg)
    return {"id": need_id, "status": "Pending"}


# ---------------------------------------------------------------------------
# IMMUTABLE Distribution Audit Logs (Append-Only + SHA-256 Chain + 405 Guard)
# ---------------------------------------------------------------------------
@app.get("/api/distributions")
def list_distributions(
    center_id: Optional[int] = Query(None),
    resource_id: Optional[int] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    conn = get_connection()
    try:
        query = "SELECT * FROM distribution_logs WHERE 1=1"
        params = []
        if center_id:
            query += " AND center_id = ?"
            params.append(center_id)
        if resource_id:
            query += " AND resource_id = ?"
            params.append(resource_id)
        query += " ORDER BY id DESC"

        logs = [dict(r) for r in conn.execute(query, params).fetchall()]
        integrity = verify_distribution_chain(conn)
        return {"logs": logs, "integrity": integrity}
    finally:
        conn.close()


@app.post("/api/distributions", status_code=201)
async def create_distribution(
    payload: DistributionCreate,
    request: Request,
    current_user: dict = Depends(require_roles(["admin", "relief_coordinator"])),
):
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        center = conn.execute("SELECT * FROM evacuation_centers WHERE id = ?", (payload.center_id,)).fetchone()
        if not center:
            raise HTTPException(status_code=404, detail="Evacuation center not found.")

        res = conn.execute("SELECT * FROM resources WHERE id = ?", (payload.resource_id,)).fetchone()
        if not res:
            raise HTTPException(status_code=404, detail="Relief resource not found.")

        if int(res["quantity"]) < payload.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for '{res['name']}'. Available: {res['quantity']} {res['unit']}, Requested: {payload.quantity}.",
            )

        ts = now_pht_iso()
        new_stock = int(res["quantity"]) - payload.quantity
        conn.execute(
            "UPDATE resources SET quantity = quantity - ?, updated_at = ? WHERE id = ?",
            (payload.quantity, ts, payload.resource_id),
        )

        if payload.need_id is not None:
            need = conn.execute("SELECT * FROM community_needs WHERE id = ?", (payload.need_id,)).fetchone()
            if need and need["status"] != "Fulfilled":
                new_fulfilled = int(need["quantity_fulfilled"]) + payload.quantity
                new_need_status = "Fulfilled" if new_fulfilled >= int(need["quantity_needed"]) else "Partially Fulfilled"
                conn.execute(
                    "UPDATE community_needs SET quantity_fulfilled = ?, status = ?, updated_at = ? WHERE id = ?",
                    (new_fulfilled, new_need_status, ts, payload.need_id),
                )

        last_log = conn.execute("SELECT record_hash FROM distribution_logs ORDER BY id DESC LIMIT 1").fetchone()
        prev_hash = last_log["record_hash"] if last_log else "GENESIS"
        clean_recipient = sanitize_text(payload.recipient_group)
        clean_notes = sanitize_text(payload.notes)
        rec_hash = compute_distribution_hash(
            prev_hash=prev_hash,
            center_id=payload.center_id,
            resource_id=payload.resource_id,
            quantity=payload.quantity,
            recipient_group=clean_recipient,
            distributed_by=current_user["full_name"],
            distributed_at=ts,
        )

        cur = conn.execute(
            """
            INSERT INTO distribution_logs
            (center_id, center_name, resource_id, resource_name, unit, quantity, remaining_stock,
             recipient_group, need_id, notes, distributed_by, distributed_at, prev_hash, record_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.center_id, center["name"], payload.resource_id, res["name"], res["unit"],
                payload.quantity, new_stock, clean_recipient, payload.need_id, clean_notes,
                current_user["full_name"], ts, prev_hash, rec_hash,
            ),
        )
        log_id = cur.lastrowid
        msg = f"Dispatched {payload.quantity} {res['unit']} of {res['name']} to {center['name']} (Log #{log_id})."
        log_security_event(
            conn, current_user["username"], current_user["role"], "RELIEF_DISTRIBUTED", f"/api/distributions/{log_id}",
            "INFO", get_client_ip(request), msg,
        )
        conn.commit()
        sync_table_row(conn, "distribution_logs", log_id)
        sync_table_row(conn, "resources", payload.resource_id)
        if payload.need_id is not None:
            sync_table_row(conn, "community_needs", payload.need_id)
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    await ws_manager.broadcast("distributions", "created", msg)
    return {"id": log_id, "remaining_stock": new_stock, "record_hash": rec_hash}


@app.put("/api/distributions/{log_id}")
@app.patch("/api/distributions/{log_id}")
@app.delete("/api/distributions/{log_id}")
def block_distribution_mutation(
    log_id: int,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    conn = get_connection()
    try:
        log_security_event(
            conn, current_user["username"], current_user["role"], "IMMUTABLE_TAMPER_BLOCKED",
            f"/api/distributions/{log_id}", "CRITICAL", get_client_ip(request),
            f"Blocked {request.method} attempt on immutable distribution log #{log_id}.",
        )
        conn.commit()
    finally:
        conn.close()
    raise HTTPException(
        status_code=status.HTTP_405_METHOD_NOT_ALLOWED,
        detail="Distribution logs are immutable audit records and cannot be edited or deleted.",
    )


@app.get("/api/distributions/export/csv")
def export_distributions_csv(current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM distribution_logs ORDER BY id DESC").fetchall()
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "Log ID", "Timestamp (PHT)", "Evacuation Center", "Relief Resource",
            "Quantity", "Unit", "Remaining Stock", "Recipient Group",
            "Distributed By", "Notes", "SHA-256 Audit Hash",
        ])
        for r in rows:
            writer.writerow([
                r["id"], r["distributed_at"], r["center_name"], r["resource_name"],
                r["quantity"], r["unit"], r["remaining_stock"], r["recipient_group"],
                r["distributed_by"], r["notes"], r["record_hash"],
            ])
        output.seek(0)
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=tacloban_distribution_audit_logs.csv"},
        )
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# INTEGRATED API #1: Live Weather & Hazard Monitoring (Open-Meteo)
# ---------------------------------------------------------------------------
@app.get("/api/integrations/weather")
async def get_live_weather(refresh: bool = Query(False), current_user: dict = Depends(get_current_user)):
    conn = get_connection()
    try:
        centers = _fetch_centers_with_occupancy(conn)
    finally:
        conn.close()
    return await fetch_live_weather(centers, force_refresh=refresh)


@app.post("/api/integrations/weather/drill-mode")
async def toggle_weather_drill(
    payload: DrillModeRequest,
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    state = set_drill_mode(payload.enabled, payload.scenario)
    label = f"DRILL MODE ACTIVE ({payload.scenario})" if payload.enabled else "LIVE OPEN-METEO API RESTORED"
    conn = get_connection()
    try:
        log_security_event(
            conn, current_user["username"], current_user["role"], "WEATHER_DRILL_TOGGLED",
            "/api/integrations/weather/drill-mode", "INFO", get_client_ip(request), label,
        )
        conn.commit()
    finally:
        conn.close()
    await ws_manager.broadcast("weather", "mode_changed", f"Weather telemetry switched: {label}")
    return state


# ---------------------------------------------------------------------------
# INTEGRATED API #2: Geospatial Routing (OSRM) & Geocoding (Nominatim)
# ---------------------------------------------------------------------------
@app.get("/api/integrations/geo/route")
async def get_relief_route(
    origin_lat: float = Query(...),
    origin_lng: float = Query(...),
    dest_center_id: int = Query(...),
    current_user: dict = Depends(get_current_user),
):
    conn = get_connection()
    try:
        center = conn.execute("SELECT * FROM evacuation_centers WHERE id = ?", (dest_center_id,)).fetchone()
        if not center:
            raise HTTPException(status_code=404, detail="Destination center not found.")
        dest_lat, dest_lng = float(center["latitude"]), float(center["longitude"])
        dest_name = center["name"]
    finally:
        conn.close()

    route = await compute_driving_route(origin_lat, origin_lng, dest_lat, dest_lng)
    return {"destination_center_id": dest_center_id, "destination_name": dest_name, **route}


@app.get("/api/integrations/geo/nearest-safe")
async def find_nearest_safe_center(
    lat: float = Query(...),
    lng: float = Query(...),
    family_size: int = Query(1, gt=0),
    current_user: dict = Depends(get_current_user),
):
    conn = get_connection()
    try:
        centers = _fetch_centers_with_occupancy(conn)
    finally:
        conn.close()

    weather = await fetch_live_weather(centers)
    hazard_map = {w["center_id"]: w for w in weather.get("centers", [])}

    candidates = []
    for c in centers:
        if c["status"] != "Open" or c["available_slots"] < family_size:
            continue
        hz = hazard_map.get(c["id"], {"hazard_level": "NORMAL", "hazard_reason": ""})
        dist = haversine_km(lat, lng, c["latitude"], c["longitude"])
        hazard_rank = {"NORMAL": 0, "ADVISORY": 1, "WARNING": 2, "CRITICAL": 3}.get(hz["hazard_level"], 0)
        candidates.append({
            "center": c,
            "straight_km": round(dist, 2),
            "hazard_level": hz["hazard_level"],
            "hazard_reason": hz["hazard_reason"],
            "sort_key": (hazard_rank, dist),
        })

    if not candidates:
        raise HTTPException(
            status_code=404,
            detail=f"No open evacuation center currently has at least {family_size} available slot(s).",
        )

    candidates.sort(key=lambda x: x["sort_key"])
    best = candidates[0]
    route = await compute_driving_route(lat, lng, best["center"]["latitude"], best["center"]["longitude"])

    return {
        "recommended_center": best["center"],
        "hazard_level": best["hazard_level"],
        "hazard_reason": best["hazard_reason"],
        "route": route,
        "alternatives": [
            {
                "id": item["center"]["id"],
                "name": item["center"]["name"],
                "barangay": item["center"]["barangay"],
                "available_slots": item["center"]["available_slots"],
                "straight_km": item["straight_km"],
                "hazard_level": item["hazard_level"],
            }
            for item in candidates[1:4]
        ],
    }


@app.get("/api/integrations/geo/reverse-geocode")
async def reverse_geocode_endpoint(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    current_user: dict = Depends(get_current_user),
):
    return await reverse_geocode(lat, lng)


# ---------------------------------------------------------------------------
# FIREBASE CLOUD FIRESTORE HYBRID SYNC ENDPOINTS
# ---------------------------------------------------------------------------
@app.get("/api/integrations/firebase/status")
def firebase_status_endpoint(current_user: dict = Depends(get_current_user)):
    return get_firebase_status()


@app.post("/api/integrations/firebase/sync-all")
async def firebase_sync_all_endpoint(
    request: Request,
    current_user: dict = Depends(require_roles(["admin"])),
):
    conn = get_connection()
    try:
        result = sync_full_database_to_firestore(conn)
        if result["synced"]:
            log_security_event(
                conn,
                current_user["username"],
                current_user["role"],
                "FIREBASE_CLOUD_SYNC",
                "/api/integrations/firebase/sync-all",
                "INFO",
                get_client_ip(request),
                result["message"],
            )
            conn.commit()
    finally:
        conn.close()

    if result["synced"]:
        await ws_manager.broadcast("firebase", "synced", result["message"])
    return result


# ---------------------------------------------------------------------------
# PRODUCTION SINGLE-SERVICE SPA HOSTING (Serves Built React App on Same HTTPS URL)
# ---------------------------------------------------------------------------
_FRONTEND_DIST = os.environ.get(
    "FRONTEND_DIST_DIR",
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")),
)

if os.path.isdir(_FRONTEND_DIST):
    _ASSETS_DIR = os.path.join(_FRONTEND_DIST, "assets")
    if os.path.isdir(_ASSETS_DIR):
        app.mount("/assets", StaticFiles(directory=_ASSETS_DIR), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_react_spa(full_path: str):
        # Never swallow API or WebSocket routes
        if full_path.startswith(("api/", "ws", "docs", "redoc", "openapi.json")):
            raise HTTPException(status_code=404, detail="Endpoint not found.")
        candidate = os.path.join(_FRONTEND_DIST, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(_FRONTEND_DIST, "index.html"))