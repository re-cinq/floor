// An experiment as `experiments/<id>/experiment.json` spells it, and the cells it expands to: one task, one arm and one replicate each.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";
import { z } from "zod";

const QUALITY_WEIGHT = 6;
const SUCCESS_SHARE = 0.7;
const JUDGE_SHARE = 0.3;

const DEFAULT_WEIGHTS = { quality: QUALITY_WEIGHT, cost: 2, time: 2 };
const DEFAULT_SHARES = { success: SUCCESS_SHARE, judge: JUDGE_SHARE };

const rankingSchema = z.strictObject({
  weights: z.strictObject({ quality: z.number().default(DEFAULT_WEIGHTS.quality), cost: z.number().default(DEFAULT_WEIGHTS.cost), time: z.number().default(DEFAULT_WEIGHTS.time) }).default(DEFAULT_WEIGHTS),
  quality: z.strictObject({ success: z.number().default(DEFAULT_SHARES.success), judge: z.number().default(DEFAULT_SHARES.judge) }).default(DEFAULT_SHARES),
});

/** The experiment's ranking weights and quality shares, each part it left out at its default. */
export function rankingOf({ ranking }: Pick<Experiment, "ranking">): { weights: typeof DEFAULT_WEIGHTS; quality: typeof DEFAULT_SHARES } {
  return { weights: { ...DEFAULT_WEIGHTS, ...ranking?.weights }, quality: { ...DEFAULT_SHARES, ...ranking?.quality } };
}

export const experimentSchema = z.strictObject({
  id: z.string().min(1),
  line: z.string().min(1),
  station: z.string().min(1),
  runs_on: z.union([z.literal("local"), z.strictObject({ floor: z.string().min(1), cluster: z.string().min(1) })]),
  subject: z.strictObject({
    repo: z.string().min(1),
    setup: z.string().optional(),
    acceptance_command: z.string().optional(),
    checks: z.array(z.strictObject({ name: z.string(), command: z.string(), timeout_minutes: z.number().optional() })).default([]),
  }),
  tasks: z.array(
    z.strictObject({
      id: z.string().min(1),
      start_sha: z.string().min(1),
      needs: z.record(z.string(), z.record(z.string(), z.string())),
      reference_sha: z.string().optional(),
      acceptance: z.array(z.string()).optional(),
      expected_outcome: z.string().optional(),
    }),
  ),
  arms: z.array(z.strictObject({ model: z.string().min(1), effort: z.string().optional() })),
  replicates: z.number(),
  parallel: z.number(),
  budget_usd: z.number(),
  judge: z.strictObject({ model: z.string().min(1), effort: z.string().optional() }).optional(),
  ranking: rankingSchema.optional(),
});

/** The experiment file as read: `ranking` keeps each part it may leave out, `rankingOf` fills its defaults. */
export type Experiment = Omit<z.infer<typeof experimentSchema>, "ranking"> & { ranking?: z.input<typeof rankingSchema> };

export interface Cell {
  task: string;
  /** The arm's `armKeyOf`. */
  arm: string;
  replicate: number;
}

/** The arm's model, followed by `-<effort>` when it has one. */
export function armKeyOf({ model, effort }: Experiment["arms"][number]): string {
  return effort ? `${model}-${effort}` : model;
}

export function cellsOf(experiment: Experiment): Cell[] {
  const arms = experiment.arms.map(armKeyOf);
  const replicates = Array.from(new Array(Math.max(0, experiment.replicates)).keys(), (index) => index + 1);

  return experiment.tasks.flatMap((task) => arms.flatMap((arm) => replicates.map((replicate) => ({ task: task.id, arm, replicate }))));
}

/** The cells in the order they run: by replicate, then task, then arm, each in file order. */
export function runOrderOf(experiment: Experiment): Cell[] {
  const arms = experiment.arms.map(armKeyOf);
  const replicates = Array.from(new Array(Math.max(0, experiment.replicates)).keys(), (index) => index + 1);

  return replicates.flatMap((replicate) => experiment.tasks.flatMap((task) => arms.map((arm) => ({ task: task.id, arm, replicate }))));
}

/** What git must not keep from an experiment folder: the bulky files each cell leaves behind. */
export const EXPERIMENT_GITIGNORE = "transcript.jsonl\ndiff.patch\n";

export interface Plan {
  id: string;
  count: number;
  cells: Cell[];
  /** `waves` is how many rounds of `parallel` cells it takes; `maxCostUsd` is the budget cap. */
  estimate: { waves: number; maxCostUsd: number; unpriced: string[]; costUsd?: number; noEstimate?: string[] };
}

/** A finished cell of the pack: the model and effort of its arm, and what it cost. */
export interface EarlierCell {
  model: string;
  effort?: string;
  costUsd: number;
}

/** `priced` holds the models some agent gives a price; the arms' other models come back as `estimate.unpriced`. */
export function planOf(experiment: Experiment, priced: ReadonlySet<string> = new Set(), earlier?: readonly EarlierCell[]): Plan {
  const cells = cellsOf(experiment);
  const unpriced = [...new Set(experiment.arms.map(({ model }) => model))].filter((model) => !priced.has(model));

  return {
    id: experiment.id,
    count: cells.length,
    cells,
    estimate: {
      waves: Math.ceil(cells.length / Math.max(1, experiment.parallel)),
      maxCostUsd: experiment.budget_usd,
      unpriced,
      ...(earlier && costEstimateOf(experiment, earlier)),
    },
  };
}

/** For each arm, the mean cost of the earlier cells with its model and effort, times its cells; `costUsd` is left out when no arm has one. */
function costEstimateOf(experiment: Experiment, earlier: readonly EarlierCell[]): { costUsd?: number; noEstimate: string[] } {
  const cellsPerArm = experiment.tasks.length * Math.max(0, experiment.replicates);
  const means = experiment.arms.map((arm) => {
    const costs = earlier.filter((cell) => cell.model === arm.model && cell.effort === arm.effort).map((cell) => cell.costUsd);

    return { key: armKeyOf(arm), mean: costs.length > 0 ? costs.reduce((sum, cost) => sum + cost, 0) / costs.length : undefined };
  });
  const known = means.flatMap(({ mean }) => (mean === undefined ? [] : [mean * cellsPerArm]));
  const noEstimate = means.filter(({ mean }) => mean === undefined).map(({ key }) => key);

  return known.length > 0 ? { costUsd: known.reduce((sum, cost) => sum + cost, 0), noEstimate } : { noEstimate };
}

/** Writes `experiments/<id>/plan.json` and `.gitignore` into the pack, leaves the rest of the folder alone, and returns the plan. */
export function writePlan(pack: string, experiment: Experiment, priced: ReadonlySet<string> = new Set(), earlier?: readonly EarlierCell[]): Plan {
  const folder = join(pack, "experiments", experiment.id);
  const plan = planOf(experiment, priced, earlier);

  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  writeFileSync(join(folder, ".gitignore"), EXPERIMENT_GITIGNORE);

  return plan;
}

export interface StationShape {
  kind: "agent" | "service" | "human";
  outcomes: string[];
  needs: { name: string; optional?: boolean }[];
}

/** Each line of the open collection, with the stations of its nodes by id. */
export type CollectionShape = Record<string, Record<string, StationShape | undefined> | undefined>;

/** The ways an experiment disagrees with the open collection. An empty list means it can be planned. */
export function validateExperiment(experiment: Experiment, collection: CollectionShape): string[] {
  const station = collection[experiment.line]?.[experiment.station];
  const taskProblems = station && station.kind !== "human" ? experiment.tasks.flatMap((task) => [...needProblemsOf(task, experiment.station, station), ...outcomeProblemsOf(task, experiment.station, station)]) : [];
  const replicateProblems = experiment.replicates < 1 ? ["replicates must be at least 1"] : [];
  const duplicateProblems = duplicateIdsOf(experiment.tasks).map((id) => `task id ${id} is used twice`);

  return [...stationProblemsOf(experiment, collection), ...replicateProblems, ...duplicateProblems, ...armProblemsOf(experiment.arms), ...taskProblems, ...acceptanceProblemsOf(experiment), ...rankingProblemsOf(experiment)];
}

function rankingProblemsOf(experiment: Experiment): string[] {
  const ranking = rankingOf(experiment);

  return [...shareProblemsOf(Object.values(ranking.weights), "weights"), ...shareProblemsOf(Object.values(ranking.quality), "quality shares")];
}

function shareProblemsOf(values: number[], name: string): string[] {
  if (values.some((value) => value < 0)) return [`ranking ${name} must not be negative`];

  return values.every((value) => value === 0) ? [`ranking ${name} must not all be 0`] : [];
}

function acceptanceProblemsOf({ tasks, subject }: Experiment): string[] {
  return tasks
    .filter((task) => (task.acceptance?.length ?? 0) > 0)
    .flatMap((task) => [
      ...(task.reference_sha ? [] : [`task ${task.id} has acceptance files and no reference_sha to take them from`]),
      ...(subject.acceptance_command ? [] : [`task ${task.id} has acceptance files and the subject has no acceptance_command`]),
    ]);
}

function armProblemsOf(arms: Experiment["arms"]): string[] {
  if (arms.length === 0) return ["pick at least one model"];

  const keys = arms.map((arm) => `${arm.model}\n${arm.effort ?? ""}`);
  const twice = arms.filter((arm, index) => keys.indexOf(keys[index] as string) !== index).map((arm) => arm.model);

  return twice.map((model) => `${model} is picked twice`);
}

function duplicateIdsOf(tasks: { id: string }[]): string[] {
  const ids = tasks.map((task) => task.id);

  return ids.filter((id, index) => ids.indexOf(id) !== index);
}

function stationProblemsOf(experiment: Experiment, collection: CollectionShape): string[] {
  const line = collection[experiment.line];
  const station = line?.[experiment.station];

  if (!line) return [`line ${experiment.line} is missing from the pack`];
  if (!station) return [`station ${experiment.station} is not on line ${experiment.line}`];

  return station.kind === "human" ? [`station ${experiment.station} is a human station`] : [];
}

function outcomeProblemsOf(task: Experiment["tasks"][number], stationId: string, station: StationShape): string[] {
  const expected = task.expected_outcome;

  return expected === undefined || station.outcomes.includes(expected) ? [] : [`task ${task.id} expects ${expected}, which station ${stationId} does not report`];
}

function needProblemsOf(task: Experiment["tasks"][number], stationId: string, station: StationShape): string[] {
  const declared = station.needs.map((need) => need.name);
  const undeclared = Object.keys(task.needs).filter((name) => !declared.includes(name));
  const missing = station.needs.filter((need) => !need.optional && !(need.name in task.needs));

  return [
    ...undeclared.map((name) => `task ${task.id} gives need ${name}, which station ${stationId} does not declare`),
    ...missing.map((need) => `task ${task.id} does not give need ${need.name}, which station ${stationId} requires`),
  ];
}

/** The tasks whose `start_sha` is not a commit of the subject repository. */
export function shaProblemsOf(experiment: Experiment): string[] {
  const { tasks, subject } = experiment;
  const repo = subject.repo.replace(/^~(?=\/|$)/, homedir());
  const references = tasks.flatMap((task) => (task.reference_sha === undefined ? [] : [task.reference_sha]));
  const commits = commitsAmong(repo, new Set([...tasks.map((task) => task.start_sha), ...references]));
  const startProblems = tasks.filter((task) => !commits.has(task.start_sha)).map((task) => `task ${task.id} start_sha ${task.start_sha} is not in ${subject.repo}`);
  const referenceProblems = tasks
    .filter((task) => task.reference_sha !== undefined && !commits.has(task.reference_sha))
    .map((task) => `task ${task.id} reference_sha ${task.reference_sha} is not in ${subject.repo}`);

  return [...startProblems, ...referenceProblems, ...acceptanceFileProblemsOf(experiment, repo, commits)];
}

/** The acceptance files that are no file of their task's `reference_sha`: a blank path and a folder are none either. */
function acceptanceFileProblemsOf({ tasks }: Experiment, repo: string, commits: Set<string>): string[] {
  const asked = tasks.flatMap(({ id, reference_sha: reference = "", acceptance = [] }) => (commits.has(reference) ? acceptance.map((file) => ({ id, reference, file, name: `${reference}:${file}` })) : []));
  const files = objectsAmong(repo, asked.filter(({ file }) => isInside(file)).map(({ name }) => name), "blob");

  return asked.filter(({ name }) => !files.has(name)).map(({ id, reference, file }) => `task ${id} acceptance file ${file} is not in ${reference}`);
}

/** Git ends the whole batch on a path that leaves the repository, and reads one name a line. */
function isInside(file: string): boolean {
  return !file.includes("\n") && !/^\.\.(\/|$)/.test(posix.normalize(file));
}

function commitsAmong(repo: string, shas: Set<string>): Set<string> {
  const asked = [...shas].filter((sha) => !/\s/.test(sha));
  const commits = objectsAmong(repo, asked.map((sha) => `${sha}^{commit}`), "commit");

  return new Set(asked.filter((sha) => commits.has(`${sha}^{commit}`)));
}

/** The names that are an object of this type in the repository, asked of git at once. */
function objectsAmong(repo: string, names: string[], type: "commit" | "blob"): Set<string> {
  if (names.length === 0) return new Set();

  const answers = batchCheckOutput(repo, names).split("\n");
  const isOfType = new RegExp(` ${type} \\d+$`);

  return new Set(names.filter((name, index) => isOfType.test(answers[index])));
}

function batchCheckOutput(repo: string, names: string[]): string {
  try {
    return execFileSync("git", ["-C", repo, "cat-file", "--batch-check"], {
      input: names.map((name) => `${name}\n`).join(""),
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    });
  } catch {
    return "";
  }
}
