import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./floor.js";
import { reapTables } from "./reap-table.js";

describe.each(floorBackends)("an upload for a person's visit under the reap on $name", (backend) => {
  const { waiting, upload, read, close } = reapTables(backend);

  afterAll(close);
  testModel({ checkFile: new URL("reap.maude", import.meta.url), module: "SWEEP-REAP-REPLAY" }, waiting, read);
  testModel({ checkFile: new URL("upload.maude", import.meta.url), module: "SWEEP-UPLOAD-REPLAY", requests: ["sweepUploadLeft"], forbiddenSteps: false }, upload, read);
});
