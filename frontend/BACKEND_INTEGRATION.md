# Backend integration map

The frontend is wired to the backend v2 under `/api/v1`. The endpoint contract
lives in the backend repository at `docs/API.md`.

## Endpoints in use

- Auth: `POST /auth/login` (phone or email + password), `GET /auth/me`
  (response is `{ user }` and unwrapped by the client),
  `POST /auth/forgot-password`, `POST /auth/reset-password`
- Registration: `POST /users` (public) files a `PENDING_APPROVAL` **account
  request** — no `User` row exists until an admin approves it
- Account requests: `GET /account-requests?status=PENDING_APPROVAL&pageSize=`,
  `POST /account-requests/:id/approve` (creates the ACTIVE student with the
  password chosen at signup and deletes the request)
- Reference data: `GET /reference-data/branches`, `GET /reference-data/jobs`
- Students: `GET /students` (dashboard user count via `meta.total`),
  `GET /students/:id`, `PATCH /students/:id/activate`, `DELETE /students/:id`
  (the last three apply to real accounts and are used by the users page phase)
- Dashboard counts: `GET /courses`, `GET /learning-paths`,
  `GET /submissions?status=NOT_REVIEWED` (`meta.total` only)
- Courses list: `GET /courses?status=&search=&page=&pageSize=` — the status
  filter chips reuse `GET /courses?pageSize=1` per status for their counts, and
  each row's "enrolled users" comes from `assignmentCount`
- Course creation (the Create New Course modal): `POST /courses`, then
  `POST /courses/:courseId/questions`, `POST /assignments` (one request per
  selected student) and `GET /learning-paths/:id` + `PUT /learning-paths/:id/courses`
  per selected path. The user picker reads `GET /students?status=ACTIVE` and the
  path picker reads `GET /learning-paths`.

## Limits enforced by the API

- `GET /courses?search=` is capped at 120 characters, so the courses search
  input has `maxLength={120}`; longer values return `400 VALIDATION_ERROR`.
  `GET /students?search=` is capped at 100.
- `pageSize` must be 1–100.
- Signups cannot be rejected: the backend exposes no endpoint for it, so the
  dashboard offers Accept only and leaves the request in place.
- `POST /courses` enforces title 3–120 (unique — a clash returns
  `409 DUPLICATE_RESOURCE`, which the modal shows under the title field and
  keeps the rest of the form), description ≤ 2000, `videoUrl`/`thumbnailUrl`
  ≤ 500 and http(s), `videoDuration` 0–86400 seconds, `defaultDurationDays` 1–365.
- Assignments are one-per-student, so the modal caps a creation at 50 students
  and counts `409 ASSIGNMENT_ALREADY_OPEN` separately instead of failing.
- `PUT /learning-paths/:id/courses` **replaces** the whole listing (max 50
  courses). The modal therefore reads the path first and resends its existing
  courses with the new one appended — never a bare single-course body.

## Not yet used (pages pending)

- Course update / delete, learning-path management, submissions review,
  student `/me` flow.

Note: `GET /courses` has no sort parameter, so the column headings on the
courses page reorder only the loaded page.

## Local development

The Vite dev server proxies `/api/*` to `http://localhost:4000`, so the
frontend uses `VITE_API_URL=/api/v1` without CORS changes in local development.

For production, set `VITE_API_URL` to the public API base URL and allow that
frontend origin in the backend `CORS_ORIGIN` configuration.
