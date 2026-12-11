# Definition of Done

> Today a single-station run in Studio always uses the `model` in the agent file, and no run can set an effort. After this ticket a run can name a different model and an effort, without touching the agent file.

**Strategy: `direct`** — Clean seams already exist at `agentCommand` (`packages/agent-runner/src/agent-command.ts`), the protocol schemas (`packages/studio/src/protocol.ts`), `previewOf` / `startAgentRun` / `runFilesIn` (`packages/studio/src/backend/`), and `RunPanel` (`packages/studio/web/src/app/RunPanel.tsx`).

Note on red-bar execution in this pod: `agent-command.acceptance.test.ts`, `protocol.acceptance.test.ts`, and `RunPanel.acceptance.test.tsx` ran in this pod and fail for the missing behaviour. `run-requests.acceptance.test.ts` imports cross-package workspace dependencies whose `dist/` artifacts require `npm run build`, so its red bar is CI's to show in the `test @re-cinq/floor-studio` jobs (`test @re-cinq/floor-studio 1/3`, `2/3`, `3/3` in `.github/workflows/ci.yml`).

## Done when these pass

- [x] **claude and codex effort flags** — `agentCommand` emits `--effort <level>` right after `--model <model>` for claude, `-c model_reasoning_effort=<level>` right after `--model <model>` for codex, and omits them when unset
  `packages/agent-runner/src/agent-command.acceptance.test.ts`

- [x] **protocol model and effort validation** — `runPreviewRequest` and `runStartRequest` accept optional `model` and `effort` (`"low" | "medium" | "high"`) and reject `effort: "max"` on the `effort` field
  `packages/studio/src/protocol.acceptance.test.ts`

- [x] **RunPanel Model and Effort fields** — `RunPanel` renders an empty `Model` textbox (placeholder set to the agent file's model) and an `Effort` select (`Default`, `low`, `medium`, `high`), omitting unset defaults and forwarding filled values on `run.preview` and `run.start`
  `packages/studio/web/src/app/RunPanel.acceptance.test.tsx`

- [x] **single-station run override end-to-end** — `run.preview` and `run.start` override model and vendor, enforce the gemini-with-effort and unsupported-vendor blockers, fall back on empty `model: ""`, record `model` and optional `effort` in `.floor-studio/runs/<run>.json`, and leave the agent file bytes unchanged
  `packages/studio/src/backend/run-requests.acceptance.test.ts`

## Facets

- [x] Add `effort?: "low" | "medium" | "high"` to `AgentCommandSettings` and emit `--effort <level>` (claude) or `-c model_reasoning_effort=<level>` (codex) right after `--model <model>`
- [x] Add `model: z.string().optional()` and `effort: z.enum(["low", "medium", "high"]).optional()` to `runPreviewRequest` and `runStartRequest` in `packages/studio/src/protocol.ts`
- [x] Resolve the effective model (non-empty request `model` over `settings.model`) and `effort` in `previewOf` / `runPreview`, adding the blocker `gemini takes no effort; clear Effort to run <model>` when vendor is `gemini` and `effort` is set
- [x] Extend `RunTranscript` and `writeRun` / `startAgentRun` to persist `model` and optional `effort` in `.floor-studio/runs/<run>.json` without mutating the agent file
- [x] Add the `Model` textbox (placeholder = agent file model) and `Effort` select (`Default`, `low`, `medium`, `high`) to `RunPanel.tsx` and wire them into `RunFields`
- [x] Update `packages/studio/README.md`, `website/src/content/docs/reference/studio.md`, and step 3 of "Running on this machine" in `docs/experiments.md`

## Out of scope

- Experiment runner (`experiments/<id>/`), cells, scoring, judge, charts, and reports
- Cluster model catalog and cluster-side overrides
- Removing the page-level `Not built yet` mark from `docs/experiments.md`
