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
  if (entry.kind === "thinking") {
    return (
      <li data-kind={entry.kind}>
        <details>
          <summary>thinking…</summary>
          <pre>{entry.text}</pre>
        </details>
      </li>
    );
  }

  if (entry.kind !== "tool") return <li data-kind={entry.kind}>{entry.text}</li>;

  return (
    <li data-kind={entry.kind} data-error={entry.isError ? "" : undefined}>
      {entry.result === undefined ? (
        <>
          <ToolLabel summary={entry.summary} />
          {" …"}
        </>
      ) : (
        <ToolResult summary={entry.summary} preview={entry.preview ?? entry.result} result={entry.result} />
      )}
    </li>
  );
}

function ToolResult({ summary, preview, result }: { summary: string; preview: string; result: string }) {
  return (
    <details>
      <summary>
        <ToolLabel summary={summary} />
        <span data-preview>{` ← ${preview}`}</span>
      </summary>
      <pre>{result}</pre>
    </details>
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
