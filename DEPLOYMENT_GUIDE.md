# Online Cloud Deployment Guide (Free HTTPS Live Link + Firebase Sync)

## Recommended Option: Single-URL Deployment on Render.com (Free Tier, Zero CORS Issues)
This project includes a production **multi-stage `Dockerfile`** and **`render.yaml`** that builds the React frontend and serves both React + Python FastAPI + Real-Time WebSockets (`wss://`) from **one single HTTPS URL** (e.g., `https://tacloban-evac-relief-system.onrender.com`).

### Step 1: Push Project to GitHub
1. Create a new repository on GitHub (e.g., `tacloban-evac-relief-system`).
2. Make sure `backend/serviceAccountKey.json` is **NOT** pushed (already protected by `.gitignore`).
3. Inside the extracted `Tacloban_EvacRelief_System_v4_DeployReady` folder, run:
   ```bash
   git init
   git add .
   git commit -m "Initial deploy: Tacloban Evac & Relief System (SAD + IAS + Firebase)"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/tacloban-evac-relief-system.git
   git push -u origin main
   ```

### Step 2: Deploy Free on Render.com
1. Sign in at **[https://render.com](https://render.com)** using your GitHub account.
2. Click **New + → Web Service** (or **New + → Blueprint** to auto-read `render.yaml`).
3. Select your GitHub repository `tacloban-evac-relief-system`.
4. Confirm settings:
   - **Runtime:** `Docker`
   - **Region:** `Singapore (Southeast Asia)`
   - **Instance Type:** `Free`
5. Under **Environment Variables**, add these 3 secrets:
   - `EVAC_SECRET_KEY` = any long random string (e.g., `Tacloban-CDRRMO-JWT-Secret-2026-LNU`)
   - `EVAC_MASTER_ENCRYPTION_KEY` = any long random string (e.g., `Tacloban-RA10173-Master-Key-2026-LNU`)
   - `FIREBASE_CREDENTIALS_JSON` = open your downloaded Firebase `serviceAccountKey.json` in Notepad, copy **all** text (`{ ... }`), and paste it as the value!
6. Click **Create Web Service** and wait ~3–5 minutes for Docker to build React + Python.
7. Once status shows **Live**, open your live HTTPS URL (e.g., `https://tacloban-evac-relief-system.onrender.com`)!

### Defense-Day Pro Tip (Render Free Tier)
Render's Free Tier puts an idle app to sleep after 15 minutes of zero traffic (taking ~30–50 seconds to wake up on the first load). **Open your live URL 5 minutes before entering the defense room** so it is already awake and fast! Keep your local `start_windows.bat` ready on the laptop too as an instant backup in case campus internet drops.
