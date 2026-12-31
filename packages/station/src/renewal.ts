// Keeps the claim on an event while it is being worked, so the floor does not hand it to another worker.
const RENEW_MS = 60_000;

/** Renews each minute until the returned function is called. */
export function keepRenewing(renew: () => Promise<boolean>, onError: (error: unknown) => void): () => void {
  const timer = setInterval(() => void renew().catch(onError), RENEW_MS);

  return () => clearInterval(timer);
}
