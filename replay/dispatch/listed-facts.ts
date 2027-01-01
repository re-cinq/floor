// The text of an agent's result for the two markers of a model's agentResult.
export type ResultMarker = "absent" | "unreadable" | "succeeded" | "failed" | "changesRequested";

const SILENT_TEXT = "The draft is done.";

const NODE_LINES: Record<ResultMarker, string[]> = {
  absent: [],
  unreadable: ["LORE_NODE_RESULT: {not json"],
  succeeded: ["LORE_NODE_RESULT: success"],
  failed: ["LORE_NODE_RESULT: failed"],
  changesRequested: ["LORE_NODE_RESULT: changes_requested"],
};

const REVIEW_LINES: Partial<Record<ResultMarker, string[]>> = {
  succeeded: ["REVIEW_RESULT: APPROVED"],
  changesRequested: ["REVIEW_RESULT: CHANGES_REQUESTED"],
};

/** agentResult(node, review) of the model; `earlier` are verdicts the text held before the last one. */
export function resultText(node: ResultMarker, review: ResultMarker, earlier: ResultMarker[] = []): string {
  const verdicts = [...earlier, review].flatMap((marker) => REVIEW_LINES[marker] ?? []);

  return [SILENT_TEXT, ...NODE_LINES[node], ...verdicts].join("\n");
}

export const isSilent = (text: string): boolean => text === SILENT_TEXT;

/** The text holds the verdict CHANGES_REQUESTED and after it the verdict APPROVED. */
export function approvedAfterChanges(text: string): boolean {
  const changes = text.indexOf("REVIEW_RESULT: CHANGES_REQUESTED");

  return changes >= 0 && text.lastIndexOf("REVIEW_RESULT: APPROVED") > changes;
}
