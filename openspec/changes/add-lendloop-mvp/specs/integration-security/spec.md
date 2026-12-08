# Spec Delta

## Purpose

Makes every machine-to-machine call between LendLoop and its automation service authentic, tamper-evident and resistant to replay, and keeps the secrets behind them out of code and exported workflows.

## ADDED Requirements

### Requirement: HMAC request signing
Every request in either direction between the backend and the automation service SHALL carry two headers:
- `X-LendLoop-Timestamp`: Unix seconds
- `X-LendLoop-Signature`: `sha256=` followed by the lowercase hex HMAC-SHA256 of `<timestamp>.<HTTP method>.<URL path>.<raw body>`

The body is the empty string for GET requests.

#### Scenario: Correctly signed request accepted
- **WHEN** a request arrives whose signature matches the canonical string under the shared secret, and whose timestamp is current
- **THEN** it is processed

#### Scenario: Tampered body rejected
- **WHEN** a single byte of the body changes after signing
- **THEN** the receiver responds 401 and has no side effects

#### Scenario: Endpoint substitution rejected
- **WHEN** a request validly signed for one path is sent to a different path
- **THEN** the receiver responds 401

### Requirement: Replay window
A receiver SHALL reject with 401 any request whose timestamp is more than 300 seconds from its own clock, in either direction, or whose timestamp or signature header is missing or malformed.

#### Scenario: Stale request
- **WHEN** a correctly signed request arrives with a timestamp 301 seconds old
- **THEN** it is rejected with 401

#### Scenario: Missing headers
- **WHEN** a request arrives without the signature header
- **THEN** it is rejected with 401

### Requirement: Constant-time verification
Signature comparison SHALL be constant-time with respect to the content of the provided signature.

#### Scenario: Comparison method
- **WHEN** the verification code is reviewed or tested
- **THEN** it compares signatures with a constant-time equality routine, not short-circuit string equality

### Requirement: Per-direction secrets
The backend→automation direction and the automation→backend direction SHALL use different shared secrets, so that leaking one secret doesn't let an attacker forge calls in the other direction.

#### Scenario: Wrong-direction secret
- **WHEN** an automation→backend request is signed with the backend→automation secret
- **THEN** the backend rejects it with 401

### Requirement: Idempotency key on write requests
Every POST from the automation service to the backend SHALL include an `X-Idempotency-Key` header equal to the body's `idempotencyKey`. Requests where they differ, or where the key is missing, SHALL be rejected with 400.

#### Scenario: Mismatched key
- **WHEN** the header key differs from the body key
- **THEN** the request is rejected with 400 and nothing is written

### Requirement: Secrets are never committed
Secrets SHALL be supplied only through environment variables or the automation service's credential store. This covers the HMAC secrets, the identity-provider keys and webhook secret, the automation service's encryption key, and SMTP credentials. The repository, including exported workflow files, MUST contain no secret values. A secret-scanning check SHALL run on every change.

#### Scenario: Exported workflow is clean
- **WHEN** the exported workflow JSON files are scanned
- **THEN** they contain only references to environment variables or credentials, never a secret value

#### Scenario: Secret scan in CI
- **WHEN** a change adds a string that matches a secret pattern
- **THEN** the CI secret scan fails

### Requirement: Web security headers
Every web page SHALL be served with these headers:
- a Content-Security-Policy that allows only the app's own origin and the required identity, backend and asset origins
- `frame-ancestors 'none'`
- `X-Content-Type-Options: nosniff`
- a strict Referrer-Policy
- HSTS in production

#### Scenario: Headers present
- **WHEN** any page is requested
- **THEN** the response includes the CSP, `X-Content-Type-Options` and Referrer-Policy headers, with `frame-ancestors 'none'`
