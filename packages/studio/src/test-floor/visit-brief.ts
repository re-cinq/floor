import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { enforce, needPathOf } from "@re-cinq/floor-assembly-lines";
import type { NeedSpec, VisitBrief } from "@re-cinq/floor-contracts";
import { stationAt } from "../test-run/test-line.js";
import type { TestRun, VisitState } from "../test-run/test-visit.js";
import type { BlobStore } from "./blob-store.js";

const FLOOR_DEADLINE_MINUTES = 60;

export interface VisitBriefSource {
  run: TestRun;
  runId: string;
  visit: VisitState;
  floorUrl: string;
  mintToken(): string;
  blobs: BlobStore;
}

type NeedBrief = VisitBrief["needs"][number];
type NeedContext = Pick<VisitBriefSource, "blobs" | "floorUrl">;

export async function visitBriefOf({ run, runId, visit, floorUrl, mintToken, blobs }: VisitBriefSource): Promise<VisitBrief> {
  const { produces, needs } = stationAt(run.line, visit.nodeId).station;
  enforce(visit.floorVisitId !== undefined, `visit ${visit.id} has no dispatch on the test floor`);

  const context = { blobs, floorUrl };
  const bag = new Map(Object.entries(visit.needs));
  const placedNeeds = needs.filter(isPlaced).flatMap((spec) => placedNeedOf(spec, bag));
  const placedNames = new Set(placedNeeds.map(({ spec }) => spec.name));
  const valueEntries = Object.entries(visit.needs).filter(([name]) => !placedNames.has(name));
  const briefNeeds = await Promise.all([
    ...valueEntries.map((entry) => needBriefOf(entry, undefined, context)),
    ...placedNeeds.map(({ spec, entry }) => needBriefOf(entry, spec, context)),
  ]);

  return {
    visitId: visit.floorVisitId,
    runId,
    lineId: run.line.id,
    nodeId: visit.nodeId,
    iteration: visit.iteration,
    floorBaseUrl: floorUrl,
    token: mintToken(),
    deadlineMinutes: FLOOR_DEADLINE_MINUTES,
    settings: null,
    needs: briefNeeds,
    produces,
    conversation: { mode: "new", save: false },
  };
}

function placedNeedOf(spec: NeedSpec, bag: Map<string, string>): { spec: NeedSpec; entry: [string, string] }[] {
  const value = bag.get(spec.name);

  return value === undefined ? [] : [{ spec, entry: [spec.name, value] }];
}

function isPlaced(spec: NeedSpec): boolean {
  return spec.kind === "git" || spec.kind === "file";
}

async function needBriefOf(
  [name, value]: [string, string],
  spec: NeedSpec | undefined,
  context: NeedContext,
): Promise<NeedBrief> {
  if (spec?.kind === "git") return gitNeedBrief(name, value, spec);
  if (spec?.kind === "file") return fileNeedBrief(name, value, spec, context);

  return { name, kind: "value", value };
}

function gitNeedBrief(name: string, checkout: string, spec: NeedSpec): NeedBrief {
  enforce(existsSync(join(checkout, ".git")), `the checkout of need ${name} is not a git repository: ${checkout}`);

  return { name, kind: "git", path: needPathOf(spec), repoUrl: checkout, ref: "HEAD", access: spec.access ?? "read" };
}

async function fileNeedBrief(
  name: string,
  file: string,
  spec: NeedSpec,
  { blobs, floorUrl }: NeedContext,
): Promise<NeedBrief> {
  enforce(existsSync(file), `the file of need ${name} is not on disk: ${file}`);
  const { hash } = await blobs.store(await readFile(file), "application/octet-stream");

  return { name, kind: "file", path: needPathOf(spec), url: `${floorUrl}/blobs/${hash}` };
}
