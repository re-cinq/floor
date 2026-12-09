import styles from "./screens.module.css";
import { ValueText } from "./ExternalLink";
import type { TestReadResult } from "@/socket/studio-connection";
import { isBlobHash } from "@protocol";
import { fileWording } from "./test-visit-wording";

export function RunBag({ state }: { state: TestReadResult | undefined }) {
  const bag = state?.bag;
  if (!bag) return null;

  const visitName = (by: string) => labelOf(state.visits, by);

  return (
    <table aria-label="Bag" className={styles.bag}>
      <thead>
        <tr>
          <th>name</th>
          <th>kind</th>
          <th>value</th>
          <th>by</th>
        </tr>
      </thead>
      <tbody>
        {bag.map(({ name, kind, ref, by, size }) => (
          <tr key={name}>
            <td>{name}</td>
            <td>{kind}</td>
            <td>{isBlobHash(ref) ? fileWording(size) : <ValueText value={ref} />}</td>
            <td>{visitName(by)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function labelOf(visits: TestReadResult["visits"], visitId: string): string {
  const visit = visits.find(({ id }) => id === visitId);

  return visit?.label ?? visitId;
}
