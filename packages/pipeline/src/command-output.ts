// Where a command prints: shared by the lint and svg commands.

/** Out for what a caller reads, err for what a person reads. */
export interface CommandOutput {
  out: (line: string) => void;
  err: (line: string) => void;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
