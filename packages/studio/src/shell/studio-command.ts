// The `floor-studio` command without the process around it: arguments in, an exit code or a running studio out.
import { resolve } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { closing, runStudio } from "../backend/run-studio.js";
import { parseStudioArguments, type RunArguments } from "./arguments.js";
import { pageUrl } from "./page-url.js";
import { startPageServer } from "./static-files.js";

const MINIMUM_TOKEN_LENGTH = 32;

export const USAGE = `floor-studio [dir] [--port <n>] [--floor-port <n>] [--host-key <name>]... [--origin <url>]... [--no-open]

  dir               the collection: one folder a line, with its assembly-line.yaml and agents/. Default: the current directory
  --port <n>        the port of the backend's socket on 127.0.0.1. Default: a free one
  --floor-port <n>  the port of the floor your own stations' workers connect to, on 127.0.0.1. Default: the port kept in .floor-studio/floor.env, a free one the first time
  --host-key <name> a frontmatter key the host owns, accepted in an agent file; as often as needed
  --origin <url>    another page origin allowed to open the socket, such as the Vite dev server's http://localhost:5173; as often as needed
  --no-open        print the url and do not open a browser. Without it a browser opens after 3 seconds, unless a page
                    (such as a tab left open from before a restart) has connected by then
  --help            this text`;

export interface Shell {
  out(line: string): void;
  err(line: string): void;
  /** The folder the built page is in. */
  pageDir: string;
  openBrowser(url: string): void;
  /** How long to wait for a page to connect before opening the browser. */
  pageWaitMs: number;
}

export interface RunningStudio {
  pageUrl: string;
  close(): Promise<void>;
}

export type Outcome = { exitCode: number } | { running: RunningStudio };

const FAILED = 1;
const WRONG_CALL = 2;

export async function studioCommand(argv: string[], shell: Shell): Promise<Outcome> {
  const given = parseStudioArguments(argv);

  if (given.kind === "help") return printed(shell, USAGE, 0);
  if (given.kind === "bad") return refused(shell, WRONG_CALL, `floor-studio: ${given.reason}`, USAGE);

  return started(given, shell).catch((cause: Error) => refused(shell, FAILED, `floor-studio: ${cause.message}`));
}

function printed(shell: Shell, text: string, exitCode: number): Outcome {
  shell.out(text);

  return { exitCode };
}

function refused(shell: Shell, exitCode: number, ...lines: string[]): Outcome {
  lines.forEach((line) => shell.err(line));

  return { exitCode };
}

async function started(given: RunArguments, shell: Shell): Promise<Outcome> {
  const dir = resolve(given.dir);

  const token = process.env.FLOOR_STUDIO_TOKEN;

  enforce(token === undefined || token.length >= MINIMUM_TOKEN_LENGTH, `FLOOR_STUDIO_TOKEN must be at least ${MINIMUM_TOKEN_LENGTH} characters`);

  const page = await startPageServer(shell.pageDir);
  // Only the page's own origin may use the socket, whether the browser shows it as 127.0.0.1 or localhost.
  const running = await runStudio({
    dir,
    port: given.port,
    floorPort: given.floorPort,
    hostKeys: given.hostKeys,
    token,
    origins: [page.origin, page.origin.replace("127.0.0.1", "localhost"), ...given.origins],
    onWarning: (message) => shell.err(`floor-studio: ${message}`),
  }).catch(closing(page));
  const url = pageUrl({ origin: page.origin, socket: running.url, token: running.token });

  [`floor-studio: ${url}`, `floor-studio: floor for your own stations: ${running.floorEnvFile}`].forEach((line) => shell.out(line));
  const opening = given.open ? setTimeout(() => running.pageCount() === 0 && shell.openBrowser(url), shell.pageWaitMs) : undefined;

  return { running: { pageUrl: url, close: async () => {
    clearTimeout(opening);
    await Promise.all([running.close(), page.close()]);
  } } };
}
