// The three rules of a put are one call, PUT /migrations/{name}; what the floor remembers is read from GET /migrations.
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

type Put = [name: string, sum: string];

const SHA256_LENGTH = 64;
const SHA256: Record<string, string> = { first: "a".repeat(SHA256_LENGTH), changed: "b".repeat(SHA256_LENGTH) };

interface Remembered {
  items: { id: string; body: { sha256: string } }[];
}

export function putsTable(backend: FloorBackend) {
  let floor: ReplayedFloor;
  let left: Put[] = [];
  let answers: [string, string, number][] = [];

  const start = async (migrationPutLeft: Put[]) => {
    floor = await backend.empty(() => new Date("2026-01-01T00:00:00Z"));
    left = migrationPutLeft;
    answers = [];
  };

  const put = async (name: string, sum: string) => {
    const due = left.findIndex(([leftName, leftSum]) => leftName === name && leftSum === sum);

    if (due < 0) return;
    left = left.toSpliced(due, 1);
    const { statusCode } = await call(floor, { method: "PUT", url: `/migrations/${name}`, payload: { sha256: SHA256[sum] } });

    answers = [...answers, [name, sum, statusCode]];
  };

  const read = async () => {
    const { result } = await call(floor, { method: "GET", url: "/migrations" });

    return {
      migrationRan: (result as Remembered).items.map(({ id, body }) => [id, sumOf(body.sha256)]),
      migrationAnswer: answers,
      migrationPutLeft: left,
    };
  };

  return {
    read,
    table: { start, "migrations-file-is-remembered": put, "migrations-same-file-is-put-again": put, "migrations-changed-file-is-refused": put },
  };
}

function sumOf(sha256: string): string {
  return Object.keys(SHA256).find((sum) => SHA256[sum] === sha256) ?? sha256;
}
