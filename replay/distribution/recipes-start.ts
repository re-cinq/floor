// From the facts of a recipes start to what has to happen to a floor and a cluster so that they hold them.
import type { ModelSettings } from "./recipes-facts.js";
import type { RecipesStart } from "./recipes-replay.js";
import type { VisitSettings } from "./recipes-floor.js";

export type Visit = [string, ModelSettings, number];
export type Pushed = [string, ModelSettings];
export type Held = [string, ModelSettings, "young" | "old"];

export interface StartFacts {
  visitLeft?: Visit[];
  launched?: Visit[];
  recipes?: Held[];
  pushed?: Pushed[];
  pushLeft?: Pushed[];
  abandoned?: number[];
}

/** The definition a start with no visit pushes. */
const PUSHED_ALONE = 1;

const NOTHING: Required<StartFacts> = { visitLeft: [], launched: [], recipes: [], pushed: [], pushLeft: [], abandoned: [] };

export function startOf(facts: StartFacts): RecipesStart {
  const { visitLeft, launched, recipes, pushed, pushLeft, abandoned } = { ...NOTHING, ...facts };
  const ran = [...visitLeft, ...launched];
  const count = ran[0]?.[2] ?? PUSHED_ALONE;
  const visits = new Map(ran.map(([, settings, running]) => [running, visitSettings(settings)]));

  if (ran.length === 0) visits.set(PUSHED_ALONE, definitionFor([...pushed, ...pushLeft]));

  return {
    visits,
    running: ran.map(([, , running]) => running),
    launched: launched.map(([, , launch]) => launch),
    ...pushesOf(count, { recipes, pushed, pushLeft }, ran),
    old: recipes.filter(([, , age]) => age === "old").map(([, settings]) => settings),
    abandoned,
  };
}

type PushFacts = Required<Pick<StartFacts, "recipes" | "pushed" | "pushLeft">>;

/** What the cluster is told and pushes: the versions before the start, and what of them or after them it has yet to make. */
function pushesOf(count: number, { recipes, pushed, pushLeft }: PushFacts, ran: Visit[]): Pick<RecipesStart, "history" | "putSince" | "heldAfterBase" | "pushes"> {
  const told = toldBefore(recipes, pushed, ran);
  const next = pushLeft.map(([, settings]) => sharedOf(settings)[0]).find((version) => version !== told.at(-1));
  const pushes = pushed.length + pushLeft.length > 0 ? [count] : [];

  if (pushed.length === 0) return { history: null, putSince: null, heldAfterBase: false, pushes };

  return { history: { count, versions: told }, putSince: next ?? null, heldAfterBase: pushLeft.length > 0 && next === undefined, pushes };
}

/** The versions the cluster was told of, the one whose recipe counts as pushed last. */
function toldBefore(recipes: Held[], pushed: Pushed[], ran: Visit[]): number[] {
  const newest = pushed.map(([, settings]) => sharedOf(settings)[0]);
  const earlier = ran.length > 0 ? [] : recipes.map(([, settings]) => sharedOf(settings)[0]).filter((version) => !newest.includes(version));

  return [...new Set([...earlier, ...newest])];
}

function visitSettings(settings: ModelSettings): VisitSettings {
  const [version, repo] = sharedOf(settings);

  return { version, repo, ownToken: "ownSettings" in settings };
}

/** A definition that has a variant for the shop where the start pushes one. */
function definitionFor(pushes: Pushed[]): VisitSettings {
  const shop = pushes.some(([, settings]) => sharedOf(settings)[1] === "shop");

  return { version: 1, repo: shop ? "shop" : "none", ownToken: false };
}

type VersionAndRepo = [number, "none" | "shop"];

function sharedOf(settings: ModelSettings): VersionAndRepo {
  return ("ownSettings" in settings ? (settings.ownSettings[0] as { recipeSettings: VersionAndRepo }).recipeSettings : settings.recipeSettings) as VersionAndRepo;
}
