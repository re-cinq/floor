import { useState } from "react";
import { transcriptEntries, type TranscriptEntry } from "./transcript-entries";
import type { RunOutput } from "./use-run";

/** What the run did, read for a person: what the agent said, the tools it called, what was refused, and the sum. Raw shows each line as printed. */
export default function RunTranscript({ lines }: { lines: RunOutput[] }) {
  const [raw, setRaw] = useState(false);
  const entries: TranscriptEntry[] = raw ? lines.map((line) => ({ kind: line.stream === "stderr" ? "error" : "raw", text: line.text })) : transcriptEntries(lines);

  return (
    <section aria-label="Transcript" data-transcript="">
      <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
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
        `${entry.summary} …`
      ) : (
        <details>
          <summary>{`${entry.summary} ← ${entry.preview ?? entry.result}`}</summary>
          <pre>{entry.result}</pre>
        </details>
      )}
    </li>
  );
}
