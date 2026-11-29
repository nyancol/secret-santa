# Spec: User Feedback

## Purpose

Authenticated in-app feedback that files a GitHub issue from the bug/feature templates via a server-side GitHub App call.

## ADDED Requirements

### Requirement: Authenticated footer feedback entry

The UI SHALL offer a Feedback entry in the footer only when authenticated and SHALL hide it for anonymous visitors.

#### Scenario: Authenticated user sees feedback entry

- **WHEN** `GET /api/auth/me` returns 200 and the footer renders
- **THEN** a Feedback control is visible and keyboard-focusable.

#### Scenario: Anonymous visitor sees no feedback entry

- **WHEN** `GET /api/auth/me` returns 401
- **THEN** no Feedback control is rendered in the footer.

### Requirement: Bug/Idea form with length caps

The dialog SHALL offer a Bug/Idea toggle with template-mapped fields and SHALL enforce title max 140 chars and each body field max 1000 chars on client and server.

#### Scenario: Bug fields shown

- **WHEN** the user selects Bug
- **THEN** the form shows title plus observed, expected, and repro fields.

#### Scenario: Idea fields shown

- **WHEN** the user selects Idea
- **THEN** the form shows title plus problem and done fields.

#### Scenario: Overlong title rejected

- **WHEN** the user submits a title longer than 140 chars
- **THEN** the UI blocks inline and the API responds 422 `validation_error` if called directly.

#### Scenario: Overlong body field rejected

- **WHEN** any body field exceeds 1000 chars
- **THEN** the UI blocks inline and the API responds 422 `validation_error` if called directly.

### Requirement: Session-gated feedback endpoint

`POST /api/v1/feedback` SHALL require a valid session cookie and SHALL return 401 `unauthorized` without contacting GitHub when unauthenticated.

#### Scenario: Unauthenticated POST rejected

- **WHEN** a client without a session calls `POST /api/v1/feedback`
- **THEN** the response is 401 with `{error: "unauthorized"}`.

### Requirement: Per-user rate limit

The endpoint SHALL rate-limit feedback creation per authenticated user to a small budget (5–10 creations per minute) and SHALL return 429 `rate_limited` when exceeded.

#### Scenario: Budget exceeded

- **WHEN** an authenticated user exceeds the per-minute feedback budget
- **THEN** the response is 429 and no GitHub issue is created.

### Requirement: GitHub App issue creation per request

The backend SHALL mint a GitHub App installation token per request and SHALL create one issue in the configured repo with the matching template mapping, labels, and reporter context.

#### Scenario: Bug creates labeled issue

- **WHEN** an authenticated Bug report passes validation and rate limits
- **THEN** one issue is created with title `[bug] <title>`, body sections Observed/Expected/Repro plus reporter displayName and app version, and labels `bug` + `needs-discussion`.

#### Scenario: Idea creates labeled issue

- **WHEN** an authenticated Idea passes validation and rate limits
- **THEN** one issue is created with title `[feat] <title>`, body sections Problem/Done plus reporter context, and labels `enhancement` + `needs-discussion`.

#### Scenario: Success returns issue reference

- **WHEN** GitHub creation succeeds
- **THEN** the API returns 201 with the issue number and URL and the UI shows a localized success with a link.

### Requirement: Immediate localized failure, no leak

Failures SHALL surface immediately in the active locale with no queueing, and 5xx SHALL collapse to `internal_error` without leaking GitHub details.

#### Scenario: GitHub outage shows immediate error

- **WHEN** the GitHub API call fails or times out
- **THEN** the API returns a 4xx/5xx error code payload and the UI renders the translated `feedback.*` error immediately.

#### Scenario: GitHub error details are not leaked

- **WHEN** the GitHub API returns an error payload
- **THEN** the API response contains only the stable `{error, details?}` shape with no token, key, or upstream body content.
