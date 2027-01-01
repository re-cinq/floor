# Definition of Done

> Answer 502 when the git credential provider is unreachable or times out

**Strategy: `direct`** — `POST /station-runs/{id}/git-credential` already routes through `gitCredential` in `apps/api/src/routes/git-credential.ts` to `askProvider` and returns `badGateway` on null, so real HTTP failures against `buildServer` exercise the missing catch path directly.

## Done when these pass

- [x] **answers 502 naming the repository when the git credential provider is unreachable** — `POST /station-runs/{id}/git-credential` returns `502 Bad Gateway` naming `re-cinq/floor` instead of `500` when the configured provider port refuses connections.
  `apps/api/src/routes/git-credential-provider-failure.acceptance.test.ts`

- [x] **answers 502 naming the repository when the git credential provider drops the connection** — `POST /station-runs/{id}/git-credential` returns `502 Bad Gateway` naming `re-cinq/floor` instead of `500` when the provider accepts the request and destroys the socket without answering.
  `apps/api/src/routes/git-credential-provider-failure.acceptance.test.ts`

## Facets

- [x] Wrap the `askProvider` call in `apps/api/src/routes/git-credential.ts` (`gitCredential`) in `try/catch` so any thrown fetch error (network failure or `AbortSignal.timeout`) returns `badGateway` naming the repository.
- [x] Verify the new acceptance tests and existing `apps/api/src/routes/git-credential.test.ts` (refusing provider 502 and live visit credential) pass in CI.

## Out of scope

- Changing `REQUEST_TIMEOUT_MS` (20 s) in `apps/api/src/git-provider.ts` or adding a timeout setting to `Config`; because `re-lint/no-test-timeout-override` enforces Vitest's 5 s test limit and fake timers do not advance `AbortSignal.timeout`, the 20 s timeout shares the same `try/catch` around `askProvider`.
- Ended-run 409 handling (already implemented and validated in `apps/api/src/routes/git-credential-run-ended.test.ts`).
