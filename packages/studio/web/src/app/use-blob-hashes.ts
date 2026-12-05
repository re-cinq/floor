import { useEffect, useState } from "react";
import { sideOf, type Produced, type ReportField, type Sides } from "./stand-in-report";

const HEX_RADIX = 16;

export function useBlobHashes(fields: ReportField[], sides: Sides, entered: Produced): Produced {
  const [hashes, setHashes] = useState<Produced>({});
  const pasted: Produced = Object.fromEntries(fields.filter((field) => field.kind === "file" && sideOf(sides, field.name) === "paste" && entered[field.name]).map(({ name }) => [name, entered[name]]));
  const pastedKey = JSON.stringify(pasted);

  useEffect(() => {
    let isCurrent = true;
    void hashesOfPasted(pasted).then((next) => {
      if (isCurrent) setHashes(next);
    });

    return () => { isCurrent = false; };
  }, [pastedKey]);

  return hashes;
}

async function hashesOfPasted(pasted: Produced): Promise<Produced> {
  const entries = await Promise.all(Object.entries(pasted).map(async ([name, text]) => [name, await blobHashOfText(text)]));

  return Object.fromEntries(entries);
}

export async function blobHashOfText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(HEX_RADIX).padStart(2, "0")).join("");

  return `sha256-${hex}`;
}
