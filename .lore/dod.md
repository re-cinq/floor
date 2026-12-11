# Definition of Done

> The agent files under the refused line folder are still read. `stock/code-review/agents/reviewer.md` becomes the agent `reviewer` of the collection, and can replace a shipped agent, though the line it belongs to is refused.
>
> **Expected:** an agent file whose line folder sits below a line folder is refused with the same reason as the line file.

**Strategy: `direct`** — `agentsOverlay` in `packages/pipeline/src/collection/agents.ts` is the existing seam that reads collection agent files from `input.files` and returns `{ agents, refused }`. Both `collectionOverlay` and Studio's `collectionView` delegate agent validation and refusal to it.

## Done when these pass

- [x] **refuses stock/code-review/agents/reviewer.md when stock holds a line, and leaves shipped reviewer untouched** — refuses a full agent definition under a nested line folder with `the folder stock holds a line, so it is not a group: move code-review out of it` and does not add or replace `reviewer`
  `packages/pipeline/src/collection/agents.acceptance.test.ts`

- [x] **refuses stock/code-review/agents/reviewer.extra.md when stock holds a line, and leaves shipped reviewer untouched** — refuses an `.extra.md` agent extension under a nested line folder with the same reason and does not extend `reviewer`
  `packages/pipeline/src/collection/agents.acceptance.test.ts`

- [x] **lets a valid folder define reviewer when an earlier-sorted nested line folder is refused** — refuses the nested agent file before claiming the agent name in `setBy`, so a valid folder later in path order still sets `reviewer`
  `packages/pipeline/src/collection/agents.acceptance.test.ts`

## Facets

- [x] Expose the agent file's line folder name alongside its group folder in `packages/pipeline/src/collection/paths.ts`
- [x] In `packages/pipeline/src/collection/agents.ts`, collect line folder paths from `input.files` and refuse any agent file whose group folder holds a line with `the folder ${group} holds a line, so it is not a group: move ${folder} out of it` before checking `setBy`
- [x] Add coverage in `packages/pipeline/src/collection/collection-groups.test.ts` for `collectionOverlay` refusing the nested agent file without replacing a shipped agent
- [ ] Add coverage in `packages/studio/src/backend/collection-view.test.ts` verifying Studio surfaces the refused agent file in `refused` and omits it from `agents`

## Out of scope

- Changing `lineLayoutOf` or the nested line folder refusal message format
- Changing `group-precedence.ts`, which already leaves files below a line folder unreplaced so they reach refusal checks
- Changing `agentFilesByName` in `packages/studio/src/backend/agent-views.ts` for unrefused duplicate agent paths
