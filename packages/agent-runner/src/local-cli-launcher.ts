// Runs an agent station's CLI on the host and reports as the pod's supervisor does: each JSON line, then how it ended.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { promptParameters, runParameters } from "@re-cinq/floor-assembly-lines";
import { createVisitClient, visitToken } from "@re-cinq/floor-client";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import type { AgentLauncher, EndedAgent } from "./agent-launcher.js";
import { agentCommand } from "./agent-command.js";
import { renderPrompt } from "./render-prompt.js";
import { runProcess, type ProcessEnding, type RunningProcess } from "./run-process.js";
import { vendorOf } from "./vendor.js";

export interface LocalCliLauncherOptions {
  root: string;
  permission: "acceptEdits" | "bypass";
}

interface LifecycleEvent {
  kind: "lifecycle";
  phase: "agent";
  status: "succeeded" | "failed";
  exitCode?: number | null;
  reason?: string;
}

type AgentSettings = NonNullable<VisitBrief["settings"]>;
type Poster = (event: object) => Promise<void>;

function endEvent(ending: ProcessEnding): LifecycleEvent {
  if (ending.error !== undefined) return { kind: "lifecycle", phase: "agent", status: "failed", reason: ending.error };
  const status = ending.exitCode === 0 ? "succeeded" : "failed";

  return { kind: "lifecycle", phase: "agent", status, exitCode: ending.exitCode };
}

function commandFor(brief: VisitBrief, settings: AgentSettings, permission: LocalCliLauncherOptions["permission"]): string[] {
  const parameters = { ...runParameters(brief), ...promptParameters(brief.needs, brief.produces) };
  const prompt = renderPrompt(settings.prompt, parameters);

  return agentCommand({ vendor: vendorOf(settings.model ?? ""), settings, prompt, permission });
}

/** Posts one at a time in the order given, and drops what is still queued once the visit is aborted. */
function orderedPoster(visit: ReturnType<typeof createVisitClient>, isAborted: () => boolean): Poster {
  let posting: Promise<unknown> = Promise.resolve();

  return (event) => {
    const posted = posting.then(() => (isAborted() ? undefined : visit.sink(event)));
    posting = posted.catch(() => undefined);

    return posted;
  };
}

function parseJson(text: string): object | undefined {
  try {
    return JSON.parse(text) as object;
  } catch {
    return undefined;
  }
}

export class LocalCliLauncher implements AgentLauncher {
  private readonly running = new Map<string, RunningProcess>();
  private readonly aborted = new Set<string>();
  private readonly unreported = new Map<string, EndedAgent>();

  constructor(private readonly options: LocalCliLauncherOptions) {}

  async launch(visitId: string, brief: VisitBrief): Promise<void> {
    const { settings } = brief;
    if (!settings) throw new Error(`visit ${visitId} has no agent settings`);
    const command = commandFor(brief, settings, this.options.permission);
    const folder = join(this.options.root, visitId);
    await mkdir(folder, { recursive: true });
    const visit = createVisitClient({ url: brief.floorBaseUrl, token: visitToken(brief.token), visitId });
    const post = orderedPoster(visit, () => this.aborted.has(visitId));

    const agent = runProcess({ command, folder }, ({ stream, text }) => {
      const event = stream === "stdout" ? parseJson(text) : undefined;
      if (event) void post(event);
    });
    this.running.set(visitId, agent);
    void agent.done.then(async (ending) => {
      await post(endEvent(ending)).catch(() => {
        if (this.aborted.has(visitId)) return;
        const phase = ending.exitCode === 0 ? "Succeeded" : "Failed";
        this.unreported.set(visitId, { visitId, phase, token: () => Promise.resolve(brief.token) });
      });
      this.running.delete(visitId);
      this.aborted.delete(visitId);
    });
  }

  async abort(visitId: string): Promise<void> {
    const agent = this.running.get(visitId);
    if (agent) this.aborted.add(visitId);
    this.unreported.delete(visitId);
    agent?.cancel();
  }

  async ended(): Promise<EndedAgent[]> {
    return [...this.unreported.values()];
  }
}
