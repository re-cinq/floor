// Whether the gh on this machine is installed and logged in, for the agents that may use it.
import { delimiter, join } from "node:path";
import { runProcess } from "@floor/agent-runner";
import type { GithubStatus, Request, RunLine } from "../protocol.js";
import { hostPathOf, isExecutable } from "./host-cli.js";
import type { Handler, StudioContext } from "./requests.js";

export type GithubStatusRequest = Extract<Request, { type: "github.status" }>;

const LOGIN_LINE = /Logged in to (\S+) account (\S+)/;

export const githubStatusHandler: Handler<GithubStatusRequest> = {
  type: "github.status",
  handle: async (context) => {
    const directories = hostPathOf(context).split(delimiter).filter((directory) => directory !== "");

    if (!directories.some((directory) => isExecutable(join(directory, "gh")))) return { state: "missing" };

    return statusOf(await authLines(context));
  },
};

async function authLines(context: StudioContext): Promise<RunLine[]> {
  const lines: RunLine[] = [];

  await runProcess({ command: ["gh", "auth", "status"], folder: context.collectionDir, env: context.runEnv }, (line) => lines.push(line)).done;

  return lines;
}

function statusOf(lines: RunLine[]): GithubStatus {
  const login = lines.map(({ text }) => LOGIN_LINE.exec(text)).find((match) => match);

  return login ? { state: "logged-in", host: login[1], account: login[2] } : { state: "logged-out" };
}
