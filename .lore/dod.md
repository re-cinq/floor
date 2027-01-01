# Definition of Done

> The agent path appends `failed` inline but has no named rule and no test showing `failed` accepted when unlisted.

**Strategy: `direct`** — `packages/assembly-lines/src/agent-verdict.ts` already provides the `readAgentVerdict` entry point and simply lacks the exported `agentOutcomes` rule and a test verifying `failed` is accepted without a malformed error when unlisted.

## Done when these pass

- [x] **appends failed when a station lists only success, and readAgentVerdict accepts failed without a malformed error** — `agentOutcomes(["success"])` returns `["success", "failed"]` and `readAgentVerdict` accepts bare and JSON `failed` markers without setting `error`
  `packages/assembly-lines/src/agent-verdict.acceptance.test.ts`

- [x] **keeps outcomes unchanged without duplicating failed when the station already lists failed** — `agentOutcomes(["success", "failed"])` returns `["success", "failed"]`
  `packages/assembly-lines/src/agent-verdict.acceptance.test.ts`

## Facets

- [x] Export `agentOutcomes(outcomes: readonly string[]): string[]` from `packages/assembly-lines/src/agent-verdict.ts` returning `outcomes` plus `"failed"` when unlisted.
- [x] Replace the inline `[...outcomes, "failed"]` in `readAgentVerdict` with `agentOutcomes(outcomes)`.
- [x] Extend `packages/assembly-lines/src/agent-verdict.test.ts` if desired to assert no malformed `error` when a station lists only `success` and the agent reports `failed`.

## Out of scope

- Changing `outcomeRefusalOf` in `packages/assembly-lines/src/outcome-refusal.ts` or `reportRefusalOf` in `packages/assembly-lines/src/report-check.ts`.
- Changing `REVIEW_RESULT:` verdict handling when `success` or `changes_requested` is unlisted.
