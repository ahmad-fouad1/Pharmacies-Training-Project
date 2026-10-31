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
- Submission review (the shared ReviewDialog, from the submissions page and from
  an Analytics row): `GET /submissions` for the queue, `GET /submissions/:id` for
  the detail, `POST /submissions/:id/review` for the grade and note,
  `POST /submissions/:id/redo` to send the whole assignment back. Attachment
  bytes come from `GET /submissions/:id/attachments/:attachmentId/preview`,
  which the client `fetch`es with the Bearer header and hands to the player as a
  blob URL — an `<img>`/`<audio>` `src` cannot authenticate, and the upload
  directory is not served statically anyway.
- Student submission work: `POST /me/assignments/:id/submissions` and
  `DELETE /me/assignments/:id/submissions/attachments/:attachmentId`.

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
- Assignments are one row per student and course (enforced by the database), so
  the modal caps a creation at 50 students and counts
  `409 ASSIGNMENT_ALREADY_EXISTS` separately instead of failing.
- On the course details dialog, **Hide** is `PATCH /assignments/:id` with
  `{ hidden: true|false }` — reversible, and the learner's dates, status, grade,
  submission and answers all stay. **Remove** is `DELETE /assignments/:id`,
  available at any status, and deletes the assignment together with their
  submission, answers and performance log for that course; the dialog's
  confirmation says so, and for a `COMPLETED` row it warns that the grade goes
  and the overall score drops. The row leaves the list on Remove and only
  changes appearance on Hide.
- `PUT /learning-paths/:id/courses` **replaces** the whole listing (max 50
  courses). The modal therefore reads the path first and resends its existing
  courses with the new one appended — never a bare single-course body.
- Submissions are uploaded as `multipart/form-data` (`images` up to 10 files per
  request, `voice` one, optional `voiceDurationSeconds` text part) and **all
  files of one
  submission share a 5 MB budget** — stored bytes included, because uploads are
  additive. `StudentAssignment` therefore tracks used/left against 5 MB and
  refuses a pick that would not fit before sending, rather than letting the API
  answer `413 ATTACHMENT_TOO_LARGE` after the upload. The server also ignores the
  browser's MIME type and reads each file's leading bytes, so anything that is
  not JPEG/PNG/WebP/HEIC/AVIF or WebM/Ogg/M4A — SVG included — comes back as
  `400 INVALID_ATTACHMENT_CONTENT`.

## Not covered by the UI yet

- `GET /me/submissions/attachments/:attachmentId/preview` exists so a student can
  re-open a file they submitted, but the student page still only lists each
  attachment's name and size with a Remove action — no playback or image view.

Note: `GET /courses` has no sort parameter, so the column headings on the
courses page reorder only the loaded page.

## Local development

The Vite dev server proxies `/api/*` to `http://localhost:4000`, so the
frontend uses `VITE_API_URL=/api/v1` without CORS changes in local development.

For production, set `VITE_API_URL` to the public API base URL and allow that
frontend origin in the backend `CORS_ORIGIN` configuration.
