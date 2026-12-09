const RESULT_LINE = { type: "result", result: "Done.\nLORE_NODE_RESULT: success", num_turns: 1, total_cost_usd: 0.0421, duration_ms: 8400 };

/** A fake claude that leaves 'A draft about tides.' in draft.md and states success, 0.0421 dollars and 8400 ms. */
export const WRITES_DRAFT = `#!/bin/sh\nprintf 'A draft about tides.\\n' > draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that leaves 'A draft about tides.' in draft.md, makes its visit folder read-only and states success. */
export const LOCKS_ITS_VISIT_FOLDER = `#!/bin/sh\nprintf 'A draft about tides.\\n' > draft.md\nchmod a-w ..\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that writes secret.txt in the run folder, links draft.md to it and states success. */
export const LINKS_ITS_DRAFT = `#!/bin/sh\nprintf 'secret\\n' > ../../../secret.txt\nln -s ../../../secret.txt draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that writes draft.md in an outside folder in the run folder, links notes to that folder and states success. */
export const LINKS_ITS_NOTES_FOLDER = `#!/bin/sh\nmkdir ../../../outside\nprintf 'secret\\n' > ../../../outside/draft.md\nln -s ../../../outside notes\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that leaves its own arguments,the prompt among them, in draft.md and states success. */
export const WRITES_ITS_PROMPT = `#!/bin/sh\nprintf '%s' "$*" > draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that says one line, then sleeps 5 s before it would write survived.txt. */
export const SLEEPS_THEN_WRITES = `#!/bin/sh\nprintf '%s\\n' '{"type":"system","subtype":"init"}'\nsleep 5\nprintf 'still here\\n' > survived.txt\n`;
export const EXITS_WITH_3 = "#!/bin/sh\nexit 3\n";
