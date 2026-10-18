# Pharmacy Learning Portal — Frontend

React + TypeScript + Vite frontend for the Company Training backend (v2).

## Run

```bash
npm install
npm run dev
```

The Vite dev server proxies `/api/*` to `http://localhost:4000`, so the backend
must be running locally. Demo mode was removed — all data comes from the real
API.

## Status

- Design system: the approved **Warm & Elegant** pharmacy identity
  (orange `#E97832`, sage, reddish brown, charcoal; Manrope + DM Sans), ported
  from the static designs.
- Live: auth flow (sign-in with phone or email, create-account request with
  live branch/job directories, forgot/reset password), admin dashboard with
  summary counts, quick navigation, and pending signup requests loaded from
  `GET /account-requests` (view / accept — approving creates the student
  account), the courses list (status filters with live counts, debounced
  search, pagination), and **Create New Course** as an in-page modal: title,
  description, video URL and length, default duration and status, plus optional
  sections that expand inside the dialog — assign to students, add knowledge
  check questions, and add the course to existing learning paths.
- Signups can be approved but not rejected: the backend exposes no reject
  endpoint, so the requests panel has no Remove action.
- Course creation is deliberately several sequential requests (course →
  questions → one assignment per student → path updates). The result toast
  reports what landed ("assigned to 12 students · 3 already had it open") and
  names anything that failed instead of rolling the course back.
- Live admin screens: learning-path management (create/rename/delete, reorder
  and per-course duration overrides, add courses from the catalogue), the
  submission review queue (grade + written review, with image/voice previews),
  and the user directory (search, pagination, activate/remove, and account
  requests).
- Live student portal at `/me`: an assigned-course dashboard with progress, plus
  a per-assignment lesson view (video, knowledge checks, image/voice
  submission).
- Per-course row actions on the courses list (review / edit / more) still show
  a "next build phase" toast until those flows land.

## Architecture

- `src/services/api` — HTTP client for the `/api/v1` contract (token handling, error
  envelope, pagination)
- `src/contexts` — authentication (login, session restore, logout)
- `src/components/layout` — app shell (sidebar, topbar, profile menu)
- `src/components/ui` — shared icon sprite and toast helpers
- `src/features/courses` — course-specific UI, including course creation
  toast hook, create-course modal
- `src/pages` — one file per screen
- `src/lib` — cross-component data-change notifications
- `src/assets` — pharmacy logo

## Validation

```bash
npm run typecheck
npm test
npm run build
```
