// How a subject key is looked for. A `git` argument's run is kept under its repository folded; any other key, only as written.
import { canonicalRef } from "./repo-name.js";
import type { Run } from "./types.js";

export interface SubjectCandidates {
  /** The start argument the key names. */
  argument: string;
  exact: string;
  /** Matches only a run whose argument is of kind `git`. */
  folded: string;
}

export function subjectCandidates(subjectKey: string): SubjectCandidates {
  const cut = subjectKey.indexOf(":");
  const argument = subjectKey.slice(0, Math.max(cut, 0));
  const folded = cut < 0 ? subjectKey : `${argument}:${canonicalRef(subjectKey.slice(cut + 1))}`;

  return { argument, exact: subjectKey, folded };
}

export function isOnSubject(run: Run, subjectKey: string): boolean {
  const { argument, exact, folded } = subjectCandidates(subjectKey);

  return run.subjectKey === exact || (run.subjectKey === folded && Object.entries(run.startItems).some(([name, given]) => name === argument && given.kind === "git"));
}
