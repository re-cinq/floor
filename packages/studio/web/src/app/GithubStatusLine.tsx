import { useEffect, useState } from "react";
import type { GithubStatus } from "@protocol";
import type { TestStartControls } from "./use-test-start";

export default function GithubStatusLine({ controls }: { controls: TestStartControls | undefined }) {
  const [status, setStatus] = useState<GithubStatus>();
  useEffect(() => {
    controls?.githubStatus().then(setStatus, () => undefined);
  }, [controls]);

  if (!status) return null;

  return status.state === "logged-out" ? <p role="alert">{lineOf(status)}</p> : <p>{lineOf(status)}</p>;
}

function lineOf(status: GithubStatus): string {
  if (status.state === "logged-in") return `gh: logged in as ${status.account} (${status.host})`;

  return status.state === "missing" ? "gh: not installed" : "gh: not logged in, run gh auth login";
}
