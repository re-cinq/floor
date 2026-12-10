import type { RunOutput } from "./use-run";

export const out = (event: unknown): RunOutput => ({ stream: "stdout", text: JSON.stringify(event) });

export const typed = (type: string, fields: Record<string, unknown>): RunOutput => out({ type, ...fields });
