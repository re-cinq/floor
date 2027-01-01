// From each rule of recipes.maude to what happens to the cluster agent or to its cluster.
import type { FloorBackend } from "../floor.js";
import type { ModelSettings } from "./recipes-facts.js";
import { RecipesReplay } from "./recipes-replay.js";
import { startOf, type Held, type Pushed, type StartFacts, type Visit } from "./recipes-start.js";

export function recipesTable(backend: FloorBackend) {
  let replay: RecipesReplay | undefined;

  const launch = (count: number) => replay!.launch(count);
  const abort = (count: number) => replay!.abort(count);
  const growOld = (settings: ModelSettings) => replay!.growOld(settings);
  // One call of the code, so one function: it is forbidden only where neither rule allows it.
  const sweep = () => replay!.sweep();
  const push = () => replay!.push();
  const running = { "recipe-agent-is-launched": launch, "recipe-visit-is-aborted": abort, "recipe-grows-old": growOld, "recipe-sweep-removes": sweep };

  const open = async (facts: StartFacts) => {
    await replay?.stop();
    replay = await RecipesReplay.open(backend, startOf(facts));
  };

  const tables = tablesOf(running, { sweep, push, growOld }, open);

  return { read: () => replay!.facts(), ...tables, stop: async () => replay?.stop() };
}

type Open = (facts: StartFacts) => Promise<void>;

interface Shared {
  sweep: () => Promise<void>;
  push: () => Promise<void>;
  growOld: (settings: ModelSettings) => Promise<void>;
}

/** One table a module: the arguments of a start are the facts its module's starts hold. */
function tablesOf<Running extends object>(running: Running, { sweep, push, growOld }: Shared, open: Open) {
  return {
    gateway: { ...running, start: (recipeVisitLeft: Visit[]) => open({ visitLeft: recipeVisitLeft }) },
    visits: {
      ...running,
      "recipe-sweep-removes-abandoned-agent": sweep,
      // spec-proof gives each fact of a start as one argument, named for it.
      // eslint-disable-next-line max-params
      start: (recipeVisitLeft: Visit[], recipeAgent: Visit[], clusterRecipe: Held[], recipePushed: Pushed[], agentAbandoned: number[]) =>
        open({ visitLeft: recipeVisitLeft, launched: recipeAgent, recipes: clusterRecipe, pushed: recipePushed, abandoned: agentAbandoned }),
    },
    pushes: {
      ...running,
      "recipe-is-pushed": push,
      start: (recipeVisitLeft: Visit[], clusterRecipe: Held[], recipePushed: Pushed[], recipePushLeft: Pushed[]) => open({ visitLeft: recipeVisitLeft, recipes: clusterRecipe, pushed: recipePushed, pushLeft: recipePushLeft }),
    },
    putBack: {
      "recipe-grows-old": growOld,
      "recipe-sweep-removes": sweep,
      "recipe-is-pushed": push,
      start: (clusterRecipe: Held[], recipePushed: Pushed[], recipePushLeft: Pushed[]) => open({ recipes: clusterRecipe, pushed: recipePushed, pushLeft: recipePushLeft }),
    },
  };
}
