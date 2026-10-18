# Company Training Backend

Node.js 20+, TypeScript, Express 5, Prisma 6, and PostgreSQL 16.

A training platform API covering student onboarding, course content, learning
paths, assignments, and graded submissions.

## Modules

| Area | What it does |
|---|---|
| Users | Public student signup — files an account request (no account yet) |
| Auth | Login with phone or email, profile, password reset via email |
| Reference data | Public branch and job lists for the signup form |
| Courses | Admin CRUD, publish workflow, guarded deletion, bulk-assign by profile filters (`POST /courses/assignby`) |
| Questions | Checkpoint MCQ questions; answered questions freeze themselves |
| Learning paths | Ordered courses with per-course duration overrides, assign to selected students or by profile filters (gender/job/branch) |
| Assignments | Admin scheduling + status transitions; student start, progress, answers, dashboard |
| Submissions | Student image/voice uploads, admin review with grade, inline attachment preview |
| Students | Admin directory with search, filters, per-student stats, account activation, one-way promotion to admin, and guarded deletion |
| Account requests | Admin review of signups: list pending requests, approve to create the ACTIVE student account |

Full endpoint contract: [`docs/API.md`](docs/API.md).

## Setup

Requirements: Node.js 20+ and Docker Desktop (or a PostgreSQL 16 instance).

```bash
cp .env.example .env
```

Fill in `.env` (at minimum a real `JWT_SECRET` and `DATABASE_URL`; SMTP values
can stay as placeholders — email failures do not roll back requests), then:

```bash
npm install
docker compose up -d          # from the repository root — Postgres 16
npm run prisma:generate
npm run prisma:deploy
npm run prisma:seed
npm run dev
```

API base URL: `http://localhost:4000/api/v1`. The smoke check is
`GET /health`.

`prisma:deploy` applies all committed migrations. Do not run
`prisma migrate reset` against a database whose data must be kept.

## Environment variables

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` / `test` / `production` |
| `PORT` | HTTP port (default 4000) |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Signing secret, at least 32 characters |
| `JWT_EXPIRES_IN` | Access-token lifetime (default `1d`) |
| `CORS_ORIGIN` | Comma-separated allowed frontend origins |
| `MAX_ATTACHMENT_BYTES` | Per-file cap for submission uploads (default 10485760 = 10 MB) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | Outgoing email (password reset, admin notifications) |
| `FRONTEND_BASE_URL` | Base URL used in email links |

## Scripts

| Script | Action |
|---|---|
| `npm run dev` | Start with tsx watch (auto-reload) |
| `npm run build` / `npm start` | Compile to `dist/` and run the build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run prisma:generate` | Regenerate the Prisma client |
| `npm run prisma:deploy` | Apply committed migrations |
| `npm run prisma:seed` | Seed demo admin and student accounts |
| `npm run studio` | Open Prisma Studio |

## Student lifecycle

1. `POST /api/v1/users` — public signup; an account request is filed
   (`PENDING_APPROVAL`) and administrators are notified by email.
2. An administrator approves the request:
   `POST /api/v1/account-requests/:id/approve` creates the `ACTIVE` student
   account (with the password chosen at signup) and deletes the request in one
   transaction. Pending requests are listed via `GET /api/v1/account-requests`.
3. The student logs in, opens `GET /api/v1/me/dashboard`, starts assignments,
   answers checkpoint questions, and uploads image/voice submissions.
4. An admin reviews the submission (`POST /api/v1/submissions/:id/review`);
   reviewing locks the student's answers and files.

## Behavior notes

- Rate limits: 120 requests/min per IP globally, 10/min for `POST /auth/login`.
- Submissions accept at most 10 images and 1 voice recording per submission,
  each capped by `MAX_ATTACHMENT_BYTES`; SVG uploads are rejected.
- A course with an active learning-path link cannot also be assigned directly —
  the API returns the owning path's name so the admin can assign the path.
- The database schema is managed exclusively through the committed migrations
  in `prisma/migrations/`.

## Seed accounts

The seed script creates/updates an admin and a demo student. Both use the demo
password `Admin123!`. Change these credentials immediately in any environment
reachable by others.

## Project structure

```
src/
  app.ts                 Express app: middleware, rate limits, router mounts
  server.ts              HTTP entry point
  config/env.ts          Zod-validated environment
  lib/                   Shared helpers (ids, pagination, dates, mailer, jwt)
  middleware/            auth, requireRole, validate, error envelope
  modules/               users, auth, account-requests, reference-data,
                         courses, learning-paths, assignments, submissions,
                         students
prisma/
  schema.prisma          Data model
  migrations/            Committed SQL migrations (apply with prisma:deploy)
  seed.ts                Demo accounts and reference data
docs/API.md              Endpoint contract
```
