import base64
import hashlib
import hmac
import json
import os
import secrets
import time
import uuid
from typing import Iterable, Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

SECRET_KEY = os.environ.get("EVAC_SECRET_KEY", "tacloban-cdrrmo-evac-relief-2026-ias-secret-key")
TOKEN_EXPIRE_SECONDS = 60 * 60 * 8  # 8-hour shift operational session
MAX_FAILED_LOGIN_ATTEMPTS = 5
LOCKOUT_DURATION_SECONDS = 15 * 60  # 15-minute brute-force lockout

security = HTTPBearer(auto_error=False)


def hash_password(password: str, salt: Optional[str] = None) -> str:
    """Hash password with PBKDF2-HMAC-SHA256 (120,000 iterations) and random 128-bit salt."""
    if salt is None:
        salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, expected_hex = stored_hash.split("$", 1)
    except ValueError:
        return False
    computed = hash_password(password, salt)
    return hmac.compare_digest(computed, f"{salt}${expected_hex}")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(payload: dict) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    body = {
        **payload,
        "jti": str(uuid.uuid4()),
        "iat": now,
        "exp": now + TOKEN_EXPIRE_SECONDS,
    }
    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    body_b64 = _b64url_encode(json.dumps(body, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{body_b64}".encode("ascii")
    sig = hmac.new(SECRET_KEY.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header_b64}.{body_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str, check_revocation: bool = True) -> dict:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Invalid token format")
        header_b64, body_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{body_b64}".encode("ascii")
        expected_sig = hmac.new(SECRET_KEY.encode("utf-8"), signing_input, hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            raise ValueError("Invalid token signature")
        payload = json.loads(_b64url_decode(body_b64).decode("utf-8"))
        if payload.get("exp", 0) < int(time.time()):
            raise ValueError("Session token expired")
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Authentication failed: {exc}",
        )

    if check_revocation and payload.get("jti"):
        from database import is_token_revoked
        if is_token_revoked(payload["jti"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session token has been revoked. Please sign in again.",
            )

    return payload


def get_client_ip(request: Optional[Request]) -> str:
    if not request:
        return "127.0.0.1"
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> dict:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header.",
        )
    return decode_access_token(credentials.credentials, check_revocation=True)


def require_roles(allowed_roles: Iterable[str]):
    allowed = set(allowed_roles)

    def _checker(request: Request, current_user: dict = Depends(get_current_user)) -> dict:
        if current_user.get("role") not in allowed:
            from database import get_connection, log_security_event
            conn = get_connection()
            try:
                log_security_event(
                    conn=conn,
                    actor_username=current_user.get("username", "unknown"),
                    actor_role=current_user.get("role", "unknown"),
                    action="UNAUTHORIZED_ACCESS",
                    resource=str(request.url.path),
                    severity="WARNING",
                    ip_address=get_client_ip(request),
                    details=f"RBAC blocked access. Required role(s): {', '.join(sorted(allowed))}.",
                )
                conn.commit()
            finally:
                conn.close()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied (RBAC). Required role: {', '.join(sorted(allowed))}.",
            )
        return current_user

    return _checker
