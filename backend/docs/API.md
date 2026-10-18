# API Contract

Base URL: `/api/v1` — all request and response bodies are JSON.
`GET /health` is mounted outside the versioned prefix.

## Authentication and authorization

- Obtain a token from `POST /auth/login`, then send
  `Authorization: Bearer <accessToken>` on protected routes.
- Roles: `ADMIN` and `STUDENT`. Admin routes require an admin token; student
  routes under `/me` act only on the caller's own data.
- `401 UNAUTHORIZED` — missing, malformed, or expired token; inactive user.
- `403 FORBIDDEN` — authenticated but wrong role.

## Errors

Every failure uses one envelope:

```json
{ "error": { "code": "COURSE_NOT_FOUND", "message": "\"My Course\" was not found." } }
```

A full code index is at the end of this document.

## Pagination

Every list endpoint accepts `?page=` (default 1) and `?pageSize=` (default 20,
max 100) and returns:

```json
{ "items": [], "meta": { "total": 0, "page": 1, "pageSize": 20, "pageCount": 1 } }
```

(`items` is the resource-specific array — e.g. `courses`, `submissions`.)

## Health

`GET /health` — public. Returns `{ status, service, timestamp }`.

## Users

### `POST /users` — public

Files a student **account request** (status `PENDING_APPROVAL`) — no user
account exists until an administrator approves it.

```json
{
  "name": "Student Name",
  "password": "1234",
  "phone": "01012345678",
  "gender": "MALE",
  "branchId": "existing-branch-id",
  "jobId": "existing-job-id"
}
```

Validation: phone is exactly 11 digits starting with `0`; password at least four
characters; gender `MALE` or `FEMALE`; branch and job must exist
(`404 BRANCH_NOT_FOUND` / `JOB_NOT_FOUND`). A phone already used by an account
or by another pending request returns `409 ACCOUNT_ALREADY_EXISTS`. Emails are
sent to active administrators with a link to the account-requests page
(soft-fail — the request is still filed). → `201 { message, request,
notification }`, where `request` is `{ id, name, phone, gender, status,
requestedAt, branch, job }`.

## Account requests — admin

### `GET /account-requests?status=&page=&pageSize=`

Signup requests, oldest first. `status` filters by `EMAIL_UNVERIFIED |
PENDING_APPROVAL | REJECTED | INVITATION_SENT | COMPLETED`. → `200 { requests,
meta }` with the same request shape as the registration response.

### `POST /account-requests/:id/approve`

Creates the **ACTIVE** student account from the request — name, phone, gender,
branch, job, and the password chosen at signup — and deletes the request in a
single transaction. → `201 { user }` with the students-directory shape plus
`role`. `404 ACCOUNT_REQUEST_NOT_FOUND`; `409 ACCOUNT_REQUEST_NOT_PENDING` when
the request is no longer awaiting approval; `409 ACCOUNT_ALREADY_EXISTS` when
the phone was taken by an account in the meantime.

## Auth

### `POST /auth/login` — public, limited to 10 requests/min per IP

Body is either `{ "phone": "01012345678", "password": "…" }` or
`{ "email": "student@example.com", "password": "…" }`. Only `ACTIVE` accounts
receive a token; otherwise `403 ACCOUNT_NOT_ACTIVE`. Wrong credentials return
`401 INVALID_CREDENTIALS`.

```json
{
  "accessToken": "…",
  "tokenType": "Bearer",
  "expiresIn": "1d",
  "user": { "id": "…", "name": "…", "role": "STUDENT", "status": "ACTIVE" }
}
```

### `GET /auth/me` — authenticated

Returns the authenticated active user's profile.

### `POST /auth/forgot-password` — public

Body: `{ "email": "student@example.com" }`. Sends a reset link when an active
account exists for that email; the response is generic either way. Issuing a
new token invalidates previous outstanding ones. Links expire after 30 minutes.

### `POST /auth/reset-password` — public

Body: `{ "token": "…", "password": "…", "confirmPassword": "…" }`. Passwords are
8–128 characters and must match (`400 PASSWORD_MISMATCH`). Tokens are single-use;
an invalid, expired, or already-used token returns
`410 RESET_TOKEN_INVALID_OR_EXPIRED`.

## Reference data — public

Both lists return id and name only, ordered by name. Public on purpose: the
signup form needs valid ids before any account exists.

- `GET /reference-data/branches` → `{ "branches": [{ "id": "…", "name": "…" }] }`
- `GET /reference-data/jobs` → `{ "jobs": [{ "id": "…", "name": "…" }] }`

## Courses — admin

Course shape: `{ id, title, description, thumbnailUrl, videoUrl, videoDuration,
defaultDurationDays, status, createdAt, updatedAt }` plus counts/detail extras
where noted. `videoDuration` is the total video length in seconds; `videoUrl`
is the link to the course video (the portal pastes a YouTube URL and stores the
length it read from that video as `videoDuration`).

### `POST /courses`

```json
{
  "title": "Fire Safety",
  "description": "…",
  "thumbnailUrl": "https://…",
  "videoUrl": "https://www.youtube.com/watch?v=…",
  "videoDuration": 600,
  "defaultDurationDays": 7,
  "status": "DRAFT"
}
```

`title` 3–120 chars (unique, `409 DUPLICATE_RESOURCE`), `description` ≤ 2000,
`thumbnailUrl`/`videoUrl` ≤ 500 chars and must be `http(s)`,
`videoDuration` int 0–86400, `defaultDurationDays` int 1–365 (default 1),
`status` `DRAFT` (default) | `PUBLISHED` | `ARCHIVED`. → `201 { course }`.
`videoUrl` is optional for API clients; the admin UI requires one.

### `GET /courses?status=&search=&page=&pageSize=`

`search` matches the title case-insensitively. → `200 { courses, meta }` with
`assignmentCount` per course.

### `GET /courses/:id`

→ `200 { course }` with question count, ordered checkpoints, the learning paths
containing the course, and assignment totals (total/completed/in-progress).
`404 COURSE_NOT_FOUND` when absent.

### `GET /courses/:id/assigned-users`

→ `200 { userIds }` — the ids of every user holding a non-`CANCELLED`
assignment to this course. Used by the assign dialog to offer only students who
are not on the course yet.

### `GET /courses/:id/not-assigned-users`

Students who can still be assigned to this course: `role = STUDENT` (admins are
never offered) with **no non-`CANCELLED` assignment** for it — so a student whose
assignment was cancelled is returned as not assigned and can be assigned again.
No request body; the course comes from `:id` only.

`?search=&branchId=&jobId=&gender=&status=&page=&pageSize=` — the same filters as
`GET /students`, applied *before* pagination. Omit `status` to include inactive
and suspended accounts.

→ `200 { students, meta }`, each student shaped exactly like a `GET /students`
item. `meta.total` counts only not-yet-assigned matches, so the assign dialog can
page through the real remaining set instead of guessing group sizes.
`404 COURSE_NOT_FOUND` when the course is absent.

### `PATCH /courses/:id`

Any subset of the create fields, at least one key (an empty object is `400`).
Status changes are unrestricted (an admin may deliberately unpublish).

### `DELETE /courses/:id`

Hard-deletes **only** `DRAFT` courses with no references (assignments,
questions, learning paths). Otherwise `409 COURSE_NOT_DELETABLE` naming every
blocker — set `status: "ARCHIVED"` instead. → `204` empty body.

### `POST /courses/assignby` — bulk-assign one course by profile filters

```json
{ "courseId": "…", "gender": "MALE", "jobNames": ["Pharmacist", "Nurse"],
  "branchNames": ["Escot"], "startDate": "2026-10-16", "durationDays": 7 }
```

At least one of `gender` / `jobNames` / `branchNames` is required; filter types
combine with **AND**, names within a list with **OR** (case-insensitive);
unknown names → `404 FILTER_NOT_FOUND`. Schedule rules are the same as
`POST /assignments`: `startDate` defaults to today, `durationDays` 1–365
defaults to the course's `defaultDurationDays`, or give `dueDate` instead (not
both). Every matched `ACTIVE` `STUDENT` gets exactly one outcome:

- `ASSIGNED` — a new `NOT_STARTED` assignment is created.
- `REVIVED` — a cancelled assignment is refreshed with the new schedule
  (status `NOT_STARTED`, timestamps cleared, stale path link removed).
- `UNCHANGED` — an open or completed direct assignment is kept exactly as-is.
- `CONFLICT` — the course is owned by an active learning path for this
  student; the owning path is named — assign the path instead. No write.

→ `200 { course, filters, matchedUsers, summary: { assigned, revived,
unchanged, conflicts }, users: [{ userId, name, outcome, startDate?, dueDate?,
pathId?, pathName? }] }`. Zero matches returns `200` with an empty `users`.

## Questions — admin (nested under a course)

- `POST /courses/:courseId/questions`

```json
{
  "questionText": "Which extinguisher for electrical fires?",
  "choices": ["Water", "CO2", "Foam"],
  "trueAnswer": "CO2",
  "checkpoint": 1,
  "isActive": true
}
```

`choices` 2–8 distinct strings; `trueAnswer` must equal one of them;
`checkpoint` 1–50 (default 1) — the **whole minute of the lesson video** at which
the question is shown to the student (checkpoint `5` = 5 minutes = 300 s);
`isActive` default true. → `201 { question }`.

- `GET /courses/:courseId/questions?checkpoint=&isActive=&page=&pageSize=`
  → `200 { questions, meta }`.
- `PATCH /courses/:courseId/questions/:questionId` — any subset; once any
  student has answered the question, changing `choices` or `trueAnswer` returns
  `409 QUESTION_ALREADY_ANSWERED` (text, checkpoint and isActive stay editable).
- `DELETE /courses/:courseId/questions/:questionId` — `409
  QUESTION_NOT_DELETABLE` when the question has been answered, else `204`.

## Learning paths — admin

### `POST /learning-paths`

Body `{ "name": "Onboarding" }` (3–120 chars, unique → `409 DUPLICATE_RESOURCE`).
→ `201 { learningPath }` with `courseCount: 0`.

### `GET /learning-paths?search=&page=&pageSize=`

→ `200 { learningPaths, meta }`; each item has `courseCount` and
`assignedStudentCount`.

### `GET /learning-paths/:id`

→ `200 { learningPath }` with ordered `courses`:

```json
{
  "courseOrder": 1,
  "course": { "id": "…", "title": "…", "status": "PUBLISHED",
              "videoDuration": 600, "defaultDurationDays": 7,
              "durationDays": 10, "effectiveDurationDays": 10 }
}
```

`durationDays` is the per-course override (`null` = none);
`effectiveDurationDays = max(1, override ?? course default)`.

### `GET /learning-paths/:id/assigned-users`

→ `200 { userIds }` — every user with a `user_learning_path` row for this path.
Membership rows have no status, so unlike the course equivalent there is nothing
to exclude: a removed student is simply no longer a row.

### `GET /learning-paths/:id/not-assigned-users`

Students who can still be assigned to this path: `role = STUDENT` (admins never
offered) with **no `user_learning_path` row** for it. No request body; the path
comes from `:id` only.

Same query filters and `200 { students, meta }` shape as
`GET /courses/:id/not-assigned-users`. Because membership has no cancelled state,
unlinking a student automatically makes them eligible again — there is no status
rule to apply. `404 LEARNING_PATH_NOT_FOUND` when the path is absent.

### `PATCH /learning-paths/:id` — rename. `DELETE /learning-paths/:id` — `204`,
or `409 LEARNING_PATH_IN_USE` while students are actively assigned.

### `PUT /learning-paths/:id/courses` — atomic reorder (≤ 50 courses)

```json
{ "courses": [ { "courseId": "…", "durationDays": 10 },
               { "courseId": "…", "durationDays": null } ] }
```

Omit `durationDays` to keep the current override, `null` clears it, a number
sets it. Removed courses stamp `learning_path_course_removed_at` and cancel the
students' open assignments. → `200 { learningPath: { …courses }, changes:
{ added, removed, reordered, durationUpdated, cancelledAssignments } }`.

### `POST /learning-paths/:id/assign` — assign to explicit students (≤ 100)

```json
{ "userIds": ["…", "…"], "startDate": "2026-10-15" }
```

Existing course assignments are never duplicated or reset: a non-cancelled
assignment is re-linked to the path (status and dates kept), a cancelled one is
revived with a fresh schedule, and a course already owned by another path is
skipped and reported. `409 PATH_HAS_NO_COURSES` when the path is empty.
→ `200 { learningPath, requested, startDate, summary, users }` where `summary`
counts `assignedUsers / updatedUsers / unchangedUsers / scheduledCourses /
linkedCourses / revivedCourses / alreadyInPathCourses / conflicts`, and each
entry in `users` carries per-user outcome counts and per-course results.

### `POST /learning-paths/assignby` — assign by profile filters

```json
{ "learningPathId": "…", "gender": "MALE",
  "jobNames": ["Pharmacist", "Nurse"], "branchNames": ["Escot"] }
```

Filter types combine with **AND**; values inside `jobNames`/`branchNames`
combine with **OR**. Names match case-insensitively; at least one filter is
required; unknown names return `404 FILTER_NOT_FOUND`. Targets every `ACTIVE`
`STUDENT`. → `200` with `filters`, `matchedUsers`, plus the same assignment
summary as `assign`.

## Assignments — admin

Admin assignment shape: `{ id, userId, user, courseId, course, durationDays,
startDate, dueDate, status, startedAt, completedAt, overdue, learningPath?,
pathLinkRemovedAt? }` — `user` carries `{ id, name, job, branch }`,
`learningPath` appears only while the path link is active. `GET /assignments/:id`
adds `progress` (overall and per-checkpoint) and a `submission` summary.

### `POST /assignments` — direct assignment

```json
{ "userId": "…", "courseId": "…", "durationDays": 10, "startDate": "2026-10-15" }
```

Provide `durationDays` 1–365 (defaults to the course's `defaultDurationDays`) or
`dueDate`, not both; `startDate` defaults to today; `dueDate = start + duration − 1`.
A course already assigned through a learning path is rejected with
`409 COURSE_IN_LEARNING_PATH` naming the owning path — assign the path instead.
`409 ASSIGNMENT_ALREADY_OPEN` when the student already has an open assignment
for the course. → `201 { assignment }`.

### `GET /assignments?userId=&courseId=&status=&overdue=&page=&pageSize=`

`overdue=true` → open assignments past the due day; `overdue=false` excludes them.
→ `200 { assignments, meta }`.

### `GET /assignments/:id` — detail with progress and submission state.

### `PATCH /assignments/:id`

Status transitions: `NOT_STARTED → IN_PROGRESS | CANCELLED`,
`IN_PROGRESS → COMPLETED | CANCELLED`, `COMPLETED` is final,
`CANCELLED → NOT_STARTED`. Anything else is `409 INVALID_STATUS_TRANSITION`.
Schedule edits (`startDate` / `durationDays` / `dueDate`) are allowed only while
`NOT_STARTED`, otherwise `409 SCHEDULE_LOCKED`. There is no DELETE endpoint —
cancel instead.

## Student — `/me` (authenticated student, own data only)

Student assignment shape mirrors the admin one but never exposes learning-path
fields. Each carries a `course` with `videoUrl`/`videoDuration`/`thumbnailUrl`
so the portal can play the lesson (the admin course-list shape stays the
lesson-link-free one). List rows also carry a `progress` summary of
`{ totalQuestions, answeredQuestions, correctAnswers }`. Foreign or unknown
assignment ids return `404 ASSIGNMENT_NOT_FOUND`.

- `GET /me/assignments?status=&page=&pageSize=` — list with progress summaries.
- `GET /me/assignments/:id` — detail with `progress`
  (`{ totalQuestions, answeredQuestions, correctAnswers, byCheckpoint[] }`,
  each bucket `{ checkpoint, totalQuestions, answeredQuestions, correctAnswers }`)
  and `submission`. The submission's `attachments` carry their `id` so the
  student can delete individual files after a reload.
- `POST /me/assignments/:id/start` — idempotent while `IN_PROGRESS`;
  `409 ASSIGNMENT_NOT_STARTABLE` for completed/cancelled;
  `409 COURSE_NOT_AVAILABLE` when the course is not published.
- `GET /me/assignments/:id/questions?checkpoint=` — active questions with the
  student's own `myAnswer`; `trueAnswer` is never exposed.
- `POST /me/assignments/:id/questions/:questionId/answer` — body
  `{ "selectedAnswer": "…" }`. Upserts until the submission is reviewed;
  `409 ASSIGNMENT_NOT_IN_PROGRESS`, then `409 ANSWERS_LOCKED` once a review
  exists, `404 QUESTION_NOT_AVAILABLE`, `400 INVALID_ANSWER`.
  → `200 { myAnswer, progress }`.
- `GET /me/dashboard` → `{ summary, paths }`:

```json
{
  "summary": { "total": 5, "notStarted": 2, "inProgress": 1, "completed": 1,
               "cancelled": 1, "overdue": 0, "dueSoon": 2 },
  "paths": [{ "learningPathId": "…", "name": "Onboarding", "totalCourses": 3,
              "notStarted": 1, "inProgress": 1, "completed": 1,
              "cancelled": 0, "nextDueDate": "2026-10-20" }]
}
```

`dueSoon` counts open, not-overdue assignments due within 7 days.

### Submissions (student)

One submission per student per course. Uploads are base64 JSON; a submission
holds **at least one file, at most 10 images and at most 1 voice recording**;
each file is capped at `MAX_ATTACHMENT_BYTES` (default 10 MB) after decoding.
Image mime must be `image/*` (SVG rejected — it can execute scripts); voice must
be `audio/*`; `durationSeconds` is allowed only for voice.

- `POST /me/assignments/:id/submissions` — full replace (the body is the
  complete set of files); `201` on first submit, `200` on replace. Allowed only
  while the assignment is `IN_PROGRESS` and the submission is not reviewed
  (`409 ASSIGNMENT_NOT_IN_PROGRESS` / `409 SUBMISSION_ALREADY_REVIEWED`).

```json
{
  "attachments": [
    { "type": "IMAGE", "mimeType": "image/png", "fileName": "board.png",
      "dataBase64": "…" },
    { "type": "VOICE", "mimeType": "audio/webm", "fileName": "note.webm",
      "durationSeconds": 42, "dataBase64": "…" }
  ]
}
```

→ `{ submission }` with attachment metadata only (never bytes).

- `DELETE /me/assignments/:id/submissions/attachments/:attachmentId` — removes
  one file and refreshes `submittedAt`. Deleting the last file deletes the
  empty submission and returns `{ "submission": null }`. Same 409 gates as
  above; `404 ATTACHMENT_NOT_FOUND` for an id that is not part of the
  student's submission.

## Submissions — admin

- `GET /submissions?status=&courseId=&userId=&page=&pageSize=` → `200
  { submissions, meta }` ordered by `submittedAt`; each row has student,
  course, `imageCount`, `voiceCount`, and `review: { grade, reviewedAt } | null`.
- `GET /submissions/:id` → `200` with student, course, attachment metadata, and
  review.
- `GET /submissions/:id/attachments/:attachmentId/preview` — serves the raw
  bytes inline (`Content-Disposition: inline`) so the browser can render an
  image or play audio. Supports HTTP Range requests (`206` / `416`) for audio
  seeking; hardened with `X-Content-Type-Options: nosniff` and a sandbox CSP.
- `POST /submissions/:id/review` — `{ "grade": 88.5, "textReview": "…" }`.
  `grade` is 0–100 with at most two decimals; `textReview` 3–2000 chars or
  `null`. First review → `201`, re-review updates in place → `200`. Reviewing
  sets the submission to `REVIEWED` and locks the student's answers and files.

## Students — admin

- `GET /students?search=&branchId=&jobId=&gender=&status=&page=&pageSize=` —
  directory of `role: STUDENT` accounts (admins never appear). `search` matches
  name (case-insensitive) or phone. Each row:
  `{ id, name, phone, email, gender, status, branch, job, createdAt }`.
- `GET /students/:id` — same profile plus `learningPaths`
  (`[{ id, name, assignedAt }]`) and `stats`:

```json
{
  "stats": {
    "assignments": { "total": 3, "notStarted": 1, "inProgress": 1,
                     "completed": 1, "cancelled": 0, "overdue": 1 },
    "submissions": { "total": 1, "pendingReview": 1 }
  }
}
```

An id that is not a student returns `404 STUDENT_NOT_FOUND`.

### `POST /students/:id` — promote a student to admin

```json
{ "email": "supervisor@company.com" }
```

Sets `role: ADMIN`, `status: ACTIVE`, and stores `email` lowercased in a single
update — admins must have an email, because every active admin with one receives
the new-signup notification. Status is forced to `ACTIVE` so the new admin can
actually log in. Promotion is **one-way**: there is no demote endpoint.

Two consequences worth stating plainly. Authorization re-reads the role from the
database on every request, so **a token the user already holds grants admin
access on its very next use** — they do not need to log in again. And the
account leaves every `role: STUDENT` scope at once: the directory above, and the
profile filters behind `POST /courses/assignby` and
`POST /learning-paths/assignby`. Their existing assignments and submissions are
untouched and keep appearing in admin review and reporting, while
`GET /students/:id` now returns `404` for them.

→ `200 { user }` with the directory shape above plus `role`.
`404 STUDENT_NOT_FOUND` for an unknown id; `409 USER_ALREADY_ADMIN` when the
target is already an admin; `409 EMAIL_IN_USE` when another account holds that
address. `User.email` carries a unique index (multiple `NULL`s allowed), so the
`EMAIL_IN_USE` pre-read is a convenience and the constraint is the real
guarantee; a lost race returns `409 DUPLICATE_RESOURCE`.

### `PATCH /students/:id/activate` — activate an account

Re-activates an `INACTIVE` or suspended student: sets the account to `ACTIVE`
so the student can log in. New signups no longer create `INACTIVE` accounts —
they file account requests instead (see *Account requests*). Activating an
already-active account returns `409 ACCOUNT_ALREADY_ACTIVE`. → `200 { student }`
with the directory shape above.

### `DELETE /students/:id` — remove a student

Hard-deletes a student account **without** training history. Any course
assignments, answered questions, submissions, or learning-path links block the
delete with `409 STUDENT_NOT_DELETABLE` naming every blocker — deactivate the
account instead. → `204` empty body.

### `PATCH /students/:id/email` — set a student's email

Admin-only. Body `{ "email": "user@example.com" }`, trimmed and lower-cased
before it is stored. Only `STUDENT` accounts can be changed this way — an
administrator target returns `400 INVALID_ROLE`. → `200 { id, name, email }`
(unwrapped). `404 STUDENT_NOT_FOUND` for an unknown id; `409 EMAIL_IN_USE` when
another account already holds the address.

### `POST /students/:id/reset-password` — admin password reset

Admin-only, no token required. Body `{ "password": "…" }` (8–128 characters).
Sets a new bcrypt hash so the student can sign in immediately; unlike
`POST /auth/reset-password` nothing is emailed and the account is not activated.
Only `STUDENT` accounts are eligible — resetting an administrator's password
must go through the emailed reset flow, so one admin cannot silently take over a
peer account (`403 ADMIN_RESET_NOT_ALLOWED`). → `200 { success, userName }`.
Note that access tokens already issued to the student stay valid until they
expire; tokens are stateless JWTs.

## Error code index

| Code | Status | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid body, query, or params (message names the field) |
| `INVALID_JSON` | 400 | Malformed JSON body |
| `PAYLOAD_TOO_LARGE` | 413 | Body exceeds the route limit |
| `UNAUTHORIZED` | 401 | Missing/invalid token, inactive user |
| `INVALID_CREDENTIALS` | 401 | Wrong phone/email or password |
| `FORBIDDEN` | 403 | Wrong role for the endpoint |
| `ACCOUNT_NOT_ACTIVE` | 403 | Login with INACTIVE/SUSPENDED account |
| `NOT_FOUND` | 404 | Unknown route |
| `REFERENCE_NOT_FOUND` | 400 | Foreign id does not exist (FK violation) |
| `ACCOUNT_ALREADY_EXISTS` | 409 | Duplicate phone on registration/request, or phone taken before approval |
| `ACCOUNT_REQUEST_NOT_FOUND` | 404 | No account request with that id |
| `ACCOUNT_REQUEST_NOT_PENDING` | 409 | Approving a request that is not PENDING_APPROVAL |
| `PASSWORD_MISMATCH` | 400 | Reset password ≠ confirmation |
| `RESET_TOKEN_INVALID_OR_EXPIRED` | 410 | Reset link invalid, expired, or used |
| `BRANCH_NOT_FOUND`, `JOB_NOT_FOUND` | 404 | Registration reference missing |
| `STUDENT_NOT_FOUND` | 404 | No student with that id |
| `ACCOUNT_ALREADY_ACTIVE` | 409 | Activate on an already-active account |
| `STUDENT_NOT_DELETABLE` | 409 | Student still has training history |
| `USER_ALREADY_ADMIN` | 409 | Promote on an account that is already an admin |
| `EMAIL_IN_USE` | 409 | Promote with an email another account holds |
| `INVALID_ROLE` | 400 | `PATCH /students/:id/email` targeting a non-student account |
| `ADMIN_RESET_NOT_ALLOWED` | 403 | `POST /students/:id/reset-password` targeting an administrator |
| `COURSE_NOT_FOUND` | 404 | No course with that id |
| `DUPLICATE_RESOURCE` | 409 | Duplicate course/path title or name |
| `COURSE_NOT_DELETABLE` | 409 | Course is not DRAFT or still referenced |
| `QUESTION_NOT_FOUND` | 404 | No question with that id in this course |
| `QUESTION_ALREADY_ANSWERED` | 409 | Choices/trueAnswer locked after answers |
| `QUESTION_NOT_DELETABLE` | 409 | Question has been answered |
| `QUESTION_NOT_AVAILABLE` | 404 | Question inactive or from another course |
| `INVALID_ANSWER` | 400 | selectedAnswer is not one of the choices |
| `ANSWERS_LOCKED` | 409 | Submission reviewed; answers frozen |
| `LEARNING_PATH_NOT_FOUND` | 404 | No path with that id |
| `LEARNING_PATH_IN_USE` | 409 | Students actively assigned |
| `PATH_HAS_NO_COURSES` | 409 | Assigning an empty path |
| `FILTER_NOT_FOUND` | 404 | assignby name matched no branch/job |
| `USER_NOT_FOUND` | 400 | Referenced user missing (assignment create, path assign) |
| `ASSIGNMENT_NOT_FOUND` | 404 | No such assignment (or not the caller's) |
| `ASSIGNMENT_ALREADY_OPEN` | 409 | Student already has an open assignment |
| `COURSE_IN_LEARNING_PATH` | 409 | Course owned by a path; assign the path |
| `INVALID_STATUS_TRANSITION` | 409 | Disallowed assignment status change |
| `SCHEDULE_LOCKED` | 409 | Schedule edit after start |
| `ASSIGNMENT_NOT_STARTABLE` | 409 | Start on completed/cancelled |
| `ASSIGNMENT_NOT_IN_PROGRESS` | 409 | Submit/delete/answer outside IN_PROGRESS |
| `COURSE_NOT_AVAILABLE` | 409 | Start on unpublished course |
| `SUBMISSION_NOT_FOUND` | 404 | No submission for this student/course |
| `SUBMISSION_ALREADY_REVIEWED` | 409 | Submit/delete after review |
| `ATTACHMENT_NOT_FOUND` | 404 | Attachment not part of this submission |
| `ATTACHMENT_TOO_LARGE` | 400 | Decoded file exceeds `MAX_ATTACHMENT_BYTES` |
| `INTERNAL_ERROR` | 500 | Unexpected failure |
