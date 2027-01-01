import { SHARED_LEFT_OUT, replayHumanModel } from "./human-replays.js";
import { startTable } from "./human-table.js";

replayHumanModel({ name: "starts", title: "starts by hand while the run waits", requests: ["humanHandStartLeft"], leftOut: SHARED_LEFT_OUT, tableOf: startTable });
