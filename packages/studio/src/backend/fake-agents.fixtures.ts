const RESULT_LINE = { type: "result", result: "Done.\nLORE_NODE_RESULT: success", num_turns: 1, total_cost_usd: 0.0421, duration_ms: 8400 };

/** A fake claude that leaves 'A draft about tides.' in draft.md and states success, 0.0421 dollars and 8400 ms. */
export const WRITES_DRAFT = `#!/bin/sh\nprintf 'A draft about tides.\\n' > draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that leaves its flags (the whole argv, one per line) and then the prompt it reads on stdin in draft.md, and states success. */
export const WRITES_ITS_PROMPT = `#!/bin/sh\nprintf '%s\\n' "$@" > draft.md\ncat >> draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that says one line, then sleeps 5 s before it would write survived.txt. */
export const SLEEPS_THEN_WRITES = `#!/bin/sh\nprintf '%s\\n' '{"type":"system","subtype":"init"}'\nsleep 5\nprintf 'still here\\n' > survived.txt\n`;
const ASSISTANT_TURN = { type: "assistant", message: { content: [{ type: "text", text: "Reading the brief" }] } };

/** A fake claude that says 'Reading the brief', then waits (at most 20 s) for the file at releasePath before it writes draft.md and states success. */
export const waitsForRelease = (releasePath: string): string =>
  `#!/bin/sh\nprintf '%s\\n' '{"type":"system","subtype":"init"}'\nprintf '%s\\n' '${JSON.stringify(ASSISTANT_TURN)}'\ni=0\nwhile [ ! -f '${releasePath}' ] && [ $i -lt 200 ]; do sleep 0.1; i=$((i+1)); done\n` + WRITES_DRAFT.split("\n").slice(1).join("\n");
export const EXITS_WITH_3 = "#!/bin/sh\nexit 3\n";
