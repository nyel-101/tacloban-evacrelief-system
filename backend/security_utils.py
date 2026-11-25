"""
Information Assurance & Security (IAS) Core Cryptographic & Sanitization Utilities.
Uses Python standard library cryptography primitives (zero external C-compiler dependencies):
  1. Authenticated Field-Level Encryption at Rest (Encrypt-then-MAC: SHA-256-CTR + HMAC-SHA256)
  2. RFC 6238 Time-Based One-Time Password (TOTP) 2FA (Google Authenticator / Authy compatible)
  3. NIST/OWASP Password Complexity Enforcement
  4. Input Sanitization (XSS / control character neutralization) & RA 10173 PII Masking
"""
import base64
import hashlib
import hmac
import os
import re
import secrets
import struct
import time
from typing import Tuple

MASTER_KEY_SEED = os.environ.get(
    "EVAC_MASTER_ENCRYPTION_KEY",
    "tacloban-cdrrmo-ra10173-master-encryption-key-2026-lnu",
).encode("utf-8")

# Separate subkeys derived via domain-separated SHA-256 (key separation best practice)
_ENC_KEY = hashlib.sha256(b"ENC_SUBKEY|" + MASTER_KEY_SEED).digest()
_MAC_KEY = hashlib.sha256(b"MAC_SUBKEY|" + MASTER_KEY_SEED).digest()

ENC_PREFIX = "ENC:v1:"


def _keystream(nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(_ENC_KEY + nonce + struct.pack(">I", counter)).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_pii(plaintext: str) -> str:
    """
    Encrypts sensitive PII (e.g., evacuee contact numbers, medical notes) at rest
    using Encrypt-then-MAC with a random 128-bit nonce per record.
    """
    if plaintext is None:
        return ""
    text = str(plaintext)
    if text == "" or text.startswith(ENC_PREFIX):
        return text

    nonce = secrets.token_bytes(16)
    plain_bytes = text.encode("utf-8")
    stream = _keystream(nonce, len(plain_bytes))
    ciphertext = bytes(a ^ b for a, b in zip(plain_bytes, stream))
    tag = hmac.new(_MAC_KEY, nonce + ciphertext, hashlib.sha256).digest()
    packed = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return ENC_PREFIX + packed


def decrypt_pii(stored_value: str) -> str:
    """
    Verifies HMAC-SHA256 integrity tag before decrypting PII.
    Detects any database tampering with encrypted ciphertext.
    """
    if not stored_value:
        return ""
    if not stored_value.startswith(ENC_PREFIX):
        return stored_value

    raw = base64.urlsafe_b64decode(stored_value[len(ENC_PREFIX):].encode("ascii"))
    if len(raw) < 48:
        raise ValueError("Corrupted ciphertext record.")
    nonce = raw[:16]
    tag = raw[16:48]
    ciphertext = raw[48:]

    expected_tag = hmac.new(_MAC_KEY, nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        raise ValueError("Ciphertext integrity check failed (HMAC mismatch — possible tampering).")

    stream = _keystream(nonce, len(ciphertext))
    plain_bytes = bytes(a ^ b for a, b in zip(ciphertext, stream))
    return plain_bytes.decode("utf-8")


def is_encrypted_pii(value: str) -> bool:
    return bool(value and str(value).startswith(ENC_PREFIX))


def mask_contact(contact: str) -> str:
    """RA 10173 Data Minimization: masks personal phone number for non-authorized roles."""
    if not contact:
        return "—"
    if contact.startswith("[ANONYMIZED"):
        return contact
    if len(contact) <= 4:
        return "****"
    return contact[:4] + "-***-" + contact[-4:]


# ---------------------------------------------------------------------------
# RFC 6238 TOTP (Two-Factor Authentication — 6-digit, 30s period, SHA-1)
# ---------------------------------------------------------------------------
def generate_totp_secret() -> str:
    """Generates a 160-bit Base32 TOTP secret compatible with Google Authenticator & Authy."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _normalize_b32(secret: str) -> bytes:
    cleaned = secret.strip().replace(" ", "").upper()
    padding = "=" * (-len(cleaned) % 8)
    return base64.b32decode(cleaned + padding, casefold=True)


def generate_totp_code(secret: str, for_time: int = None, period: int = 30, digits: int = 6) -> str:
    if for_time is None:
        for_time = int(time.time())
    counter = int(for_time // period)
    key = _normalize_b32(secret)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code_int).zfill(digits)


def verify_totp_code(secret: str, code: str, window: int = 1) -> bool:
    """Verifies a 6-digit TOTP code allowing +/- 30s clock drift."""
    if not secret or not code:
        return False
    cleaned = re.sub(r"\s+", "", str(code))
    if not re.fullmatch(r"\d{6}", cleaned):
        return False
    now = int(time.time())
    for step in range(-window, window + 1):
        expected = generate_totp_code(secret, for_time=now + (step * 30))
        if hmac.compare_digest(expected, cleaned):
            return True
    return False


def build_totp_uri(username: str, secret: str, issuer: str = "TaclobanDRRMO") -> str:
    return f"otpauth://totp/{issuer}:{username}?secret={secret}&issuer={issuer}&algorithm=SHA1&digits=6&period=30"


# ---------------------------------------------------------------------------
# OWASP Password Complexity Policy & XSS Input Sanitization
# ---------------------------------------------------------------------------
def validate_password_strength(password: str) -> Tuple[bool, str]:
    if len(password) < 8:
        return False, "Password must be at least 8 characters long."
    if not re.search(r"[A-Z]", password):
        return False, "Password must include at least one uppercase letter (A-Z)."
    if not re.search(r"[a-z]", password):
        return False, "Password must include at least one lowercase letter (a-z)."
    if not re.search(r"\d", password):
        return False, "Password must include at least one numeric digit (0-9)."
    if not re.search(r"[^A-Za-z0-9]", password):
        return False, "Password must include at least one special character (e.g., @, #, $, !)."
    return True, "Strong password verified."


_SCRIPT_TAG_RE = re.compile(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def sanitize_text(value: str) -> str:
    """Strips HTML/script tags and null bytes to prevent stored XSS and injection artifacts."""
    if value is None:
        return ""
    cleaned = str(value).replace("\x00", "")
    cleaned = _SCRIPT_TAG_RE.sub("", cleaned)
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    return cleaned.strip()
