# API Contract

Base URL: `/api/v1` — all request and response bodies are JSON. The one
exception is the submission upload
(`POST /me/assignments/:id/submissions`), which is `multipart/form-data`.
`GET /health` is mounted outside the versioned prefix.

## Authentication and authorization

- Obtain a token from `POST /auth/login`, then send
  `Authorization: Bearer <accessToken>` on protected routes.
- Roles: `ADMIN`, `MANAGER` and `STUDENT`. Admin routes require an admin token;
  routes under `/me` act only on the caller's own data.
- `MANAGER` is a learner: they are assigned courses, are tracked by learning
  statistics, and keep the whole `/me` portal. On top of that they read the
  student directory, a learner statistics profile, and the analytics page — but
  always pinned to their own branch, whatever the query says.
- `401 UNAUTHORIZED` — missing, malformed, or expired token; inactive user.
- `403 FORBIDDEN` — authenticated but wrong role.
- A manager asking for a learner in another branch gets `404`, not `403`, so the
  response never confirms that the id exists somewhere else.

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

### `GET /users/:id/profile` — admin or manager

One learner's statistics page as another account sees it, for
`GET /users/:id/profile` in the frontend. → `200 { user, dashboard, stats }`:

- `user` — the directory shape (`/students` row) plus `role` and `branchId`.
- `dashboard` — exactly what `GET /me/dashboard` returns for that learner.
- `stats` — exactly what `GET /me/stats` returns for that learner.

Both halves come from the services the `/me` routes already use, so the score and
rank arithmetic is never forked for the viewer. An `ADMIN` reaches any learner;
a `MANAGER` reaches only learners on their own branch. Anything else — unknown
id, an `ADMIN` id, an out-of-branch id — is `404 USER_NOT_FOUND`.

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
single transaction. Then runs path auto-assignment for the new learner (see
Learning paths below).

Body (optional — omit for the full matching set): `{ "pathIds": ["…", "…"] }`,
a subset of the matching paths; `[]` assigns none. → `201
{ user, autoAssignedPaths: [{ pathId, name }] }` where `user` has the
students-directory shape plus `role`. `404 ACCOUNT_REQUEST_NOT_FOUND`;
`409 ACCOUNT_REQUEST_NOT_PENDING` when the request is no longer awaiting
approval; `409 ACCOUNT_ALREADY_EXISTS` when the phone was taken by an account
in the meantime. Auto-assignment failures never fail the approval.

### `GET /account-requests/:id/auto-assign-preview`

What auto-assignment would hand this request's future learner, computed from
the request's gender and job. → `200 { requestName, paths: [{ pathId, name,
courses: [{ id, title }] }] }` with courses in path order. `404
ACCOUNT_REQUEST_NOT_FOUND`.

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

→ `200 { userIds }` — the ids of every user holding a non-`hidden`
assignment to this course. Used by the assign dialog to offer only students who
are not on the course yet.

### `GET /courses/:id/not-assigned-users`

Students who can still be assigned to this course: learners (`role = STUDENT` or
`MANAGER`; admins are never offered) with **no non-`hidden` assignment** for it —
so a student whose assignment was cancelled is returned as not assigned and can
be assigned again. No request body; the course comes from `:id` only.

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
both). Every matched `ACTIVE` learner (student or branch manager) gets exactly
one outcome:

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

Path auto-assignment: a path with `autoAssign.enabled` is handed to every new
learner it matches. A rule compares one attribute — `kind: "GENDER"` against
the learner's gender, `kind: "JOB"` against their job id. Rules are **OR**-ed,
and an enabled path with **no rules matches everyone**. Auto-assignment runs
when an account request is approved and when an inactive learner is re-activated;
already-held courses are never duplicated or reset. A `JOB` rule whose job is
deleted is silently dropped.

`autoAssign` shape: `{ "enabled": true,
"rules": [{ "kind": "GENDER", "value": "MALE" }, { "kind": "JOB", "value": "…" }] }`.

### `POST /learning-paths`

Body `{ "name": "Onboarding", "autoAssign": { "enabled": true, "rules": […] } }`
(3–120 chars, unique → `409 DUPLICATE_RESOURCE`; `autoAssign` optional, ≤ 20
rules, `GENDER` values must be `MALE`/`FEMALE`, `JOB` values must exist →
`404 JOB_NOT_FOUND`). → `201 { learningPath }` with `courseCount: 0`.

### `GET /learning-paths?search=&page=&pageSize=`

→ `200 { learningPaths, meta }`; each item has `courseCount`,
`assignedStudentCount` and `autoAssign`.

### `GET /learning-paths/:id`

→ `200 { learningPath }` with `autoAssign` and ordered `courses`:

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

Students who can still be assigned to this path: learners (`role = STUDENT` or
`MANAGER`; admins never offered) with **no `user_learning_path` row** for it. No
request body; the path comes from `:id` only.

Same query filters and `200 { students, meta }` shape as
`GET /courses/:id/not-assigned-users`. Because membership has no cancelled state,
unlinking a student automatically makes them eligible again — there is no status
rule to apply. `404 LEARNING_PATH_NOT_FOUND` when the path is absent.

### `PATCH /learning-paths/:id` — rename (`{ "name" }`) and/or replace the
auto-assignment (`{ "autoAssign": { "enabled", "rules" } }`; rules replaced
wholesale, same validation as create). At least one field required.
`DELETE /learning-paths/:id` — `204`, or `409 LEARNING_PATH_IN_USE` while
students are actively assigned.

### `PUT /learning-paths/:id/courses` — atomic reorder (≤ 50 courses)

```json
{ "courses": [ { "courseId": "…", "durationDays": 10 },
               { "courseId": "…", "durationDays": null } ] }
```

Omit `durationDays` to keep the current override, `null` clears it, a number
sets it. Removed courses stamp `learning_path_course_removed_at` and cancel the
students' open assignments. → `200 { learningPath: { …courses }, changes:
{ added, removed, reordered, durationUpdated, cancelledAssignments } }`.

### `POST /learning-paths/:id/assign` — assign to active students and managers (≤ 100)

```json
{ "userIds": ["…", "…"], "startDate": "2026-10-15" }
```

Every id must name an `ACTIVE` student or manager: an administrator, a suspended
or an inactive account rejects the whole batch with `400 USER_NOT_ASSIGNABLE`
naming the offenders, and unknown ids give `400 USER_NOT_FOUND`. A learner holds
one row per course, so an existing assignment is never duplicated or reset — it
is linked to the path and keeps its status, dates and completed work, hidden
rows included — while a course actively owned by another path is skipped and
reported. The user/path enrollment row is written even when the pass links no
course. `409 PATH_HAS_NO_COURSES` when the path is empty.
→ `200 { learningPath, requested, startDate, summary, users }` where `summary`
counts `assignedUsers / updatedUsers / unchangedUsers / scheduledCourses /
linkedCourses / alreadyInPathCourses / conflicts`, and each entry in `users`
carries per-user outcome counts and per-course results.

### `POST /learning-paths/assignby` — assign by profile filters

```json
{ "learningPathId": "…", "gender": "MALE",
  "jobNames": ["Pharmacist", "Nurse"], "branchNames": ["Escot"] }
```

Filter types combine with **AND**; values inside `jobNames`/`branchNames`
combine with **OR**. Names match case-insensitively; at least one filter is
required; unknown names return `404 FILTER_NOT_FOUND`. Targets every `ACTIVE`
student and manager. → `200` with `filters`, `matchedUsers`, plus the same
assignment summary as `assign`.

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
`userId` must name an `ACTIVE` student or manager, otherwise
`400 USER_NOT_ASSIGNABLE`. A course actively assigned through a learning path is
rejected with `409 COURSE_IN_LEARNING_PATH` naming the owning path — assign the
path instead. Any other row the student already holds for the course is skipped
with `409 ASSIGNMENT_ALREADY_EXISTS`, whatever its status: one learner never
carries two rows for one course, so hide, remove or redo the existing assignment
instead. Optional `skipping` field (`ALLOWED` or `NOT_ALLOWED`, defaults to `NOT_ALLOWED`) controls whether the student may seek in the lesson video.
→ `201 { assignment }`.

### `GET /assignments?userId=&courseId=&status=&overdue=&page=&pageSize=`

`overdue=true` → open assignments past the due day; `overdue=false` excludes them.
→ `200 { assignments, meta }`.

### `GET /assignments/:id` — detail with progress and submission state.

### `PATCH /assignments/:id`

Status transitions: `NOT_STARTED → IN_PROGRESS`, `IN_PROGRESS → COMPLETED`,
`COMPLETED → IN_PROGRESS` (reopen). Anything else is
`409 INVALID_STATUS_TRANSITION`. Reopening a completed course clears
`completedAt` and unlocks answers and uploads again; the `videoEndedAt` stamp is
kept.
Schedule edits (`startDate` / `durationDays` / `dueDate`) are allowed only while
`NOT_STARTED`, otherwise `409 SCHEDULE_LOCKED`. The `skipping` field can be
updated at any time to control video seeking. `hidden` is a separate boolean, not
a status: `PATCH { "hidden": true }` is **Hide** — the student stops seeing the
course, while the assignment, its dates, status, grade, submission and answers
all stay untouched. `hidden: false` shows it again.

### `DELETE /assignments/:id` — Remove (hard delete)

Remove is the destructive counterpart of Hide and works on any status,
`COMPLETED` included. One transaction deletes the assignment row together with
everything this learner ever produced for that course:

- every timed answer (`QuestionSubmission`) of every question of the course,
  active or not;
- the course submission — its image/voice attachments and its review go with it,
  and so do the attachment files under `UPLOAD_DIR`;
- the `UserCoursePerformanceLog` rows for that user and course.

The learner's aggregate `UserLearningStats` row is then **rebuilt from the rows
that remain** (assignments left, completions left) rather than decremented, so
`totalCoursesAssigned`, `coursesCompleted`, the on-time/late split, learning
minutes, question counts, answer time, completion days and
`totalPerformancePoints` all end up consistent — which also repairs counters that
earlier flows left drifting. The learning-path enrollment
(`UserLearningPath`) is *not* touched: it records the path relationship, and the
student's dashboard derives path progress from assignment rows.

No body, no query. → `200 { removed }` with
`{ assignmentId, userId, userName, courseId, courseTitle, status, submissions,
questionAnswers, performanceLogs }` — the counts say what actually got deleted.
Unknown id → `404 ASSIGNMENT_NOT_FOUND`. There is no undo: Hide is the
reversible option, and the admin UI confirms both cases before sending.

## Learner — `/me` (authenticated student or manager, own data only)

Student assignment shape mirrors the admin one but never exposes learning-path
fields. Each carries a `course` with `videoUrl`/`videoDuration`/`thumbnailUrl`
so the portal can play the lesson (the admin course-list shape stays the
lesson-link-free one). List rows also carry a `progress` summary of
`{ totalQuestions, answeredQuestions, correctAnswers }`. Foreign or unknown
assignment ids return `404 ASSIGNMENT_NOT_FOUND`. Every assignment row, admin or
student, also carries `videoEndedAt` and `completedLate`.

- `GET /me/assignments?status=&page=&pageSize=` — list with progress summaries.
- `GET /me/assignments/:id` — detail with `progress`
  (`{ totalQuestions, answeredQuestions, correctAnswers, byCheckpoint[] }`,
  each bucket `{ checkpoint, totalQuestions, answeredQuestions, correctAnswers }`)
  and `submission`. The submission's `attachments` carry their `id` so the
  student can delete or re-open individual files after a reload
  (`GET /me/submissions/attachments/:attachmentId/preview`).
- `POST /me/assignments/:id/start` — idempotent while `IN_PROGRESS`;
  `409 ASSIGNMENT_NOT_STARTABLE` for completed/cancelled;
  `409 COURSE_NOT_AVAILABLE` when the course is not published.
- `POST /me/assignments/:id/video-ended` — the student's player reports that the
  lesson video ran to its end. No body. Only the first report is stored, so a
  replay cannot move `videoEndedAt`; `→ 200 { videoEndedAt }` (null when the
  assignment is not `IN_PROGRESS` and nothing was recorded yet).
- `POST /me/assignments/:id/complete` — the student asks to finish; the server
  decides. Nothing marks a course complete by itself. All rules must hold:

  1. the assignment is `IN_PROGRESS`;
  2. `videoEndedAt` is set;
  3. a submission record exists for this student and course;
  4. that submission holds at least one `IMAGE` attachment (a voice-only
     submission is not enough);
  5. that submission holds at least one `VOICE` attachment (an image-only
     submission is not enough).

  The average question score is **not** a completion rule. `scorePercent` is
  reported for information — each question scores 0-100, a wrong or
  never-answered question counts 0, so the average divides by every active
  question, and it is `null` for a course without questions — and it feeds the
  performance rate once the course completes.

  → `200 { assignment, evaluation }`, never a 4xx for unmet rules:

```json
{
  "evaluation": { "completed": false, "scorePercent": 48.5,
    "checks": { "videoFinished": true, "submissionRecorded": true,
                "imageUploaded": false, "voiceUploaded": true },
    "missing": ["Your submission needs at least one image file."] }
}
```

  `evaluation` is `null` when the assignment is already `COMPLETED` (finishing
  twice changes nothing). `409 ASSIGNMENT_NOT_IN_PROGRESS` for `NOT_STARTED` or
  `COMPLETED`. Finishing after `dueDate` is allowed; `completedAt` records the
  moment and `completedLate` tells admins it fell past the due day.
- `GET /me/assignments/:id/skipping-policy` → `{ skipping }`: returns whether the
  student may seek forward/backward in the lesson video (`ALLOWED` or `NOT_ALLOWED`).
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

- `GET /me/stats` — every number the "My profile" page shows. Always `200` for an
  authenticated account: a learner whose `user_learning_stats` row was never
  created (assigned before the stats counters existed) gets zeroed aggregates,
  `totalCoursesAssigned` counted live from their visible assignments, and
  `id: null` — the page renders rather than failing. Ranks use competition
  ordering (ties share a rank) and always count the caller, so the floor is
  `#1 of 1`.

```json
{
  "id": "…uuid…", "userId": "…", "updatedAt": "2026-10-24T09:00:00.000Z",
  "lastActivityAt": "2026-10-24T09:00:00.000Z",
  "totalCoursesAssigned": 3, "coursesCompleted": 1,
  "coursesCompletedOnTime": 1, "coursesCompletedLate": 0,
  "totalLearningMinutes": 140, "totalCompletionDays": 2,
  "totalQuestionsAnswered": 12, "totalQuestionsCorrect": 9,
  "totalQuestionsWrong": 3, "totalTimeToAnswerSeconds": 156,
  "totalPerformancePoints": 8743.6,
  "score": 8743.6, "successRate": 50, "averageTimeToAnswer": 13,
  "averageCompletionDays": 2,
  "overallRank": 2, "totalRankedUsers": 5,
  "branchRank": 1, "branchTotalUsers": 3
}
```

`totalPerformancePoints` is the normalized 0–10000 performance score (`null`
until the first rated completion; `score` is it with `null` read as 0).
`successRate` is `(correct − wrong) / answered × 100`, `averageTimeToAnswer` is
`totalTimeToAnswerSeconds / totalQuestionsAnswered`, and
`averageCompletionDays` is `totalCompletionDays / coursesCompleted` — all three
are `0` when their denominator is empty.

### Submissions (student)

One submission per student per course. Uploads are **`multipart/form-data`** —
there is no JSON attachment payload, and a submission always holds **at least one
file**. The part a file arrives in decides its type: `images` takes **up to 10
files per request**, `voice` **one per request**, and a submission may hold
**at most one `VOICE` attachment in total** — uploading a second recording is
rejected with `409 VOICE_ALREADY_UPLOADED` until the existing one is deleted.
One rule is instead measured
across requests — every byte the submission holds, already stored plus incoming,
must fit a single **5 MB budget** (`MAX_SUBMISSION_BYTES`). Counts are per
request and size is per submission because uploads append to what is already
there rather than replacing it.

The body is streamed straight to disk, so the limit is enforced *while the
upload arrives* rather than after the bytes have been buffered in memory:

| Part | Kind |
| --- | --- |
| `images` | file part — up to 10 per request |
| `voice` | file part — one per request |
| `voiceDurationSeconds` | optional text part, whole number 1–3600 |

The part name decides the attachment type (`IMAGE` / `VOICE`), so a client
cannot relabel a file. What a file *is* comes from its own leading bytes, never
from the MIME type the browser claimed: accepted images are JPEG, PNG, WebP,
HEIC and AVIF, accepted audio is WebM, Ogg and M4A. Anything else — including
SVG, which can execute scripts — is rejected with
`400 INVALID_ATTACHMENT_CONTENT`, and so is an image in the `voice` part or a
recording in `images`.

Files live outside the repository under `UPLOAD_DIR` (default `uploads/`), one
directory per submission:

```
UPLOAD_DIR/submissions/<submissionId>/<attachmentId>.<ext>
```

`ext` is the detected signature and the name is the server-generated attachment
id, so no part of a stored path comes from the client — the uploaded filename is
kept as metadata only and never touches the filesystem. The row stores that
**relative** path plus `mimeType`, `fileSizeBytes` (read back from disk, not
claimed) and `durationSeconds`; it stores no bytes. `UPLOAD_DIR` is never served
statically — the only way to a file is the authenticated preview endpoints
below.

- `POST /me/assignments/:id/submissions` — additive upload (new files are
  appended to existing ones); `201` on first submit, `200` on subsequent
  uploads. Allowed only while the assignment is `IN_PROGRESS` and the submission
  is not reviewed (`409 ASSIGNMENT_NOT_IN_PROGRESS` / `409 SUBMISSION_ALREADY_REVIEWED`).

```
POST /api/v1/me/assignments/<assignmentId>/submissions
Content-Type: multipart/form-data

images              board.png          (file)
images              whiteboard.jpg     (file)
voice               note.webm          (file)
voiceDurationSeconds 42
```

→ `{ submission }` with attachment metadata only — never bytes, never a path.

Over budget → `413 ATTACHMENT_TOO_LARGE`. Multer cuts a single request that
exceeds it, and the service re-checks `stored bytes + incoming bytes` before
writing, so repeated uploads cannot grow a submission past 5 MB either. A
rejected request leaves nothing behind: multer registers each staged file when
its stream *opens*, and every failure path — size, count, signature, database —
unlinks what this request staged or stored. `npm run storage:reconcile` reports
anything that escaped that rule (orphan files, missing rows, stale staging) and
cleans it up with `--delete-orphans`.

- `GET /me/submissions/attachments/:attachmentId/preview` — the student's own
  files, answered with the same headers and range behaviour as the admin preview
  below. An attachment that is not theirs is `404 ATTACHMENT_NOT_FOUND`;
  there is no 403, because the id simply is not in their submission.

- `DELETE /me/assignments/:id/submissions/attachments/:attachmentId` — removes
  the row and unlinks its file, then refreshes `submittedAt`. Deleting the last
  file deletes the empty submission and returns `{ "submission": null }`. Same
  409 gates as above; `404 ATTACHMENT_NOT_FOUND` for an id that is not part of
  the student's submission.

## Submissions — admin

- `GET /submissions?status=&courseId=&userId=&page=&pageSize=` → `200
  { submissions, meta }` ordered by `submittedAt`; each row has student,
  course, `imageCount`, `voiceCount`, and `review: { grade, reviewedAt } | null`.
- `GET /submissions/:id` → `200` with student, course, attachment metadata, and
  review.
- `GET /submissions/:id/attachments/:attachmentId/preview` — streams the stored
  file from disk inline (`Content-Disposition: inline`, `Content-Type` from the
  row) so the browser can render an image or play audio. Supports HTTP Range
  requests (`206` / `416`, including the `bytes=-N` suffix form) for audio
  seeking; hardened with `X-Content-Type-Options: nosniff`, a sandbox
  `Content-Security-Policy` and `Cache-Control: private, no-store`. A row whose
  file has gone missing from `UPLOAD_DIR` is `404 ATTACHMENT_FILE_MISSING`.
- `POST /submissions/:id/review` — `{ "grade": 88.5, "textReview": "…" }`.
  `grade` is 0–100 with at most two decimals; `textReview` 3–2000 chars or
  `null`. First review → `201`, re-review updates in place → `200`. Reviewing
  sets the submission to `REVIEWED` and locks the student's answers and files.
- `POST /submissions/:id/redo` — → `200 { message, assignmentId }`. Deletes the
  submission, its attachments and answers and its review, and re-opens the
  assignment on the course's default schedule (`IN_PROGRESS`, dates cleared,
  un-hidden, skipping back to `NOT_ALLOWED`). Attachment rows and their files are
  both removed — the files only after the transaction commits — and the
  completion is subtracted from the learner's aggregate statistics.

## Analytics — admin and manager

- `GET /analytics/overview?lowThreshold=50&branchId=…` — one payload for the
  Statistics page: leaderboard, attention lists, and branch comparison.
  `lowThreshold` is an integer 0–100 (default 50) and only filters
  `attention.lowPerformers`. `branchId` restricts the leaderboard and both
  attention lists; an id that matches no branch returns
  `404 BRANCH_NOT_FOUND`. Global ranks, branch ranks and `branches[]` are always
  computed over every learner, so a filter never changes what a rank means.
  **For a `MANAGER` the whole page is pinned to their own branch**: `branchId` in
  the query is ignored, every list holds only their learners, `branches[]`
  carries only their branch, and `rank`/`totalRanked` become the branch rank and
  branch size — a global position would reveal how many learners sit outside the
  branch. `branchScoped` in the response says which of the two the caller got.
  → `200 { leaderboard, attention: { lateOrOverdue, lowPerformers }, branches,
  lowThreshold, branchId, branchScoped }`, where `branchId` echoes the branch the
  payload is restricted to (`null` for an unfiltered admin).

  - `leaderboard[]`: `{ rank, totalRanked, branchRank, branchTotal, userId, name,
    branchId, branchName, score, coursesCompleted, totalCoursesAssigned,
    completionRate }`, ordered by `totalPerformancePoints` desc then name. Tied
    scores share a rank (competition ranking, same arithmetic as
    `GET /me/stats`), so `rank` skips on: 1, 2, 2, 4. `totalRanked` is the size of
    the ranking `rank` comes from — global for an admin, the branch for a manager
    — and `branchRank`/`branchTotal` repeat the same arithmetic inside the
    learner's own branch. `score` is the 0–10000 points rounded,
    `completionRate` is `coursesCompleted / totalCoursesAssigned × 100` (0 when
    nothing assigned). Only learners with a `user_learning_stats` row appear.
  - `attention.lateOrOverdue[]`: `{ assignmentId, userId, name, phone, branchName,
    courseId, courseTitle, kind, dueDate, completedAt }` — **one row per course**
    that missed its due day, not one row per learner. `kind` is `OVERDUE` for a
    visible open (`NOT_STARTED`/`IN_PROGRESS`) assignment whose due day has fully
    passed, and `LATE` for a `COMPLETED` one finished after it (finishing during
    the due day is on time and never appears). `dueDate` is `YYYY-MM-DD`;
    `completedAt` is an ISO timestamp and null on an `OVERDUE` row. Sorted
    overdue-first, then oldest due day, then most recent completion.
  - `attention.lowPerformers[]`: `{ assignmentId, submissionId, userId, name,
    branchName, courseId, courseTitle, performanceRate, dueDate, completedAt }` —
    visible `COMPLETED` assignments whose `performance_rate` is below
    `lowThreshold`, worst first. `submissionId` is the `CourseSubmission` of the
    same user and course — matched on `(userId, courseId)` because a submission
    carries no assignment id — and is what the row's Review and Redo actions call.
    A completion always has a submission, so `null` only shows up on rows the
    rules cannot produce today; such a row is read-only. Review and Redo call
    admin-only submission endpoints, so a manager sees this list without those
    actions.
  - `branches[]`: `{ branchId, branchName, learnerCount, averageScore }` for
    every branch row, best average first. `learnerCount` counts learners of that
    branch with at least one completed course, and `averageScore` averages their
    `totalPerformancePoints`; both are `0`/`null` for a branch with no such
    learner.

  A learner with no stats row cannot be scored, so they are absent from the
  leaderboard and `branches`; their overdue and late courses still surface in
  `attention.lateOrOverdue`.

## Students — admin, and a manager's own branch

The two GETs are open to a manager; every write below stays administrator-only.

- `GET /students?search=&branchId=&jobId=&gender=&status=&page=&pageSize=` —
  directory of learner accounts (`role: STUDENT` or `MANAGER`; admins never
  appear). `search` matches name (case-insensitive) or phone. Each row:
  `{ id, name, phone, email, gender, status, role, branch, job, createdAt }`.
  A `MANAGER` caller gets only learners on their own branch — the service pins
  `branchId` to theirs, so the query cannot widen the roster.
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

An id that is not a student returns `404 STUDENT_NOT_FOUND`. A `MANAGER` gets the
same answer only for their own branch; anyone else's id is `404` as well.

### `PATCH /students/:id/role` — make a learner a manager, or undo it

```json
{ "role": "MANAGER" }
```

Switches a learner between `STUDENT` and `MANAGER`. Administrator accounts are
deliberately out of reach: they are appointed by the promote endpoint below and
this one cannot demote one, so a stray click cannot remove an admin. A manager
keeps learning exactly as a student does and gains the branch-scoped reads
described in *Students* and *Analytics*. → `200 { user }` with the directory
shape above. `404 STUDENT_NOT_FOUND` for an unknown id; `409 USER_IS_ADMIN` when
the target is an administrator; anything other than `STUDENT`/`MANAGER` is a
validation error.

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
account leaves every learner scope at once: the directory above, and the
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

### `PATCH /students/:id/inactivate` — deactivate an account

Admin-only, learner accounts only (`STUDENT`/`MANAGER`). Sets the account to
`INACTIVE` so the student can no longer sign in — the non-destructive
alternative to `DELETE /students/:id` for accounts with training history.
Assignments, submissions and learning-path links are left untouched, and
`PATCH /students/:id/activate` restores the account as it was. Inactivating an
already-inactive account returns `409 ACCOUNT_ALREADY_INACTIVE`. → `200 { student }`
with the directory shape above.

### `DELETE /students/:id` — remove a student and all their data

Hard-deletes a learner account **with** everything related to it: course
assignments, answered questions, course submissions, uploaded attachment files,
learning-path memberships, learning stats, performance logs, push subscriptions,
password-reset tokens and the originating signup request. Foreign keys cascade
for the rows; attachment bytes on disk are removed right after the commit
(best-effort, with the reconcile script as a backstop). Irreversible — any open
session dies on its next request because authorization re-reads the database.
Administrator accounts are never deletable through this route. → `204` empty body.

### `PATCH /students/:id/email` — set a student's email

Admin-only. Body `{ "email": "user@example.com" }`, trimmed and lower-cased
before it is stored. Only learner accounts (`STUDENT` or `MANAGER`) can be
changed this way — an administrator target returns `400 INVALID_ROLE`. → `200
{ id, name, email }` (unwrapped). `404 STUDENT_NOT_FOUND` for an unknown id; `409 EMAIL_IN_USE` when
another account already holds the address.

### `POST /students/:id/reset-password` — admin password reset

Admin-only, no token required. Body `{ "password": "…" }` (8–128 characters).
Sets a new bcrypt hash so the student can sign in immediately; unlike
`POST /auth/reset-password` nothing is emailed and the account is not activated.
Only learner accounts are eligible — resetting an administrator's password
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
| `STUDENT_NOT_FOUND` | 404 | No learner with that id — or, for a manager, none outside their branch |
| `ACCOUNT_ALREADY_ACTIVE` | 409 | Activate on an already-active account |
| `ACCOUNT_ALREADY_INACTIVE` | 409 | Inactivate on an already-inactive account |
| `USER_ALREADY_ADMIN` | 409 | Promote on an account that is already an admin |
| `USER_IS_ADMIN` | 409 | `PATCH /students/:id/role` targeting an administrator |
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
| `USER_NOT_FOUND` | 400 / 404 | Referenced user missing (assignment create, path assign); `GET /users/:id/profile` answers 404 for a non-learner or an out-of-branch id |
| `USER_NOT_ASSIGNABLE` | 400 | Assign target is not an active student or manager |
| `ASSIGNMENT_NOT_FOUND` | 404 | No such assignment (or not the caller's) |
| `ASSIGNMENT_ALREADY_EXISTS` | 409 | Student already holds a row for this course, any status |
| `COURSE_IN_LEARNING_PATH` | 409 | Course owned by a path; assign the path |
| `INVALID_STATUS_TRANSITION` | 409 | Disallowed assignment status change |
| `SCHEDULE_LOCKED` | 409 | Schedule edit after start |
| `ASSIGNMENT_NOT_STARTABLE` | 409 | Start on completed/cancelled |
| `ASSIGNMENT_NOT_IN_PROGRESS` | 409 | Submit, delete, answer or finish outside IN_PROGRESS |
| `COURSE_NOT_AVAILABLE` | 409 | Start on unpublished course |
| `SUBMISSION_NOT_FOUND` | 404 | No submission for this student/course |
| `SUBMISSION_ALREADY_REVIEWED` | 409 | Submit/delete after review |
| `VOICE_ALREADY_UPLOADED` | 409 | A second `VOICE` upload while the submission already holds one |
| `ATTACHMENT_NOT_FOUND` | 404 | Attachment not part of this submission (preview: not the caller's own file) |
| `ATTACHMENT_FILE_MISSING` | 404 | Attachment row points at a file that is gone from `UPLOAD_DIR` |
| `ATTACHMENT_TOO_LARGE` | 413 | Files exceed the 5 MB `MAX_SUBMISSION_BYTES` budget for the submission |
| `INVALID_ATTACHMENT_CONTENT` | 400 | Bytes are not a supported image/audio signature, or the wrong family for the part |
| `INTERNAL_ERROR` | 500 | Unexpected failure |
