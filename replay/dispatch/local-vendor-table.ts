// From each rule of local-vendor.maude to the step of the replay that does it.
import type { FloorBackend } from "../blobs/floor.js";
import { LocalVendorReplay, type Visit } from "./local-vendor-replay.js";

export function localVendorTable(backend: FloorBackend) {
  let replay: LocalVendorReplay | undefined;

  const close = async () => {
    await replay?.close();
    replay = undefined;
  };

  const start = async (visitDispatch: [Visit, string][]) => {
    await close();
    replay = await LocalVendorReplay.open(backend, visitDispatch[0]![0]);
  };

  // A launch that finds no command is a launch that fails, so both rules are the one call.
  const fails = () => replay!.answer();

  const claims = () => replay!.tick();

  return {
    close,
    read: () => replay!.read(),
    table: { start, "dispatch-worker-claims": claims, "local-agents-have-no-command": fails, "dispatch-launch-fails-back": fails },
  };
}
