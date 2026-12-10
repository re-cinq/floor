// A run's output, read for a person: what the agent said, each tool it called, what was refused, and the sum of the run. Claude's, Codex's and Gemini's events are read, each by its own file; any other line is kept as it is.
import { claudeAnswersOf, claudeEntries, type ClaudeAnswers } from "./transcript-claude";
import { codexEntries, completedItemIdsOf, isCodexEvent } from "./transcript-codex";
import { geminiAnswersOf, geminiEntries, isGeminiEvent, withJoinedAssistantPieces, type GeminiAnswers } from "./transcript-gemini";
import { parsedEvent, type Fields, type TranscriptEntry } from "./transcript-shared";
import type { RunOutput } from "./use-run";

export type { TranscriptEntry } from "./transcript-shared";

/** What reading one line needs to know about the lines around it. */
interface RunContext {
  claude: ClaudeAnswers;
  completedItemIds: Set<string>;
  geminiAnswers: GeminiAnswers;
}

export function transcriptEntries(lines: readonly RunOutput[]): TranscriptEntry[] {
  const context = { claude: claudeAnswersOf(lines), completedItemIds: completedItemIdsOf(lines), geminiAnswers: geminiAnswersOf(lines) };

  return withJoinedAssistantPieces(lines).flatMap((line) => entriesOfLine(line, context));
}

function entriesOfLine(line: RunOutput, context: RunContext): TranscriptEntry[] {
  if (line.stream === "stderr") return [{ kind: "error", text: line.text }];
  const event = parsedEvent(line.text);

  return event ? entriesOfEvent(event, context) : [{ kind: "raw", text: line.text }];
}

function entriesOfEvent(event: Fields, context: RunContext): TranscriptEntry[] {
  if (event.type === "error" && typeof event.message === "string") return [{ kind: "error", text: event.message }];
  if (isGeminiEvent(event)) return geminiEntries(event, context.geminiAnswers);

  return isCodexEvent(event) ? codexEntries(event, context.completedItemIds) : claudeEntries(event, context.claude);
}
