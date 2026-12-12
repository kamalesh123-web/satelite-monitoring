# kamx — 3D Mission Parameters & Telemetry Dashboard

Full-stack TypeScript + React + Three.js + Express + PostgreSQL application.

## Option 1: Run with Docker (Recommended)

Starts both PostgreSQL 16 and the `kamx` backend/frontend on port `3000`:

```bash
docker compose up --build
```

- Dashboard & API: `http://localhost:3000`
- Health check: `http://localhost:3000/api/v1/health`
- PostgreSQL (accessible from your IDE DB client): `localhost:5432` (user: `postgres`, password: `postgres`, database: `kamx`)

## Option 2: Open in IDE Dev Container (VS Code / Cursor)

1. Open this folder in **VS Code** or **Cursor**.
2. Run **Dev Containers: Reopen in Container** from the Command Palette.
3. Once attached, run:
   ```bash
   npm run dev
   ```
   Port `3000` (app) and `5432` (PostgreSQL) are forwarded automatically.

## Option 3: Run Directly on Laptop Node.js + Local PostgreSQL

1. Create a PostgreSQL database:
   ```bash
   psql -U postgres -c "CREATE DATABASE kamx;"
   ```
2. Copy `.env.example` to `.env` and set your local `DATABASE_URL`:
   ```env
   DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/kamx"
   ```
3. Install dependencies and start:
   ```bash
   npm install
   npm run dev
   ```
