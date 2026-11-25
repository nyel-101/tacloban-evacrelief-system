"""
Firebase Cloud Firestore Real-Time Cloud Sync Service (Hybrid Architecture).
Supports two secure credential methods (zero secrets committed to Git):
  1. Cloud Deployment: `FIREBASE_CREDENTIALS_JSON` environment variable (Render/Railway Secrets)
  2. Local Development: `backend/serviceAccountKey.json` file (gitignored)
"""
import json
import os
import sqlite3
from typing import Dict

from database import now_pht_iso

KEY_PATH = os.environ.get(
    "GOOGLE_APPLICATION_CREDENTIALS",
    os.path.join(os.path.dirname(os.path.dirname(__file__)), "serviceAccountKey.json"),
)

_STATE: Dict[str, object] = {
    "initialized": False,
    "enabled": False,
    "sdk_installed": False,
    "key_found": False,
    "credential_source": "none",
    "project_id": None,
    "last_sync_at": None,
    "last_error": None,
    "synced_docs_count": 0,
}

_DB_CLIENT = None


def init_firebase() -> dict:
    """Initializes Firebase Admin SDK + Cloud Firestore from env var or local JSON key."""
    global _DB_CLIENT
    _STATE["initialized"] = True
    env_json = os.environ.get("FIREBASE_CREDENTIALS_JSON", "").strip()
    file_exists = os.path.isfile(KEY_PATH)
    _STATE["key_found"] = bool(env_json or file_exists)

    try:
        import firebase_admin
        from firebase_admin import credentials, firestore
        _STATE["sdk_installed"] = True
    except ImportError:
        _STATE["sdk_installed"] = False
        _STATE["enabled"] = False
        _STATE["last_error"] = "firebase-admin package not installed (run: pip install -r requirements.txt)"
        return get_firebase_status()

    if not _STATE["key_found"]:
        _STATE["enabled"] = False
        _STATE["credential_source"] = "none"
        _STATE["last_error"] = (
            "Add FIREBASE_CREDENTIALS_JSON env var (online) or place serviceAccountKey.json inside backend/ (local)."
        )
        return get_firebase_status()

    try:
        if env_json:
            key_dict = json.loads(env_json)
            _STATE["project_id"] = key_dict.get("project_id", "firebase-project")
            _STATE["credential_source"] = "env:FIREBASE_CREDENTIALS_JSON"
            cred = credentials.Certificate(key_dict)
        else:
            with open(KEY_PATH, "r", encoding="utf-8") as f:
                key_dict = json.load(f)
            _STATE["project_id"] = key_dict.get("project_id", "firebase-project")
            _STATE["credential_source"] = "file:backend/serviceAccountKey.json"
            cred = credentials.Certificate(KEY_PATH)

        if not firebase_admin._apps:
            firebase_admin.initialize_app(cred)

        _DB_CLIENT = firestore.client()
        _STATE["enabled"] = True
        _STATE["last_error"] = None
    except Exception as exc:
        _DB_CLIENT = None
        _STATE["enabled"] = False
        _STATE["last_error"] = f"Firebase init failed: {exc}"

    return get_firebase_status()


def get_firebase_status() -> dict:
    return {
        "enabled": bool(_STATE["enabled"]),
        "sdk_installed": bool(_STATE["sdk_installed"]),
        "key_found": bool(_STATE["key_found"]),
        "credential_source": _STATE["credential_source"],
        "project_id": _STATE["project_id"],
        "key_expected_path": "backend/serviceAccountKey.json",
        "last_sync_at": _STATE["last_sync_at"],
        "last_error": _STATE["last_error"],
        "synced_docs_count": int(_STATE["synced_docs_count"]),
        "mode": "HYBRID_SQLITE_FIRESTORE" if _STATE["enabled"] else "LOCAL_SQLITE_ONLY",
    }


def sync_record_to_firestore(collection: str, doc_id: object, data: dict) -> bool:
    if not _STATE["enabled"] or _DB_CLIENT is None:
        return False
    try:
        payload = {**data, "_synced_at": now_pht_iso()}
        _DB_CLIENT.collection(collection).document(str(doc_id)).set(payload, merge=True)
        _STATE["last_sync_at"] = now_pht_iso()
        _STATE["last_error"] = None
        return True
    except Exception as exc:
        _STATE["last_error"] = f"Cloud sync deferred ({type(exc).__name__}): {exc}"
        return False


def delete_record_from_firestore(collection: str, doc_id: object) -> bool:
    if not _STATE["enabled"] or _DB_CLIENT is None:
        return False
    try:
        _DB_CLIENT.collection(collection).document(str(doc_id)).delete()
        _STATE["last_sync_at"] = now_pht_iso()
        return True
    except Exception as exc:
        _STATE["last_error"] = f"Cloud delete deferred ({type(exc).__name__}): {exc}"
        return False


def sync_table_row(conn: sqlite3.Connection, table: str, row_id: int) -> bool:
    if not _STATE["enabled"] or _DB_CLIENT is None:
        return False
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
    if not row:
        return False
    data = dict(row)
    data.pop("password_hash", None)
    data.pop("totp_secret", None)
    return sync_record_to_firestore(table, row_id, data)


def sync_full_database_to_firestore(conn: sqlite3.Connection) -> dict:
    if not _STATE["enabled"] or _DB_CLIENT is None:
        init_firebase()
    if not _STATE["enabled"] or _DB_CLIENT is None:
        return {
            "synced": False,
            "message": _STATE["last_error"] or "Firebase Cloud Firestore is not configured.",
            "status": get_firebase_status(),
        }

    collections_to_sync = [
        "evacuation_centers",
        "evacuees",
        "resources",
        "stock_in_logs",
        "community_needs",
        "distribution_logs",
        "security_audit_logs",
    ]
    total_docs = 0
    ts = now_pht_iso()

    try:
        for col_name in collections_to_sync:
            rows = conn.execute(f"SELECT * FROM {col_name}").fetchall()
            batch = _DB_CLIENT.batch()
            batch_count = 0
            for r in rows:
                data = dict(r)
                data["_synced_at"] = ts
                doc_ref = _DB_CLIENT.collection(col_name).document(str(data["id"]))
                batch.set(doc_ref, data, merge=True)
                batch_count += 1
                total_docs += 1
                if batch_count >= 400:
                    batch.commit()
                    batch = _DB_CLIENT.batch()
                    batch_count = 0
            if batch_count > 0:
                batch.commit()

        _STATE["last_sync_at"] = ts
        _STATE["synced_docs_count"] = total_docs
        _STATE["last_error"] = None
        return {
            "synced": True,
            "total_documents": total_docs,
            "collections": collections_to_sync,
            "message": f"Successfully mirrored {total_docs} documents across {len(collections_to_sync)} collections to Firebase Cloud Firestore ({_STATE['project_id']}).",
            "status": get_firebase_status(),
        }
    except Exception as exc:
        _STATE["last_error"] = f"Full sync failed: {exc}"
        return {
            "synced": False,
            "message": _STATE["last_error"],
            "status": get_firebase_status(),
        }
