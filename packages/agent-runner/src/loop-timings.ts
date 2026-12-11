import { enforce } from "@re-cinq/floor-assembly-lines";

const longestTimerMs = 2147483647;

// How long the claim loop rests and waits, where the environment says other than its defaults; a set value that is no timer wait is refused.
export function loopTimingsFrom(env: Record<string, string | undefined>) {
  return {
    idleMs: millisecondsOf(env, "FLOOR_CLAIM_IDLE_MS"),
    maxIdleMs: millisecondsOf(env, "FLOOR_CLAIM_MAX_IDLE_MS"),
    endedGraceMs: millisecondsOf(env, "FLOOR_ENDED_AGENT_GRACE_MS"),
    endedCheckMs: millisecondsOf(env, "FLOOR_ENDED_AGENT_CHECK_MS"),
  };
}

function millisecondsOf(env: Record<string, string | undefined>, name: string): number | undefined {
  const given = env[name];
  if (!given) return undefined;

  enforce(/^[1-9][0-9]*$/.test(given) && Number(given) <= longestTimerMs, `${name} is a whole number of milliseconds from 1 to ${longestTimerMs}, not "${given}"`);

  return Number(given);
}
