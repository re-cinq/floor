// The `floor-studio` command without the process around it: arguments in, an exit code or a running studio out.
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { createBlobStore } from "../test-floor/blob-store.js";
import { createVisitTokens } from "../test-floor/visit-tokens.js";
import { startStudio, type Studio } from "../backend/start-studio.js";
import { startTestFloor } from "../backend/test-floor-server.js";
import { startEmbeddedFloor } from "../backend/embedded-floor.js";
import { startEmbeddedAgents } from "../backend/embedded-agents.js";
import { STORE_FOLDER, storeFolderIn } from "../backend/store-folder.js";
import { floorEnvFor, saveFloorEnv, type FloorEnv } from "../backend/floor-env.js";
import { freeLoopbackPort } from "./loopback-server.js";
import { parseStudioArguments, type RunArguments } from "./arguments.js";
import { pageUrl } from "./page-url.js";
import { startPageServer } from "./static-files.js";

const TOKEN_BYTES = 32;

export const USAGE = `floor-studio [dir] [--port <n>] [--floor-port <n>] [--host-key <name>]... [--no-open] [--embedded-floor]

  dir               the collection: one folder a line, with its assembly-line.yaml and agents/. Default: the current directory
  --port <n>        the port of the backend's socket on 127.0.0.1. Default: a free one
  --floor-port <n>  the port of the test floor custom-station workers connect to, on 127.0.0.1. Default: the port kept in .floor-studio/floor.env, a free one the first time
  --host-key <name> a frontmatter key the host owns, accepted in an agent file; as often as needed
  --no-open         print the url and do not open a browser. Without it a browser opens after 3 seconds, unless a page
                    (such as a tab left open from before a restart) has connected by then
  --embedded-floor  run test runs on the real floor, embedded (being moved onto; not every request works on it yet)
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
  const page = await startPageServer(shell.pageDir);
  // Only the page's own origin may use the socket, whether the browser shows it as 127.0.0.1 or localhost.
  const studio = await startStudio({ dir, port: given.port, hostKeys: given.hostKeys, origins: [page.origin, page.origin.replace("127.0.0.1", "localhost")] }).catch(closing(page));
  const floorEnv = await floorEnvFor(dir, { port: given.floorPort || undefined, freePort: freeLoopbackPort }).catch(closing(page, studio));
  const startFloor = given.embeddedFloor ? startedEmbeddedFloor : startedTestFloor;
  const floor = await startFloor({ dir, floorEnv, studio, shell }).catch(closing(page, studio));

  await saveFloorEnv(floorEnv).catch(closing(page, studio, floor));
  await studio.serveFloor({ url: floor.url, token: floorEnv.token, embedded: given.embeddedFloor, onWarning: (message) => shell.err(`floor-studio: ${message}`) }).catch(closing(page, studio, floor));
  const url = pageUrl({ origin: page.origin, socket: studio.url, token: studio.token });

  [`floor-studio: ${url}`, `floor-studio: floor for your own stations: ${floorEnv.file}`].forEach((line) => shell.out(line));
  const opening = given.open ? setTimeout(() => studio.pageCount() === 0 && shell.openBrowser(url), shell.pageWaitMs) : undefined;

  return { running: { pageUrl: url, close: async () => {
    clearTimeout(opening);
    await Promise.all([studio.close(), page.close(), floor.close()]);
  } } };
}

interface StartedFloor {
  url: string;
  close(): Promise<void>;
}

interface FloorStart {
  dir: string;
  floorEnv: FloorEnv;
  studio: Studio;
  shell: Shell;
}

async function startedTestFloor({ dir, floorEnv, studio }: FloorStart): Promise<StartedFloor> {
  const blobs = createBlobStore(await storeFolderIn(dir, "blobs"));
  const tokens = createVisitTokens(() => randomBytes(TOKEN_BYTES).toString("hex"));

  return startTestFloor({ port: floorEnv.port, token: floorEnv.token, queue: studio.testFloor, visits: studio.floorVisits, tokens, blobs, dispatchChanged: studio.dispatchChanged, reportFromWorker: studio.reportFromWorker, startFromVisit: studio.startFromVisit });
}

async function startedEmbeddedFloor({ dir, floorEnv, studio, shell }: FloorStart): Promise<StartedFloor> {
  const stateFolder = join(dir, STORE_FOLDER);
  const onWarning = (message: string): void => shell.err(`floor-studio: ${message}`);
  const floor = await startEmbeddedFloor({ stateFolder, port: floorEnv.port, serviceToken: floorEnv.token, visitTokenSecret: randomBytes(TOKEN_BYTES).toString("hex"), onWarning });
  const agents = startEmbeddedAgents({ floorUrl: floor.url, serviceToken: floorEnv.token, root: join(stateFolder, "agents"), permission: "acceptEdits", gitAndGh: false, checkouts: {}, picksOfRun: studio.picksOfRun, onWarning });

  return { url: floor.url, close: async () => { await agents.stop(); await floor.stop(); } };
}

function closing(...servers: { close(): Promise<void> }[]): (cause: Error) => Promise<never> {
  return async (cause) => {
    await Promise.all(servers.map((server) => server.close()));
    throw cause;
  };
}
