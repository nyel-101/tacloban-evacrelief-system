# Tacloban City DRRMO — Evacuation & Relief Operations Portal (Final Release)

## System Flow (Step-by-Step Operational Workflow)
1. **Authentication & Role Access (`Sign In` / `Create Account`):**
   - Authorized personnel can sign in or self-register.
   - Read-only **Field Responder** registrations activate immediately (least privilege).
   - Privileged **Evacuation-Center Coordinator** and **Relief Coordinator** registrations enter `Pending` status until verified and approved by the **System Administrator** under **User Accounts**.
   - Self-registration as `admin` is strictly disallowed (privilege escalation prevention).
2. **Step 1 — Hazard & Shelter Map:** Live Tacloban rainfall, wind speed, and hazard thresholds (Open-Meteo API) + interactive evacuation map with road routing and nearest-safe-shelter recommendations (OpenStreetMap + OSRM API).
3. **Step 2 — 1. Evacuation Centers:** Register and manage Tacloban shelters by clicking directly on the map (Nominatim reverse geocoding auto-fills Barangay, Address & GPS). Occupancy bars recalculate automatically.
4. **Step 3 — 2. Evacuee Registry:** Check in, transfer, and check out affected families with vulnerability tags and mandatory RA 10173 privacy consent. Phone numbers and medical notes are encrypted at rest in SQLite/Firestore (`ENC:v1:...`), and non-center roles see masked phone numbers.
5. **Step 4 — 3. Relief Inventory:** Automatic positive-only stock addition (`+ Add Stock` — subtraction/negative numbers strictly blocked, zero manual math) with low-stock alerts and append-only stock-in history.
6. **Step 5 — 4. Supply Requests -> 5. Distribution Logs:** Shelters log supply requests; Relief Coordinators dispatch relief in one click, atomically deducting depot stock, updating request status (`Pending` -> `Partially Fulfilled` -> `Fulfilled`), syncing all connected screens live via WebSockets, and locking an immutable SHA-256 hash-chained log.
7. **Administration — User Accounts & Security & Audit:** Approve pending registrations, manage RBAC, test 2FA (TOTP), unlock brute-force lockouts, inspect RA 10173 encryption-at-rest proof, download verified DB backups, and mirror data live to Firebase Cloud Firestore.

## Pre-Seeded Personnel Accounts (Keep for Defense Testing)
| Role | Username | Password |
|---|---|---|
| System Administrator | `admin` | `Admin@123` |
| Evacuation-Center Coordinator | `center_coord` | `Coord@123` |
| Relief Coordinator | `relief_coord` | `Relief@123` |
| Field Responder | `responder` | `Respond@123` |

## Quick Local Run
1. Delete any old `backend/evac_relief.db` if updating from an older build.
2. Backend:
   ```bash
   cd backend
   pip install -r requirements.txt
   python test_backend.py
   python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
   ```
3. Frontend (Terminal 2):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
4. Open `http://localhost:5173`.
