// How long the claim loop rests and waits, where the environment says other than its defaults.
export function loopTimingsFrom(env: Record<string, string | undefined>) {
  return {
    idleMs: millisecondsOf(env.FLOOR_CLAIM_IDLE_MS),
    maxIdleMs: millisecondsOf(env.FLOOR_CLAIM_MAX_IDLE_MS),
    endedGraceMs: millisecondsOf(env.FLOOR_ENDED_AGENT_GRACE_MS),
    endedCheckMs: millisecondsOf(env.FLOOR_ENDED_AGENT_CHECK_MS),
  };
}

function millisecondsOf(given: string | undefined): number | undefined {
  const parsed = Number(given);

  return given && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}
