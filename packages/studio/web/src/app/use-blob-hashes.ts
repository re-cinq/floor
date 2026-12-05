import { useEffect, useRef, useState } from "react";
import { shownOf, type Produced, type ReportField, type Sides } from "./stand-in-report";
import type { Answer } from "./use-answer";
import type { TestRunControls } from "./use-test-run";

const HEX_RADIX = 16;

export type StoreBlob = TestRunControls["storeBlob"];

export interface BlobHashes {
  hashes: Produced;
  refusals: string[];
}

interface BlobSources {
  pasted: Produced;
  onDisk: Produced;
}

type Settled = { name: string; hash: string } | { name: string; refusal: string };

export function blobSourcesOf(fields: ReportField[], sides: Sides, entered: Produced, picked: Produced): BlobSources {
  const shown = shownOf(fields, sides, entered, picked);
  const fileNames = fields.filter((field) => field.kind === "file").map(({ name }) => name);
  const ofFiles = (values: Produced): Produced => Object.fromEntries(fileNames.filter((name) => values[name]).map((name) => [name, values[name]]));

  return { pasted: ofFiles(shown.entered), onDisk: ofFiles(shown.picked) };
}

export function useBlobHashes(fields: ReportField[], { sides, entered, picked }: Pick<Answer, "sides" | "entered" | "picked">, storeBlob: StoreBlob | undefined): BlobHashes {
  const storedPaths = useRef(new Map<string, Promise<string>>());
  const [latest, setLatest] = useState<{ sourcesKey: string; result: BlobHashes }>();
  const sources = blobSourcesOf(fields, sides, entered, picked);
  const sourcesKey = JSON.stringify(sources);

  useEffect(() => {
    let isCurrent = true;
    void settledOf(sources, storeBlob, storedPaths.current).then((settled) => {
      if (isCurrent) setLatest({ sourcesKey, result: blobHashesOf(settled) });
    });

    return () => { isCurrent = false; };
  }, [sourcesKey]);

  return latest?.sourcesKey === sourcesKey ? latest.result : pendingOf(sources);
}

function pendingOf({ pasted, onDisk }: BlobSources): BlobHashes {
  return { hashes: {}, refusals: Object.keys({ ...pasted, ...onDisk }).map((name) => `${name}: reading the file`) };
}

function blobHashesOf(settled: Settled[]): BlobHashes {
  return {
    hashes: Object.fromEntries(settled.flatMap((result) => ("hash" in result ? [[result.name, result.hash]] : []))),
    refusals: settled.flatMap((result) => ("refusal" in result ? [result.refusal] : [])),
  };
}

async function settledOf({ pasted, onDisk }: BlobSources, storeBlob: StoreBlob | undefined, storedPaths: Map<string, Promise<string>>): Promise<Settled[]> {
  const fromPasted = Object.entries(pasted).map(async ([name, text]): Promise<Settled> => ({ name, hash: await blobHashOfText(text) }));

  const storedOnce = (path: string): Promise<string> | undefined => {
    const stored = storedPaths.get(path) ?? storeBlob?.({ path }).then(({ hash }) => hash, (reason: Error) => {
      storedPaths.delete(path);
      throw reason;
    });
    if (stored) storedPaths.set(path, stored);

    return stored;
  };

  const fromDisk = Object.entries(onDisk).map(([name, path]) => storedOnce(path)?.then((hash): Settled => ({ name, hash }), (reason: Error): Settled => ({ name, refusal: `${name}: ${reason.message}` })));
  const settled = await Promise.all([...fromPasted, ...fromDisk]);

  return settled.filter((result) => result !== undefined);
}

export async function blobHashOfText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(HEX_RADIX).padStart(2, "0")).join("");

  return `sha256-${hex}`;
}
