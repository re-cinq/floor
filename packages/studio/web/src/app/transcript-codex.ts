// Codex's `codex exec --json` events, read for a person. An item shows once, as its completed event; a started item with no completion yet is still running.
import type { RunOutput } from "./use-run";
import { asFields, parsedEvent, resultLine, resultText, toolEntryWithResult, unknownEventEntry, type Fields, type ToolRow, type TranscriptEntry } from "./transcript-shared";

const CODEX_EVENT_TYPE = /^(thread|turn|item)\./;

/** Items that read the same whether started or completed, by item type. */
const ITEM_READERS = new Map<string, (codexItem: Fields, eventType: string) => TranscriptEntry>([
  ["agent_message", (codexItem) => ({ kind: "said", text: String(codexItem.text) })],
  ["reasoning", (codexItem) => ({ kind: "thinking", text: String(codexItem.text) })],
  ["file_change", (codexItem) => toolEntryWithResult({ summary: `→ ${changeLabel(codexItem)}`, result: String(codexItem.status), isError: codexItem.status === "failed" }, undefined)],
  ["mcp_tool_call", (codexItem) => toolEntryWithResult({ summary: `→ ${String(codexItem.server)}.${String(codexItem.tool)}`, input: JSON.stringify(codexItem.arguments, null, 2), result: mcpResultText(codexItem), isError: codexItem.status === "failed" }, undefined)],
  ["web_search", (codexItem, eventType) => toolEntryWithResult({ summary: `→ web search: ${String(codexItem.query)}`, result: eventType === "item.completed" ? "done" : undefined, isError: false }, undefined)],
  ["error", (codexItem) => ({ kind: "error", text: String(codexItem.message) })],
]);

export function isCodexEvent(event: Fields): boolean {
  return CODEX_EVENT_TYPE.test(String(event.type));
}

/** Ids of the items that completed, so their item.started line adds no second row. */
export function completedItemIdsOf(lines: readonly RunOutput[]): Set<string> {
  return new Set(
    lines
      .map((line) => parsedEvent(line.text))
      .filter((event) => event?.type === "item.completed")
      .map((event) => String(asFields(event?.item).id)),
  );
}

export function codexEntries(event: Fields, completedItemIds: ReadonlySet<string>): TranscriptEntry[] {
  const isItem = event.type === "item.started" || event.type === "item.completed";

  return isItem ? itemEntries(event, completedItemIds) : lifecycleEntries(event);
}

function lifecycleEntries(event: Fields): TranscriptEntry[] {
  if (event.type === "turn.failed") return [{ kind: "result", text: resultLine("failed", [String(asFields(event.error).message)]) }];
  if (event.type === "turn.completed") return [{ kind: "result", text: turnSummary(asFields(event.usage)) }];
  if (event.type === "thread.started" || event.type === "turn.started") return [];

  return [unknownEventEntry(event)];
}

function itemEntries(event: Fields, completedItemIds: ReadonlySet<string>): TranscriptEntry[] {
  const codexItem = asFields(event.item);
  const isRepeatOfCompleted = event.type === "item.started" && completedItemIds.has(String(codexItem.id));
  if (isRepeatOfCompleted) return [];
  const readItem = ITEM_READERS.get(String(codexItem.type));
  if (readItem) return [readItem(codexItem, String(event.type))];
  if (codexItem.type !== "command_execution") return [unknownEventEntry(event)];

  const output = event.type === "item.completed" ? String(codexItem.aggregated_output) : undefined;

  return [toolEntryWithResult(commandRow(String(codexItem.command), output, codexItem.exit_code), undefined)];
}

function commandRow(command: string, output: string | undefined, exitCode: unknown): ToolRow {
  return { summary: `→ shell: ${command}`, input: command, result: output, isError: typeof exitCode === "number" && exitCode !== 0 };
}

function changeLabel(codexItem: Fields): string {
  const changes = Array.isArray(codexItem.changes) ? codexItem.changes.map(asFields) : [];

  return changes.map((change) => `${String(change.kind)} ${String(change.path)}`).join(", ") || "file change";
}

function mcpResultText(codexItem: Fields): string | undefined {
  if (codexItem.status === "failed") return String(asFields(codexItem.error).message);

  return codexItem.result ? resultText(asFields(codexItem.result).content) : undefined;
}

function turnSummary(usage: Fields): string {
  if (usage.input_tokens === undefined) return resultLine("finished", []);

  return resultLine("finished", [`${Number(usage.input_tokens).toLocaleString("en-US")} tokens in`, `${Number(usage.output_tokens).toLocaleString("en-US")} out`]);
}
