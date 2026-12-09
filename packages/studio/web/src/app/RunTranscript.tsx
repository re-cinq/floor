import { useRef, useState } from "react";
import { transcriptEntries, type TranscriptEntry } from "./transcript-entries";
import { useFollowBottom } from "./use-follow-bottom";
import type { RunOutput } from "./use-run";

/** What the run did, read for a person: what the agent said, the tools it called, what was refused, and the sum. Raw shows each line as printed. Standalone it is a region named Transcript; inside a section that already carries the name, it is unnamed, so one region answers to Transcript. */
export default function RunTranscript({ lines, standalone = true }: { lines: RunOutput[]; standalone?: boolean }) {
  const [raw, setRaw] = useState(false);
  const transcript = useRef<HTMLElement>(null);
  const entries: TranscriptEntry[] = raw ? lines.map((line) => ({ kind: line.stream === "stderr" ? "error" : "raw", text: line.text })) : transcriptEntries(lines);

  useFollowBottom(transcript, entries.length);

  return (
    <section ref={transcript} aria-label={standalone ? "Transcript" : undefined} data-transcript="">
      <button type="button" data-quiet aria-pressed={raw} onClick={() => setRaw(!raw)}>
        Raw
      </button>
      <ol>
        {entries.map((entry, index) => (
          <TranscriptRow key={index} entry={entry} />
        ))}
      </ol>
    </section>
  );
}

function TranscriptRow({ entry }: { entry: TranscriptEntry }) {
  if (entry.kind === "thinking") return <FoldedRow kind={entry.kind} title="thinking…" body={entry.text} />;
  if (entry.kind === "system" || entry.kind === "event") return <FoldedRow kind={entry.kind} title={entry.text} body={entry.json} />;
  if (entry.kind !== "tool") return <li data-kind={entry.kind}>{entry.text}</li>;

  return <ToolRow entry={entry} />;
}

function ToolRow({ entry }: { entry: Extract<TranscriptEntry, { kind: "tool" }> }) {
  return (
    <li data-kind={entry.kind} data-error={entry.isError ? "" : undefined}>
      <ToolCall summary={entry.summary} input={entry.input} result={entry.result} preview={entry.preview ?? entry.result} />
    </li>
  );
}

interface ToolCallProps {
  summary: string;
  input: string | undefined;
  result: string | undefined;
  preview: string | undefined;
}

function FoldedRow({ kind, title, body }: { kind: string; title: string; body: string }) {
  return (
    <li data-kind={kind}>
      <details>
        <summary>{title}</summary>
        <pre>{body}</pre>
      </details>
    </li>
  );
}

function ToolCall({ summary, input: rawInput, result, preview }: ToolCallProps) {
  const input = extraInput(summary, rawInput);

  if (input === undefined && result === undefined) {
    return (
      <>
        <ToolLabel summary={summary} />
        {" …"}
      </>
    );
  }

  return (
    <details>
      <summary>
        <ToolLabel summary={summary} />
        {preview === undefined ? " …" : <span data-preview>{` ← ${preview}`}</span>}
      </summary>
      <ToolPart part="input" body={input} />
      <ToolPart part="result" body={result} />
    </details>
  );
}

/** An input the summary already says in full (a short command) or that is empty adds nothing to open. */
function extraInput(summary: string, input: string | undefined): string | undefined {
  return input === undefined || input === "{}" || summary.endsWith(`: ${input}`) ? undefined : input;
}

function ToolPart({ part, body }: { part: "input" | "result"; body: string | undefined }) {
  if (body === undefined) return null;

  return (
    <>
      <p data-part={part}>{part}</p>
      <pre>{body}</pre>
    </>
  );
}

/** "→ Write: notes.md": the tool's label is the accent, its argument stays in the row's colour. */
function ToolLabel({ summary }: { summary: string }) {
  const labelEnd = summary.indexOf(":") + 1;
  if (labelEnd === 0) return <>{summary}</>;

  return (
    <>
      <span data-tool>{summary.slice(0, labelEnd)}</span>
      {summary.slice(labelEnd)}
    </>
  );
}
