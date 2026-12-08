import { folderNameOf } from "./test-visit-wording";

interface ReplayOriginProps {
  replayOf: { run: string; visit: string; label?: string } | undefined;
  onOpenRun: (run: string) => void;
}

export default function ReplayOrigin({ replayOf, onOpenRun }: ReplayOriginProps) {
  if (!replayOf) return null;

  return (
    <p>
      Replayed from {replayOf.label ?? replayOf.visit} of{" "}
      <button type="button" onClick={() => onOpenRun(replayOf.run)}>{folderNameOf(replayOf.run)}</button>
    </p>
  );
}
