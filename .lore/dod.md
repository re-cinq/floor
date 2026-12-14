# Definition of Done

> After this ticket the Results tab shows the ranking as pictures: which arm gives the most quality for the money and the time, how steady each arm is, and where each task went wrong.

**Strategy: `direct`** — `ExperimentResults` already fetches `experiment.results` (including `Summary` and `cells`) and `experiment.read` (for `experiment.arms` in file order) and renders `RankingTable`; the charts mount directly beneath it in the Results tab.

## Done when these pass

- [ ] **draws all five charts below Ranking with log cost, unpriced exclusion, rank-ordered score parts, done-only spread dots, task counts, labels, and file-order CSS colours** — pins log-scaled Quality against cost, Quality against time, rank-ordered Score by part, done-only Spread across replicates strips, `2/3` and `1 error` in Results per task, `Not drawn, unpriced: <arms>`, `role="img"` / `aria-label` / `<title>`, and matching `--chart-*` CSS variables in file order
  `packages/studio/web/src/app/ExperimentResults.charts.acceptance.test.tsx`

- [ ] **renders no svg and throws nothing when there are no done cells** — pins zero `<svg>` elements on both empty results (`No results yet`) and error-only cells
  `packages/studio/web/src/app/ExperimentResults.charts.acceptance.test.tsx`

- [ ] **renders all five charts with valid SVG coordinates when there is one priced done cell** — pins single-cell 10% domain widening so all five charts render with finite coordinates
  `packages/studio/web/src/app/ExperimentResults.charts.acceptance.test.tsx`

- [ ] **replaces both cost charts with No arm has a cost yet when every arm is unpriced** — pins replacing Quality against cost and the Spread cost strip with `No arm has a cost yet` while keeping time, score, and task charts
  `packages/studio/web/src/app/ExperimentResults.charts.acceptance.test.tsx`

## Facets

- [x] Implement `packages/studio/web/src/app/experiment-charts/chart-scale.ts` (`scale`, `extent` with 10% single-value widening, `ticks`, `separateLabels`) with pure unit tests
- [x] Assign Studio `--chart-*` CSS variables to arms in `experiment.arms` file order and show the arm's colour swatch in `RankingTable`
- [x] Quality against cost and time charts (`QualityChart`, mounted below Ranking when a done cell exists)
- [x] Score by part (`ScoreChart`, stacked bars in rank order)
- [ ] Spread across replicates (time strip, cost strip, all-unpriced notice, unpriced line)
- [ ] Results per task grid (`working/cells`, `N error`)
- [ ] Build the five inline SVG chart components under `packages/studio/web/src/app/experiment-charts/` with `role="img"`, `aria-label`, labelled axes, and mark `<title>`s
- [ ] Mount the charts under `RankingTable` in `ExperimentResults.tsx`, handling no done cells, single done cell, unpriced exclusions, and all-unpriced replacement
- [ ] Update `packages/studio/README.md` and `docs/experiments.md` to move Charts out of the unbuilt text

## Out of scope

- Unit tests asserting `loop-bench`'s external `site/js/plot.js` example inputs directly (`re-cinq/loop-bench` is not in this workspace; `chart-scale.ts` gets its unit tests in the implementation round)
- Export PDF / print stylesheet
