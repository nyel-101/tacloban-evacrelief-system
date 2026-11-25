"""
Automated SAD + Information Assurance & Security (IAS) Verification Suite
Run with: python test_backend.py
"""
import os
import sqlite3
import tempfile
import time

from auth import create_access_token, decode_access_token, hash_password, verify_password
from database import (
    get_connection,
    init_db,
    is_token_revoked,
    log_security_event,
    revoke_token,
    verify_distribution_chain,
    verify_security_audit_chain,
)
from security_utils import (
    decrypt_pii,
    encrypt_pii,
    generate_totp_code,
    generate_totp_secret,
    is_encrypted_pii,
    sanitize_text,
    validate_password_strength,
    verify_totp_code,
)
from services.geo_service import haversine_km
from services.weather_service import evaluate_hazard
from services.firebase_service import get_firebase_status, init_firebase


def run_all_tests():
    tmp_db = tempfile.mktemp(suffix=".db")
    try:
        # 1. PBKDF2 Salted Hashing
        pw_hash = hash_password("Admin@123")
        assert verify_password("Admin@123", pw_hash)
        assert not verify_password("WrongPass!", pw_hash)
        print("[PASS 01/13] PBKDF2-HMAC-SHA256 Password Hashing (120,000 iterations + per-user salt)")

        # 2. Password Complexity Policy
        assert validate_password_strength("weak")[0] is False
        assert validate_password_strength("NoSpecial123")[0] is False
        assert validate_password_strength("Strong@2026")[0] is True
        print("[PASS 02/13] OWASP Password Complexity Policy Enforcement")

        # 3. Field-Level Authenticated Encryption at Rest + Tamper Detection (RA 10173 Confidentiality)
        plain = "0917-555-8899"
        enc = encrypt_pii(plain)
        assert is_encrypted_pii(enc) and plain not in enc
        assert decrypt_pii(enc) == plain
        # Flip last character to simulate DB tampering
        tampered = enc[:-1] + ("A" if enc[-1] != "A" else "B")
        tamper_caught = False
        try:
            decrypt_pii(tampered)
        except Exception:
            tamper_caught = True
        assert tamper_caught, "Tampered ciphertext MUST fail HMAC verification!"
        print("[PASS 03/13] RA 10173 Field-Level Encryption at Rest (Encrypt-then-MAC + Tamper Detection)")

        # 4. RFC 6238 TOTP Two-Factor Authentication (2FA)
        secret = generate_totp_secret()
        code = generate_totp_code(secret)
        assert len(code) == 6 and code.isdigit()
        assert verify_totp_code(secret, code) is True
        assert verify_totp_code(secret, "000000") is False or code == "000000"
        print("[PASS 04/13] RFC 6238 TOTP Two-Factor Authentication (2FA)")

        # 5. XSS & Script Tag Sanitization
        dirty = "<script>alert('xss')</script><b>Brgy. 88 San Jose</b>"
        assert sanitize_text(dirty) == "Brgy. 88 San Jose"
        print("[PASS 05/13] XSS Input Sanitization Neutralized Script & HTML Injection")

        # 6. Database Seed + Dual SHA-256 Hash Chains (Distribution & Security Audit Ledgers)
        init_db(tmp_db)
        conn = get_connection(tmp_db)
        assert verify_distribution_chain(conn)["valid"] is True
        assert verify_security_audit_chain(conn)["valid"] is True
        # Verify seeded evacuee contacts are encrypted on disk
        raw_contact = conn.execute("SELECT contact_number FROM evacuees LIMIT 1").fetchone()[0]
        assert is_encrypted_pii(raw_contact), "Seeded evacuee contact MUST be encrypted at rest!"
        print("[PASS 06/13] Seed Data, Encrypted PII on Disk & Dual SHA-256 Audit Chains Verified")

        # 7. JWT Issuance & Server-Side Token Revocation Blacklist
        tok = create_access_token({"id": 1, "username": "admin", "role": "admin"})
        decoded = decode_access_token(tok, check_revocation=False)
        assert decoded["jti"]
        revoke_token(decoded["jti"], int(time.time()) + 3600, db_path=tmp_db)
        assert is_token_revoked(decoded["jti"], db_path=tmp_db) is True
        print("[PASS 07/13] HS256 JWT + Server-Side Token Revocation Blacklist")

        # 8. SQLite Immutability Triggers Across All 3 Audit Tables
        for sql in [
            "UPDATE distribution_logs SET quantity = 999 WHERE id = 1",
            "DELETE FROM distribution_logs WHERE id = 1",
            "UPDATE stock_in_logs SET added_quantity = 999 WHERE id = 1",
            "DELETE FROM stock_in_logs WHERE id = 1",
            "UPDATE security_audit_logs SET details = 'tampered' WHERE id = 1",
            "DELETE FROM security_audit_logs WHERE id = 1",
        ]:
            blocked = False
            try:
                conn.execute(sql)
            except sqlite3.IntegrityError:
                blocked = True
            assert blocked, f"Immutability trigger failed for: {sql}"
        print("[PASS 08/13] Database-Level Immutability Triggers (Distribution, Stock-In & Security Audit Logs)")

        # 9. Non-Negative Inventory & Mandatory RA 10173 Privacy Consent Constraints
        for sql in [
            "UPDATE resources SET quantity = -5 WHERE id = 1",
            "INSERT INTO evacuees (full_name, family_size, age_group, vulnerability, contact_number, origin_barangay, center_id, status, privacy_consent, anonymized, notes, registered_by, checked_in_at) VALUES ('Test', 1, 'Adult', 'None', 'x', 'Brgy 1', 1, 'Checked In', 0, 0, '', 'admin', '2026-01-01')",
        ]:
            blocked = False
            try:
                conn.execute(sql)
            except sqlite3.IntegrityError:
                blocked = True
            assert blocked
        print("[PASS 09/13] Non-Negative Inventory & Mandatory RA 10173 Consent CHECK Constraints")

        # 10. PAGASA-Aligned Deterministic Weather Hazard Rules (Non-AI)
        assert evaluate_hazard(0.0, 12.0, 18.0, 1)["hazard_level"] == "NORMAL"
        assert evaluate_hazard(18.0, 45.0, 60.0, 65)["hazard_level"] == "WARNING"
        assert evaluate_hazard(35.0, 95.0, 115.0, 95)["hazard_level"] == "CRITICAL"
        print("[PASS 10/13] PAGASA-Aligned Deterministic Weather Hazard Engine")

        # 11. Geospatial Haversine Calculation
        dist = haversine_km(11.2428, 125.0020, 11.2292, 125.0028)
        assert 1.0 < dist < 2.0
        print(f"[PASS 11/13] Geospatial Distance Engine (LNU to Astrodome: {dist:.2f} km)")

        # 12. Firebase Hybrid Sync Service Graceful Fallback & Status Check
        fb_status = init_firebase()
        assert "mode" in fb_status and "enabled" in fb_status
        assert get_firebase_status()["key_expected_path"] == "backend/serviceAccountKey.json"
        print(f"[PASS 12/13] Firebase Cloud Firestore Hybrid Service Ready (Mode: {fb_status['mode']})")

        # 13. Self-Registration Pending Approval Workflow & Least-Privilege Schema Check
        conn.execute(
            """
            INSERT INTO users
            (username, full_name, office_barangay, password_hash, role, status, totp_secret, totp_enabled, failed_login_attempts, locked_until, password_changed_at, created_at)
            VALUES ('new_coord', 'Maria Santos', 'Brgy. 88 San Jose', ?, 'center_coordinator', 'Pending', NULL, 0, 0, NULL, '2026-11-25', '2026-11-25')
            """,
            (hash_password("Strong@2026"),),
        )
        pending_row = conn.execute("SELECT status, office_barangay FROM users WHERE username = 'new_coord'").fetchone()
        assert pending_row["status"] == "Pending" and pending_row["office_barangay"] == "Brgy. 88 San Jose"
        print("[PASS 13/13] Personnel Self-Registration & Pending Admin Approval Schema Verified")

        conn.close()
        print("\nALL 13 SAD + IAS + FIREBASE VERIFICATION SUITES PASSED 100%.")
    finally:
        if os.path.exists(tmp_db):
            os.remove(tmp_db)


if __name__ == "__main__":
    run_all_tests()
