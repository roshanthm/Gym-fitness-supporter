# FitFusion AI (Axion 2.5)

AI-powered fitness assistant featuring a 7-screen glassmorphism React UI (`axion-app`) and a FastAPI + MediaPipe + RTMPose ONNX backend (`FitFusion-AI/backend`).

## Project Structure

- `axion-app/` — React + Vite + Tailwind CSS frontend (responsive on desktop iPhone showcase frame & full-screen mobile viewports).
- `FitFusion-AI/backend/` — FastAPI server running MediaPipe ML form-correction detectors (`squat`, `bicep_curl`, `lunge`, `plank`) + RTMPose ONNX angle counters (13+ exercises + custom JSON exercises) + video analysis.

## Run Locally

### 1. Backend (`http://127.0.0.1:8000`)
```powershell
cd FitFusion-AI/backend
..\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend (`http://127.0.0.1:5173`)
```powershell
cd axion-app
npm install
npm run dev
```

## Deploy to Vercel & Use on Mobile

1. Import this GitHub repository into **Vercel** (root `vercel.json` automatically builds `axion-app` and outputs `axion-app/dist`).
2. Open the deployed Vercel URL on your phone or desktop.
3. To connect live **07 Pose AI** on Vercel/Mobile to your FastAPI backend:
   - Host `FitFusion-AI/backend` (Docker / Render / Railway / VPS) **or** expose your local backend via HTTPS tunnel (e.g. `cloudflared tunnel --url http://127.0.0.1:8000`).
   - Either set `VITE_API_BASE_URL` in Vercel Environment Variables, pass `?api=https://your-backend-url` in the browser URL, or click **URL** inside the `07 Pose AI` banner and paste your HTTPS backend URL.
