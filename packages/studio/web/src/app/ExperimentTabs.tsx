import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { ExperimentEditorView } from "./ExperimentEditor";
import ExperimentPlan from "./ExperimentPlan";
import InspectorTabs from "./InspectorTabs";
import { useExperimentEdit } from "./use-experiment-edit";

/** The Edit and Plan tabs of one experiment; the edits live here so they outlast a switch of tab. */
export default function ExperimentTabs({ studio, collection, experimentId }: { studio: StudioConnection; collection: CollectionView; experimentId: string }) {
  const edit = useExperimentEdit(studio, collection, experimentId);

  return (
    <InspectorTabs
      tabs={["Edit", "Plan"]}
      panels={{
        Edit: <ExperimentEditorView collection={collection} edit={edit} />,
        Plan: <ExperimentPlan key={edit.saves} studio={studio} experimentId={experimentId} unsaved={edit.dirty} />,
      }}
    />
  );
}
