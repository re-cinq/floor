import { replayHumanModel } from "./human-replays.js";
import { eventTable } from "./human-table.js";

replayHumanModel({ name: "events", title: "events answer for a person", requests: ["humanEventDue"], tableOf: eventTable });
