import { parseArgs } from "node:util";
import { enforce } from "@re-cinq/floor-assembly-lines";

const MAX_PORT = 65535;
const PORT_OPTIONS = ["port", "floor-port"] as const;
const OPTIONS = { port: { type: "string" }, "floor-port": { type: "string" }, "host-key": { type: "string", multiple: true }, origin: { type: "string", multiple: true }, "no-open": { type: "boolean" }, "embedded-floor": { type: "boolean" }, help: { type: "boolean" } } as const;

export interface RunArguments {
  kind: "run";
  dir: string;
  /** The backend's socket port; 0 picks a free one. */
  port: number;
  /** The embedded floor's socket port; 0 picks a free one. */
  floorPort: number;
  hostKeys: string[];
  origins: string[];
  open: boolean;
  embeddedFloor?: boolean;
}

export type StudioArguments = RunArguments | { kind: "help" } | { kind: "bad"; reason: string };

export function parseStudioArguments(argv: string[]): StudioArguments {
  try {
    return interpreted(parsed(argv));
  } catch (cause) {
    return { kind: "bad", reason: cause instanceof Error ? cause.message : String(cause) };
  }
}

function parsed(argv: string[]) {
  const result = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  const { origin: origins = [] } = result.values;
  const refusedOrigin = origins.find((origin) => !isHttpOrigin(origin));

  enforce(!refusedOrigin, `--origin ${refusedOrigin} is not an http origin such as http://localhost:5173`);

  return result;
}

function interpreted(parsedOptions: ReturnType<typeof parsed>): StudioArguments {
  const { values, positionals } = parsedOptions;

  if (values.help) return { kind: "help" };
  if (positionals.length > 1) return { kind: "bad", reason: `one directory at most: got ${positionals.join(", ")}` };
  const ports = portsOf(values);
  const refusedPort = PORT_OPTIONS.find((name) => !isPort(ports[name]));

  if (refusedPort) return { kind: "bad", reason: `--${refusedPort} needs a whole number from 0 to ${MAX_PORT}` };

  return { kind: "run", dir: positionals[0] ?? ".", port: ports.port, floorPort: ports["floor-port"], hostKeys: values["host-key"] ?? [], origins: originsOf(values), open: !values["no-open"], embeddedFloor: values["embedded-floor"] };
}

function portsOf(values: ReturnType<typeof parsed>["values"]): Record<(typeof PORT_OPTIONS)[number], number> {
  return { port: portOf(values.port), "floor-port": portOf(values["floor-port"]) };
}

function portOf(text: string = "0"): number {
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

function isPort(port: number): boolean {
  return Number.isInteger(port) && port >= 0 && port <= MAX_PORT;
}

function isHttpOrigin(text: string): boolean {
  return /^https?:\/\/[^/]+\/?$/.test(text);
}

function originsOf(values: ReturnType<typeof parsed>["values"]): string[] {
  return (values.origin ?? []).map((origin) => origin.replace(/\/$/, ""));
}
