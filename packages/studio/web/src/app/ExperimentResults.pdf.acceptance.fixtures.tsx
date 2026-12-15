import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { JSDOM } from "jsdom";
import { preprocessCSS, resolveConfig } from "vite";
import type { CellResult, ExperimentResults as Results } from "@protocol";
import Breadcrumbs from "./Breadcrumbs";
import ExperimentResults from "./ExperimentResults";
import { EMPTY_COLLECTION, armSummaryOf, doneCellOf, errorCellOf, resultsOf, studioOf } from "./ExperimentResults.charts.acceptance.fixtures";
import InspectorTabs from "./InspectorTabs";
import Sidebar from "./Sidebar";
import experimentStyles from "./experiment.module.css";
import shellStyles from "./shell.module.css";

export const SHA_PREFIX_LENGTH = 12;
export const CHART_COUNT = 5;
export const SIXTY_CELLS = 60;
export const TWENTY_TASKS = 20;
export const WEIGHT_QUALITY = 7;
export const WEIGHT_COST = 3;
export const WEIGHT_TIME = 5;
export const DONE_CELL_COUNT = 3;
export const ERROR_COUNT = 1;

export const START_SHA_ONE = "a1b2c3d4e5f60000111122223333444455556666";
export const REF_SHA_ONE = "f6e5d4c3b2a19999888877776666555544443333";
export const START_SHA_TWO = "1234567890ab0000111122223333444455556666";

const STYLE_RULE = 1;
const MEDIA_RULE = 4;

export interface ParsedRule {
  selector: string;
  display: string;
  breakInside: string;
}

export interface ParsedStylesheets {
  screen: ParsedRule[];
  print: ParsedRule[];
}

export function reportHeaderScenario() {
  const cells: CellResult[] = [
    withFingerprint(doneCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, costUsd: 0.05, wallMs: 2000 }), { cliVersion: "2.1.0", startSha: START_SHA_ONE }),
    withFingerprint(doneCellOf({ task: "t-2", arm: "claude-haiku-5-5", replicate: 1, costUsd: 0.05, wallMs: 2000 }), { cliVersion: "2.1.1", startSha: START_SHA_TWO }),
    withFingerprint(doneCellOf({ task: "t-1", arm: "gpt-6", replicate: 1, costUsd: 0.2, wallMs: 4000 }), { effort: "high", cliVersion: "0.9.3", startSha: START_SHA_ONE }),
    withFingerprint(errorCellOf({ task: "t-2", arm: "gpt-6", replicate: 1, wallMs: 1000 }), { effort: "high", cliVersion: "0.9.3", startSha: START_SHA_TWO }),
  ];
  const arms = [
    armSummaryOf({ arm: "claude-haiku-5-5", cells: 2, errors: 0, working: 2, quality: 1, costUsd: 0.05, wallMs: 2000, costPerWorking: 0.05, few: false, score: 0.9, rank: 1 }),
    armSummaryOf({ arm: "gpt-6", cells: 1, errors: 1, working: 1, quality: 1, costUsd: 0.2, wallMs: 4000, costPerWorking: 0.2, few: true, score: 0.5, rank: 2 }),
  ];
  const versions = [
    { version: "v2", cells: 1, latest_at: "2026-12-13T00:00:00.000Z" },
    { version: "v1", cells: 4, latest_at: "2026-12-12T00:00:00.000Z" },
  ];
  const summary = { version: "v1", weights: { quality: WEIGHT_QUALITY, cost: WEIGHT_COST, time: WEIGHT_TIME }, arms, judge_cost_usd: 0 };
  const olderResults: Results = { current: "v2", shown: "v1", versions, cells, judge_cost_usd: 0, summary };
  const currentResults: Results = { current: "v1", shown: "v1", versions: [versions[1]], cells, judge_cost_usd: 0, summary };
  const experiment = {
    id: "alpha",
    line: "flow",
    station: "work",
    arms: [{ model: "claude-haiku-5-5" }, { model: "gpt-6", effort: "high" }],
    tasks: [
      { id: "t-1", start_sha: START_SHA_ONE, reference_sha: REF_SHA_ONE },
      { id: "t-2", start_sha: START_SHA_TWO },
    ],
  };

  return { experiment, olderResults, currentResults };
}

function withFingerprint(cell: CellResult, patch: { effort?: string; cliVersion: string; startSha: string }): CellResult {
  return {
    ...cell,
    fingerprint: {
      ...cell.fingerprint,
      cli_version: patch.cliVersion,
      start_sha: patch.startSha,
      ...(patch.effort === undefined ? {} : { effort: patch.effort }),
    },
  };
}

export async function renderShellWithOpenedCell() {
  const studio = openedCellStudio();
  const view = render(
    <div className={shellStyles.shell}>
      <Sidebar
        collection={EMPTY_COLLECTION} connection={{ status: "open" }} selectedLineId="flow"
        hrefOf={(lineId) => `#line=${lineId}`} inProgress={{}} scheme={{ pref: "light", onChoose: () => undefined }}
        experiments={{ experiments: [], reload: () => undefined }} selectedExperimentId="alpha"
      />
      <main className={shellStyles.main}>
        <div className={shellStyles.topBar}><Breadcrumbs crumbs={[{ label: "Collection", selection: {} }, { label: "alpha" }]} /></div>
        <section className={experimentStyles.experiment}>
          <h2>alpha</h2>
          <InspectorTabs
            tabs={["Edit", "Plan", "Results"]}
            tabChoice={{ tab: "Results", choose: () => undefined }}
            panels={{ Results: <ExperimentResults studio={studio} experimentId="alpha" stamp={{ collection: EMPTY_COLLECTION, saves: 0, cells: undefined }} /> }}
          />
        </section>
      </main>
    </div>,
  );

  await screen.findByText("Weights: quality 6, cost 2, time 2");
  await userEvent.click(within(findCellsTable(view.container)).getByRole("button", { name: "t-1" }));

  return view;
}

function openedCellStudio() {
  const cells: CellResult[] = [
    { ...doneCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, costUsd: 0.1, wallMs: 5000 }), judge: { model: "claude-opus-5-5", error: "judge failed" } },
  ];
  const arms = [armSummaryOf({ arm: "claude-haiku-5-5", cells: 1, errors: 0, working: 1, quality: 1, costUsd: 0.1, wallMs: 5000, costPerWorking: 0.1, few: true, score: 1, rank: 1 })];
  const results = resultsOf([{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }], cells, arms);
  const experiment = { id: "alpha", line: "flow", station: "work", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1", start_sha: START_SHA_ONE }] };

  return Object.assign(studioOf(results, experiment), { experimentProduced: () => Promise.resolve({ files: [{ path: "draft.md", found: true, text: "# Retry notes" }] }) });
}

export function findRankingTable(container: HTMLElement): HTMLElement {
  const table = Array.from(container.querySelectorAll("table")).find((candidate) => candidate.textContent.includes("Cost per working result"));

  if (!table) throw new Error("Ranking table not found");

  return table;
}

export function findCellsTable(container: HTMLElement): HTMLElement {
  const table = Array.from(container.querySelectorAll("table")).find((candidate) => candidate.textContent.includes("Replicate"));

  if (!table) throw new Error("Cells table not found");

  return table;
}

export function tablesBeforeRanking(container: HTMLElement): HTMLElement[] {
  const ranking = findRankingTable(container);

  return Array.from(container.querySelectorAll("table")).filter((table) => table !== ranking && precedes(table, ranking));
}

export function findReportHeader(container: HTMLElement): HTMLElement {
  const ranking = findRankingTable(container);
  const candidates = Array.from(container.querySelectorAll("*")).filter((element): element is HTMLElement => {
    if (element.contains(ranking)) return false;
    const text = element.textContent;

    return text.includes("alpha") && text.includes("flow") && text.includes("work") && text.includes("v1");
  });
  const deepest = candidates.at(-1);

  if (!deepest) throw new Error("ReportHeader element not found");

  return deepest;
}

export function precedes(first: Element, second: Element): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

export async function loadBuiltStylesheets(): Promise<ParsedStylesheets> {
  const viteConfigFile = resolve(__dirname, "../../vite.config.ts");
  const config = await resolveConfig({ configFile: viteConfigFile }, "build");
  const unhashed = experimentStyles.experiment === "experiment";
  const paths = [
    resolve(__dirname, "../theme/base.css"),
    resolve(__dirname, "./shell.module.css"),
    resolve(__dirname, "./experiment.module.css"),
  ];
  const screen: ParsedRule[] = [];
  const print: ParsedRule[] = [];

  for (const cssPath of paths) {
    const preprocessed = await preprocessCSS(readFileSync(cssPath, "utf8"), cssPath, config);
    const code = unhashed ? restoreModuleClassNames(preprocessed.code, preprocessed.modules ?? {}) : preprocessed.code;
    const parsed = parseCssRules(code);

    screen.push(...parsed.screen);
    print.push(...parsed.print);
  }

  return { screen, print };
}

function restoreModuleClassNames(code: string, modules: Record<string, string>): string {
  const pairs = Object.entries(modules)
    .map(([original, scoped]) => [original, scoped.split(/\s+/)[0] ?? scoped] as const)
    .filter(([, scoped]) => scoped.length > 0)
    .sort((first, second) => second[1].length - first[1].length);

  return pairs.reduce((css, [original, scoped]) => css.split(scoped).join(original), code);
}

function parseCssRules(css: string): ParsedStylesheets {
  const dom = new JSDOM(`<style>${css}</style>`);
  const { styleSheets } = dom.window.document;
  const rules = Array.from(styleSheets[0].cssRules);
  const screen = rules.filter((rule) => rule.type === STYLE_RULE).map((rule) => toParsedRule(rule as CSSStyleRule));
  const print = rules.flatMap(printRulesFromMedia);

  return { screen, print };
}

function printRulesFromMedia(rule: CSSRule): ParsedRule[] {
  if (rule.type !== MEDIA_RULE) return [];
  const mediaRule = rule as CSSMediaRule;

  if (!/\bprint\b/i.test(mediaRule.media.mediaText)) return [];

  return Array.from(mediaRule.cssRules)
    .filter((nested) => nested.type === STYLE_RULE)
    .map((nested) => toParsedRule(nested as CSSStyleRule));
}

function toParsedRule(rule: CSSStyleRule): ParsedRule {
  return {
    selector: rule.selectorText,
    display: rule.style.display,
    breakInside: rule.style.getPropertyValue("break-inside"),
  };
}

export function isHiddenInRules(element: Element, boundary: Element, rules: ParsedRule[]): boolean {
  for (let current: Element | null = element; current && current !== boundary; current = current.parentElement) {
    if (lastDisplayOf(current, rules) === "none") return true;
  }

  return false;
}

export function isHiddenInPrint(element: Element, boundary: Element, sheets: ParsedStylesheets): boolean {
  return isHiddenInRules(element, boundary, [...sheets.screen, ...sheets.print]);
}

export function isShownInPrint(element: Element, sheets: ParsedStylesheets): boolean {
  const lastPrint = lastDisplayOf(element, sheets.print);

  return lastPrint !== undefined && lastPrint !== "none";
}

export function chartAvoidsBreak(svg: Element, printRules: ParsedRule[]): boolean {
  const section = svg.closest("section");

  return hasPrintBreakAvoid(svg, printRules) || (section !== null && hasPrintBreakAvoid(section, printRules));
}

export function hasPrintBreakAvoid(element: Element, printRules: ParsedRule[]): boolean {
  return printRules.some((rule) => rule.breakInside === "avoid" && matchesSelector(element, rule.selector));
}

export function hasPrintDisplay(element: Element, printRules: ParsedRule[], expectedDisplay: string): boolean {
  return lastDisplayOf(element, printRules) === expectedDisplay;
}

export function hasQuietStyle(button: HTMLElement): boolean {
  return experimentStyles.quiet !== "" && button.classList.contains(experimentStyles.quiet);
}

function lastDisplayOf(element: Element, rules: ParsedRule[]): string | undefined {
  return rules
    .filter((rule) => rule.display !== "" && matchesSelector(element, rule.selector))
    .map((rule) => rule.display)
    .at(-1);
}

function matchesSelector(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}
