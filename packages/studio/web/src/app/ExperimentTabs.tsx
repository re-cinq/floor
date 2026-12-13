import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import ExperimentEditor from "./ExperimentEditor";
import ExperimentPlan from "./ExperimentPlan";
import ExperimentResults from "./ExperimentResults";
import InspectorTabs, { type TabChoice } from "./InspectorTabs";
import { useExperimentCells } from "./use-experiment-cells";
import { useExperimentRun } from "./use-experiment-run";
import { useExperimentEdit } from "./use-experiment-edit";

/** The Edit and Plan tabs of one experiment; the edits and the cells live here so they outlast a switch of tab. */
export default function ExperimentTabs({ studio, collection, experimentId, tabChoice }: { studio: StudioConnection; collection: CollectionView; experimentId: string; tabChoice?: TabChoice }) {
  const edit = useExperimentEdit(studio, collection, experimentId);
  const cells = useExperimentCells(studio, experimentId, { collection, saves: edit.saves });

  const run = useExperimentRun(studio, experimentId, { collection, saves: edit.saves });

  return (
    <InspectorTabs
      tabChoice={tabChoice}
      tabs={["Edit", "Plan", "Results"]}
      panels={{
        Edit: <ExperimentEditor collection={collection} edit={edit} />,
        Plan: <ExperimentPlan key={edit.saves} studio={studio} experimentId={experimentId} cells={cells} run={run} unsaved={edit.dirty} onCluster={edit.runsOn !== "local"} />,
        Results: <ExperimentResults studio={studio} experimentId={experimentId} stamp={{ collection, saves: edit.saves, cells: cells.results }} />,
      }}
    />
  );
}
