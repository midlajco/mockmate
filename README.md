# MockMate — Bridgeon Skillversity

AI-powered preliminary student assessment web application for Bridgeon Skillversity.

> **Important:** MockMate's Pass/Fail result is preliminary. The actual Bridgeon mentor retains full authority over the official sprint review decision.

## Repository Structure

- `backend/` — Node.js + Express + TypeScript + Mongoose backend API
- `frontend/` — React + Vite + TypeScript frontend SPA
- `data/sprints/` — Structured JSON sprint & topic definitions

## Local Setup (Phase 1)

### 1. Backend
```bash
cd backend
cp .env.example .env
# Fill MONGODB_URI and SESSION_SECRET (min 32 chars), plus external service keys as configured
npm install
npm run import:sprints
npm run seed:students
npm run dev
```

### 2. Frontend
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

## Demo Student Accounts (after running `npm run seed:students`)

- `BRG-2026-001` (Aarav Menon)
- `BRG-2026-002` (Diya Nair)
- `BRG-2026-003` (Rohan Varma)

Default password for local demo seeding is configurable via `DEMO_STUDENT_PASSWORD` in `backend/.env` (defaults to `Bridgeon@2026` in seed script).
