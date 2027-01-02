import { replayHumanModel } from "./human-replays.js";
import { waitingTable } from "./human-table.js";

replayHumanModel({ name: "waiting", title: "a person completes the human visits", requests: [], tableOf: waitingTable });
