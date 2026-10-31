# Pharmacy Learning Portal

Training platform for pharmacy staff. Administrators author video courses and
ordered learning paths, assign them to students by profile or individually, and
grade submissions; students watch lessons, answer timed checkpoint questions,
and upload image or voice answers.

One repository, two applications:

| Directory | What it is | Runs on |
|---|---|---|
| [`backend/`](backend) | Express 5 + Prisma 6 + PostgreSQL 16 REST API | `http://localhost:4000/api/v1` |
| [`frontend/`](frontend) | React 19 + TypeScript + Vite single-page app (admin console + student portal) | `http://localhost:5173` |

## Quick start

Requirements: Node.js 20+, Docker Desktop (or any PostgreSQL 16).

```bash
docker compose up -d                     # Postgres 16 — company_training

cd backend
cp .env.example .env                     # set a real JWT_SECRET
npm install
npm run prisma:generate
npm run prisma:deploy
npm run dev                              # http://localhost:4000

cd ../frontend
npm install
npm run dev                              # http://localhost:5173
```

`GET /health` is the smoke check — it sits outside the versioned prefix, so the
URL is `http://localhost:4000/health`. The Vite dev server proxies `/api/*` to
port 4000, so no absolute API URL is needed locally.

Optionally seed demo accounts with `npm run prisma:seed` (see
[backend/README.md](backend/README.md#seed-accounts) — the seeded credentials are
public in this repository and must be changed anywhere others can reach).

## Documentation

- [backend/docs/API.md](backend/docs/API.md) — endpoint contract: inputs, auth,
  behaviour and error codes for the whole `/api/v1` surface.
- [backend/docs/company-training-api.openapi.yaml](backend/docs/company-training-api.openapi.yaml)
  — the same contract as OpenAPI 3.1.
- [backend/README.md](backend/README.md) — modules, environment variables,
  student lifecycle, behaviour notes.
- [frontend/BACKEND_INTEGRATION.md](frontend/BACKEND_INTEGRATION.md) — how the
  SPA consumes the API.

## Backend

Node.js 20+, TypeScript, Express 5, Prisma 6, PostgreSQL 16, Zod. Stateless
access tokens; every request re-reads the account's role and status, so
suspended or demoted users lose access immediately. Management routes are
admin-only; student routes are scoped to the authenticated user.

Schema changes go through committed migrations in `backend/prisma/migrations/` —
edit `schema.prisma`, then `npm run prisma:migrate` in development.

```bash
cd backend
npm run typecheck        # tsc --noEmit
npm test                 # node:test suite (USE_TEST_DB=1 adds the upload integration tests)
npm run build            # compile to dist/
npm run studio           # browse the database
```

## Frontend

React 19 with `react-router-dom` 7, `lucide-react` icons, and `xlsx` for exports.
The design system is the approved **Warm & Elegant** pharmacy identity (orange
`#E97832`, sage, reddish brown, charcoal; Manrope + DM Sans).

Layout — one file per screen in `src/pages`, with feature folders for the
dialogs that own their own API calls:

- `src/services/api` — HTTP client for the `/api/v1` contract (tokens, error
  envelope, pagination)
- `src/contexts` — authentication: sign-in, session restore, logout
- `src/components` — app shell (sidebar, topbar, profile menu), icon sprite, toasts
- `src/features` — courses (create + review), assignments (course and path
  assignment dialogs)
- `src/pages` — admin dashboard, courses, learning paths, submissions, users,
  and the student portal under `/me`
- `src/lib` — cross-component data-change notifications

```bash
cd frontend
npm run typecheck        # tsc --noEmit
npm test                 # node tests/smoke.mjs — source-level wiring checks
npm run build            # typecheck + production bundle
```

## Repository rules

- `node_modules/`, `dist/`, `coverage/`, `*.log`, the `uploads/` attachment
  directory and all `.env` files are ignored; `.env.example` files are the
  committed reference.
- Submission attachments are files on disk under `UPLOAD_DIR` (`backend/uploads`
  by default) with only their relative paths in PostgreSQL — that directory is
  the part of the system that needs a persistent volume and a backup, and it is
  deliberately never served as static content.
- Scratch scripts named `tmp-*.ts` are ignored on purpose. Never commit one that
  mints a token or prints account data.
- The API is versioned under `/api/v1`; keep `docs/API.md` and the OpenAPI file
  in step with any route change.
