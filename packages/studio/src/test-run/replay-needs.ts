// The needs a person changes for a replayed visit must be ones its station declares.
import { enforce } from "@re-cinq/floor-assembly-lines";
import { stationAt, type TestLine } from "./test-line.js";

export function enforceNeedsDeclared(line: TestLine, nodeId: string, needs: Readonly<Record<string, string>>): void {
  const { node, station } = stationAt(line, nodeId);
  const declared = station.needs.map(({ name }) => name);

  for (const name of Object.keys(needs)) {
    enforce(declared.includes(name), `${nodeId} has no need ${name}: its station ${node.station} needs ${declared.join(", ")}`);
  }
}

export function fileNeedsOf(line: TestLine, nodeId: string, needs: Readonly<Record<string, string>>): Record<string, string> {
  const { needs: declared } = stationAt(line, nodeId).station;
  const fileNames = declared.filter(({ kind }) => kind === "file").map(({ name }) => name);

  return Object.fromEntries(Object.entries(needs).filter(([name]) => fileNames.includes(name)));
}
