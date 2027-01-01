// A station whose description alone is put again, and what its catalog holds of the versions.
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

const NOW = new Date("2026-01-01T00:00:00Z");
const REWORDED = "Writes the draft again.";
const STATION = { kind: "service", description: "Writes the draft.", outcomes: ["success"], needs: [], produces: [] };

export class RewordedReplay {
  private asked: string[] = ["first"];
  private storedOn: [string, number][] = [];

  private constructor(private readonly floor: ReplayedFloor) {}

  static async open(backend: FloorBackend): Promise<RewordedReplay> {
    const floor = await backend.empty(() => NOW);

    await floor.definitions.put("station", "first", STATION);

    return new RewordedReplay(floor);
  }

  async reword(): Promise<void> {
    await call(this.floor, { method: "PUT", url: "/stations/first", payload: { ...STATION, description: REWORDED } });
    const versions = (await this.floor.definitions.versions<{ description: string }>("station", "first")).reverse();
    const index = versions.findIndex(({ body }) => body.description === REWORDED);

    this.storedOn = index < 0 ? [] : [["first", index + 1]];
    this.asked = [];
  }

  async publish(): Promise<void> {
    await this.floor.definitions.put("station", "first", { ...STATION, outcomes: ["success", "failed"] });
  }

  async read() {
    const versions = await this.floor.definitions.versions("station", "first");

    return { descriptionPutAsked: this.asked, descriptionStored: this.storedOn, stationLatest: [["first", versions.length]] };
  }
}
