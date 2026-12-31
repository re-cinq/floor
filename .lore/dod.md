# Definition of Done

> The host renderer `renderPrompt` matches `{NAME}` inside `${NAME}`, so a parameter of that name would be substituted behind the `$`; the spec says `${NAME}` reaches the agent as written.

**Strategy: `direct`** — `renderPrompt` in `packages/agent-runner/src/render-prompt.ts` is already an exported pure entry point called by both `LocalCliLauncher` and Studio's `runPreview`, so the acceptance tests call `renderPrompt` directly.

## Done when these pass

- [ ] **never fills ${run_id} when parameters supply run_id, returning it as written** — `renderPrompt("${run_id}", { run_id: "r1" })` returns `"${run_id}"` unchanged rather than substituting behind `$`
  `packages/agent-runner/src/render-prompt.acceptance.test.ts`

- [ ] **fills {run_id} while leaving ${run_id} and unknown placeholders as written** — `renderPrompt("{run_id} ${run_id} {unknown}", { run_id: "r1" })` substitutes `{run_id}` to `"r1"` while preserving both `${run_id}` and the unknown `{unknown}`
  `packages/agent-runner/src/render-prompt.acceptance.test.ts`

## Facets

- [x] Update `renderPrompt` in `packages/agent-runner/src/render-prompt.ts` to skip a `{name}` match immediately preceded by `$`, returning the matched token unchanged
- [x] Run `packages/agent-runner/src/render-prompt.acceptance.test.ts` and `packages/agent-runner/src/render-prompt.test.ts` (and `packages/agent-runner` / `packages/studio` tests after building `@re-cinq/floor-assembly-lines` and `@floor/agent-runner` in CI/dev) to verify green

## Out of scope

- Changing `placeholderPattern` (`packages/assembly-lines/src/placeholder-pattern.ts`) or non-rendering consumers (`placeholderNames`, `promptPieces`)
- Changing the pod renderer in `ai-agent-subsystem`, which lives outside this repository
- Modifying `specs/placeholders/spec.md`, whose statement hashes are checked by `spec-proof links` against `specs/placeholders/filling.maude`
