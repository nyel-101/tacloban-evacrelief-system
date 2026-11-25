import hashlib
import os
import sqlite3
import time
from datetime import datetime, timezone, timedelta

from security_utils import encrypt_pii

PHT = timezone(timedelta(hours=8))
DB_PATH = os.environ.get("EVAC_DB_PATH", os.path.join(os.path.dirname(__file__), "evac_relief.db"))


def now_pht_iso() -> str:
    return datetime.now(PHT).strftime("%Y-%m-%d %H:%M:%S PHT")


def get_connection(db_path: str = DB_PATH) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


# ---------------------------------------------------------------------------
# Token Revocation Blacklist (JWT Logout & Session Invalidation)
# ---------------------------------------------------------------------------
def revoke_token(jti: str, exp: int, db_path: str = DB_PATH):
    conn = get_connection(db_path)
    try:
        now = int(time.time())
        conn.execute("DELETE FROM revoked_tokens WHERE exp < ?", (now,))
        conn.execute(
            "INSERT OR IGNORE INTO revoked_tokens (jti, exp, revoked_at) VALUES (?, ?, ?)",
            (jti, exp, now_pht_iso()),
        )
        conn.commit()
    finally:
        conn.close()


def is_token_revoked(jti: str, db_path: str = DB_PATH) -> bool:
    conn = get_connection(db_path)
    try:
        row = conn.execute("SELECT 1 FROM revoked_tokens WHERE jti = ?", (jti,)).fetchone()
        return row is not None
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Cryptographic SHA-256 Hash Chain Helpers (Integrity & Non-Repudiation)
# ---------------------------------------------------------------------------
def compute_distribution_hash(
    prev_hash: str,
    center_id: int,
    resource_id: int,
    quantity: int,
    recipient_group: str,
    distributed_by: str,
    distributed_at: str,
) -> str:
    raw = f"{prev_hash}|{center_id}|{resource_id}|{quantity}|{recipient_group}|{distributed_by}|{distributed_at}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def verify_distribution_chain(conn: sqlite3.Connection) -> dict:
    rows = conn.execute(
        """
        SELECT id, center_id, resource_id, quantity, recipient_group,
               distributed_by, distributed_at, prev_hash, record_hash
        FROM distribution_logs
        ORDER BY id ASC
        """
    ).fetchall()

    prev = "GENESIS"
    for row in rows:
        if row["prev_hash"] != prev:
            return {
                "valid": False,
                "total_records": len(rows),
                "message": f"Chain break detected at Distribution Log #{row['id']}.",
            }
        expected = compute_distribution_hash(
            prev_hash=row["prev_hash"],
            center_id=row["center_id"],
            resource_id=row["resource_id"],
            quantity=row["quantity"],
            recipient_group=row["recipient_group"],
            distributed_by=row["distributed_by"],
            distributed_at=row["distributed_at"],
        )
        if expected != row["record_hash"]:
            return {
                "valid": False,
                "total_records": len(rows),
                "message": f"Tampered SHA-256 hash detected at Distribution Log #{row['id']}.",
            }
        prev = row["record_hash"]

    return {
        "valid": True,
        "total_records": len(rows),
        "message": f"All {len(rows)} immutable distribution logs verified (SHA-256 chain intact).",
    }


def compute_security_audit_hash(
    prev_hash: str,
    actor_username: str,
    actor_role: str,
    action: str,
    resource: str,
    severity: str,
    ip_address: str,
    details: str,
    created_at: str,
) -> str:
    raw = f"{prev_hash}|{actor_username}|{actor_role}|{action}|{resource}|{severity}|{ip_address}|{details}|{created_at}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def log_security_event(
    conn: sqlite3.Connection,
    actor_username: str,
    actor_role: str,
    action: str,
    resource: str,
    severity: str = "INFO",
    ip_address: str = "127.0.0.1",
    details: str = "",
) -> int:
    ts = now_pht_iso()
    last = conn.execute("SELECT record_hash FROM security_audit_logs ORDER BY id DESC LIMIT 1").fetchone()
    prev_hash = last["record_hash"] if last else "GENESIS"
    rec_hash = compute_security_audit_hash(
        prev_hash=prev_hash,
        actor_username=actor_username,
        actor_role=actor_role,
        action=action,
        resource=resource,
        severity=severity,
        ip_address=ip_address,
        details=details,
        created_at=ts,
    )
    cur = conn.execute(
        """
        INSERT INTO security_audit_logs
        (actor_username, actor_role, action, resource, severity, ip_address, details, created_at, prev_hash, record_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (actor_username, actor_role, action, resource, severity, ip_address, details, ts, prev_hash, rec_hash),
    )
    return cur.lastrowid


def verify_security_audit_chain(conn: sqlite3.Connection) -> dict:
    rows = conn.execute(
        """
        SELECT id, actor_username, actor_role, action, resource, severity,
               ip_address, details, created_at, prev_hash, record_hash
        FROM security_audit_logs
        ORDER BY id ASC
        """
    ).fetchall()

    prev = "GENESIS"
    for row in rows:
        if row["prev_hash"] != prev:
            return {
                "valid": False,
                "total_records": len(rows),
                "message": f"Audit chain break detected at Event #{row['id']}.",
            }
        expected = compute_security_audit_hash(
            prev_hash=row["prev_hash"],
            actor_username=row["actor_username"],
            actor_role=row["actor_role"],
            action=row["action"],
            resource=row["resource"],
            severity=row["severity"],
            ip_address=row["ip_address"],
            details=row["details"],
            created_at=row["created_at"],
        )
        if expected != row["record_hash"]:
            return {
                "valid": False,
                "total_records": len(rows),
                "message": f"Hash tampering detected at Security Audit Event #{row['id']}.",
            }
        prev = row["record_hash"]

    return {
        "valid": True,
        "total_records": len(rows),
        "message": f"All {len(rows)} immutable security audit events verified (SHA-256 chain intact).",
    }


def init_db(db_path: str = DB_PATH):
    from auth import hash_password

    conn = get_connection(db_path)
    cur = conn.cursor()

    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            full_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            office_barangay TEXT NOT NULL DEFAULT 'CDRRMO Tacloban City',
            role TEXT NOT NULL CHECK(role IN ('admin', 'center_coordinator', 'relief_coordinator', 'responder')),
            status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Pending', 'Inactive')),
            totp_secret TEXT DEFAULT NULL,
            totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK(totp_enabled IN (0, 1)),
            failed_login_attempts INTEGER NOT NULL DEFAULT 0,
            locked_until INTEGER DEFAULT NULL,
            password_changed_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS revoked_tokens (
            jti TEXT PRIMARY KEY,
            exp INTEGER NOT NULL,
            revoked_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS evacuation_centers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            barangay TEXT NOT NULL,
            address TEXT NOT NULL,
            capacity INTEGER NOT NULL CHECK(capacity > 0),
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            manager_name TEXT NOT NULL,
            contact_number TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'Standby', 'Closed')),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS evacuees (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            family_size INTEGER NOT NULL CHECK(family_size > 0),
            age_group TEXT NOT NULL,
            vulnerability TEXT NOT NULL DEFAULT 'None',
            contact_number TEXT NOT NULL,
            origin_barangay TEXT NOT NULL,
            center_id INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'Checked In' CHECK(status IN ('Checked In', 'Checked Out')),
            privacy_consent INTEGER NOT NULL CHECK(privacy_consent = 1),
            anonymized INTEGER NOT NULL DEFAULT 0 CHECK(anonymized IN (0, 1)),
            notes TEXT DEFAULT '',
            registered_by TEXT NOT NULL,
            checked_in_at TEXT NOT NULL,
            checked_out_at TEXT,
            FOREIGN KEY (center_id) REFERENCES evacuation_centers(id)
        );

        CREATE TABLE IF NOT EXISTS resources (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            category TEXT NOT NULL,
            unit TEXT NOT NULL,
            quantity INTEGER NOT NULL CHECK(quantity >= 0),
            reorder_level INTEGER NOT NULL DEFAULT 20 CHECK(reorder_level >= 0),
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stock_in_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            resource_id INTEGER NOT NULL,
            resource_name TEXT NOT NULL,
            added_quantity INTEGER NOT NULL CHECK(added_quantity > 0),
            previous_quantity INTEGER NOT NULL CHECK(previous_quantity >= 0),
            new_quantity INTEGER NOT NULL CHECK(new_quantity > 0),
            donor_source TEXT NOT NULL,
            reference_no TEXT DEFAULT '',
            recorded_by TEXT NOT NULL,
            recorded_at TEXT NOT NULL,
            FOREIGN KEY (resource_id) REFERENCES resources(id)
        );

        CREATE TABLE IF NOT EXISTS community_needs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            center_id INTEGER NOT NULL,
            resource_id INTEGER NOT NULL,
            quantity_needed INTEGER NOT NULL CHECK(quantity_needed > 0),
            quantity_fulfilled INTEGER NOT NULL DEFAULT 0 CHECK(quantity_fulfilled >= 0),
            priority TEXT NOT NULL CHECK(priority IN ('Low', 'Medium', 'High', 'Critical')),
            status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Partially Fulfilled', 'Fulfilled')),
            remarks TEXT DEFAULT '',
            reported_by TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (center_id) REFERENCES evacuation_centers(id),
            FOREIGN KEY (resource_id) REFERENCES resources(id)
        );

        CREATE TABLE IF NOT EXISTS distribution_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            center_id INTEGER NOT NULL,
            center_name TEXT NOT NULL,
            resource_id INTEGER NOT NULL,
            resource_name TEXT NOT NULL,
            unit TEXT NOT NULL,
            quantity INTEGER NOT NULL CHECK(quantity > 0),
            remaining_stock INTEGER NOT NULL CHECK(remaining_stock >= 0),
            recipient_group TEXT NOT NULL,
            need_id INTEGER,
            notes TEXT DEFAULT '',
            distributed_by TEXT NOT NULL,
            distributed_at TEXT NOT NULL,
            prev_hash TEXT NOT NULL,
            record_hash TEXT NOT NULL,
            FOREIGN KEY (center_id) REFERENCES evacuation_centers(id),
            FOREIGN KEY (resource_id) REFERENCES resources(id)
        );

        CREATE TABLE IF NOT EXISTS security_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_username TEXT NOT NULL,
            actor_role TEXT NOT NULL,
            action TEXT NOT NULL,
            resource TEXT NOT NULL,
            severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
            ip_address TEXT NOT NULL,
            details TEXT NOT NULL,
            created_at TEXT NOT NULL,
            prev_hash TEXT NOT NULL,
            record_hash TEXT NOT NULL
        );

        -- DATABASE-LEVEL IMMUTABILITY TRIGGERS (NON-REPUDIATION & AUDIT INTEGRITY)
        CREATE TRIGGER IF NOT EXISTS prevent_distribution_log_update
        BEFORE UPDATE ON distribution_logs
        BEGIN
            SELECT RAISE(ABORT, 'Distribution logs are immutable audit records and cannot be edited.');
        END;

        CREATE TRIGGER IF NOT EXISTS prevent_distribution_log_delete
        BEFORE DELETE ON distribution_logs
        BEGIN
            SELECT RAISE(ABORT, 'Distribution logs are immutable audit records and cannot be deleted.');
        END;

        CREATE TRIGGER IF NOT EXISTS prevent_stock_in_log_update
        BEFORE UPDATE ON stock_in_logs
        BEGIN
            SELECT RAISE(ABORT, 'Stock-in audit logs are immutable and cannot be edited.');
        END;

        CREATE TRIGGER IF NOT EXISTS prevent_stock_in_log_delete
        BEFORE DELETE ON stock_in_logs
        BEGIN
            SELECT RAISE(ABORT, 'Stock-in audit logs are immutable and cannot be deleted.');
        END;

        CREATE TRIGGER IF NOT EXISTS prevent_security_audit_update
        BEFORE UPDATE ON security_audit_logs
        BEGIN
            SELECT RAISE(ABORT, 'Security audit logs are immutable and cannot be modified.');
        END;

        CREATE TRIGGER IF NOT EXISTS prevent_security_audit_delete
        BEFORE DELETE ON security_audit_logs
        BEGIN
            SELECT RAISE(ABORT, 'Security audit logs are immutable and cannot be deleted.');
        END;
        """
    )

    user_count = cur.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if user_count == 0:
        ts = now_pht_iso()
        seed_users = [
            ("admin", "Antonia Faith Mergal", "CDRRMO Operations Center", hash_password("Admin@123"), "admin", "Active", None, 0, 0, None, ts, ts),
            ("center_coord", "Kent Andrei Bagacino", "Brgy. 88 San Jose Shelter Desk", hash_password("Coord@123"), "center_coordinator", "Active", None, 0, 0, None, ts, ts),
            ("relief_coord", "Matt Myyron Pacheco", "CSWDO Relief Supply Depot", hash_password("Relief@123"), "relief_coordinator", "Active", None, 0, 0, None, ts, ts),
            ("responder", "Daniel Prudenciado", "Tacloban Rapid Response Unit", hash_password("Respond@123"), "responder", "Active", None, 0, 0, None, ts, ts),
        ]
        cur.executemany(
            """
            INSERT INTO users
            (username, full_name, office_barangay, password_hash, role, status, totp_secret, totp_enabled, failed_login_attempts, locked_until, password_changed_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            seed_users,
        )

        seed_centers = [
            ("Tacloban City Astrodome", "Brgy. 62-B Sagkahan", "Real St., Sagkahan, Tacloban City, Leyte", 450, 11.2292, 125.0028, "Maria Clara Villanueva", "0917-512-3301", "Open", ts, ts),
            ("LNU Multipurpose Evacuation Hall", "Brgy. 46 Paterno", "Paterno St., Downtown, Tacloban City, Leyte", 220, 11.2428, 125.0020, "Jose Rizalino Santos", "0918-445-9012", "Open", ts, ts),
            ("Tacloban City Convention Center", "Brgy. 56 Pericohon", "Real St., Pericohon, Tacloban City, Leyte", 300, 11.2367, 125.0014, "Elena Mae Bautista", "0927-881-4420", "Open", ts, ts),
            ("San Jose Central School Shelter", "Brgy. 88 San Jose", "San Jose District, Tacloban City, Leyte", 160, 11.2015, 125.0252, "Ramoncito Dela Cruz", "0915-774-2190", "Open", ts, ts),
            ("Abucay Barangay Covered Court", "Brgy. 91 Abucay", "Abucay Road, Tacloban City, Leyte", 120, 11.2465, 124.9858, "Teresita Mendoza", "0998-310-6582", "Open", ts, ts),
        ]
        cur.executemany(
            """
            INSERT INTO evacuation_centers
            (name, barangay, address, capacity, latitude, longitude, manager_name, contact_number, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            seed_centers,
        )

        # RA 10173 Confidentiality: contact_number & notes are ENCRYPTED AT REST before storage!
        raw_evacuees = [
            ("Roberto Alcantara (Family)", 5, "Adult", "Senior Citizen", "0917-101-2231", "Brgy. 88 San Jose", 4, "Checked In", 1, 0, "2 senior members need maintenance meds", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Marites Ocampo (Family)", 4, "Adult", "Infant/Toddler", "0918-202-3342", "Brgy. 88 San Jose", 4, "Checked In", 1, 0, "Includes 8-month-old infant", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Eduardo Lim (Family)", 6, "Adult", "None", "0927-303-4453", "Brgy. 62-B Sagkahan", 1, "Checked In", 1, 0, "Coastal zone pre-emptive evacuation", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Lourdes Macapagal (Family)", 3, "Senior", "PWD", "0915-404-5564", "Brgy. 62-A Sagkahan", 1, "Checked In", 1, 0, "Wheelchair accessible bay assigned", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Jayson Caballes (Family)", 4, "Adult", "Pregnant", "0998-505-6675", "Brgy. 46 Paterno", 2, "Checked In", 1, 0, "7 months pregnant, monitored by BHW", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Arlene Dizon (Family)", 5, "Adult", "None", "0917-606-7786", "Brgy. 56 Pericohon", 3, "Checked In", 1, 0, "Low-lying residential block", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Gemma Soriano (Family)", 4, "Adult", "Infant/Toddler", "0918-707-8897", "Brgy. 91 Abucay", 5, "Checked In", 1, 0, "Needs clean drinking water", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
            ("Danilo Pineda (Family)", 125, "Mixed", "Senior Citizen", "0917-808-9908", "Brgy. 89 San Jose Coastal", 4, "Checked In", 1, 0, "Batch cluster registration — Coastal Purok 4", "Kent Andrei Bagacino (Center Coordinator)", ts, None),
        ]
        encrypted_evacuees = [
            (r[0], r[1], r[2], r[3], encrypt_pii(r[4]), r[5], r[6], r[7], r[8], r[9], encrypt_pii(r[10]), r[11], r[12], r[13])
            for r in raw_evacuees
        ]
        cur.executemany(
            """
            INSERT INTO evacuees
            (full_name, family_size, age_group, vulnerability, contact_number, origin_barangay, center_id,
             status, privacy_consent, anonymized, notes, registered_by, checked_in_at, checked_out_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            encrypted_evacuees,
        )

        seed_resources = [
            ("DSWD Family Food Packs", "Food & Nutrition", "packs", 320, 80, ts),
            ("Bottled Drinking Water (6L)", "Water & Sanitation", "gallons", 240, 60, ts),
            ("Hygiene & Sanitation Kits", "Water & Sanitation", "kits", 95, 40, ts),
            ("Sleeping Mats & Blankets", "Shelter & Bedding", "sets", 65, 30, ts),
            ("First Aid & Essential Meds", "Medical Supplies", "kits", 18, 25, ts),
            ("Infant Formula & Diaper Pack", "Child Care", "packs", 42, 20, ts),
        ]
        cur.executemany(
            "INSERT INTO resources (name, category, unit, quantity, reorder_level, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            seed_resources,
        )

        resources_rows = cur.execute("SELECT id, name, quantity FROM resources").fetchall()
        for r in resources_rows:
            cur.execute(
                """
                INSERT INTO stock_in_logs
                (resource_id, resource_name, added_quantity, previous_quantity, new_quantity, donor_source, reference_no, recorded_by, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (r["id"], r["name"], r["quantity"], 0, r["quantity"], "CDRRMO Tacloban Pre-Positioned Depot", f"INIT-{r['id']:03d}", "Matt Myyron Pacheco (Relief Coordinator)", ts),
            )

        seed_needs = [
            (4, 1, 60, 20, "Critical", "Partially Fulfilled", "San Jose coastal evacuees near capacity — urgent dinner packs needed", "Kent Andrei Bagacino (Center Coordinator)", ts, ts),
            (4, 5, 15, 0, "Critical", "Pending", "Senior citizens & coastal evacuees need medical kits", "Kent Andrei Bagacino (Center Coordinator)", ts, ts),
            (1, 2, 50, 0, "High", "Pending", "Drinking water refill requested for Astrodome Bay B", "Kent Andrei Bagacino (Center Coordinator)", ts, ts),
            (2, 4, 25, 25, "Medium", "Fulfilled", "Bedding sets for LNU Hall families", "Kent Andrei Bagacino (Center Coordinator)", ts, ts),
        ]
        cur.executemany(
            """
            INSERT INTO community_needs
            (center_id, resource_id, quantity_needed, quantity_fulfilled, priority, status, remarks, reported_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            seed_needs,
        )

        dist_entries = [
            (4, "San Jose Central School Shelter", 1, "DSWD Family Food Packs", "packs", 20, 320, "Coastal Purok 4 Families", 1, "Initial food batch dispatch", "Matt Myyron Pacheco (Relief Coordinator)", ts),
            (2, "LNU Multipurpose Evacuation Hall", 4, "Sleeping Mats & Blankets", "sets", 25, 65, "Registered Families in Hall A", 4, "Complete fulfillment of bedding request", "Matt Myyron Pacheco (Relief Coordinator)", ts),
        ]
        prev_hash = "GENESIS"
        for entry in dist_entries:
            cid, cname, rid, rname, unit, qty, rem, rec_grp, nid, notes, dist_by, dist_at = entry
            rec_hash = compute_distribution_hash(prev_hash, cid, rid, qty, rec_grp, dist_by, dist_at)
            cur.execute(
                """
                INSERT INTO distribution_logs
                (center_id, center_name, resource_id, resource_name, unit, quantity, remaining_stock, recipient_group, need_id, notes, distributed_by, distributed_at, prev_hash, record_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (cid, cname, rid, rname, unit, qty, rem, rec_grp, nid, notes, dist_by, dist_at, prev_hash, rec_hash),
            )
            prev_hash = rec_hash

        # Genesis Security Audit Events
        log_security_event(
            conn=conn,
            actor_username="system",
            actor_role="system",
            action="SYSTEM_INITIALIZED",
            resource="database",
            severity="INFO",
            ip_address="127.0.0.1",
            details="Initialized WAL database, SQLite immutability triggers, RA 10173 PII field encryption, and SHA-256 audit chains.",
        )
        log_security_event(
            conn=conn,
            actor_username="admin",
            actor_role="admin",
            action="SECURITY_POLICY_ACTIVE",
            resource="ias_controls",
            severity="INFO",
            ip_address="127.0.0.1",
            details="Active controls: PBKDF2-SHA256, HS256 JWT + Revocation Blacklist, RFC 6238 TOTP 2FA, Brute-Force Lockout, OWASP Headers & Rate Limiting.",
        )

    conn.commit()
    conn.close()
