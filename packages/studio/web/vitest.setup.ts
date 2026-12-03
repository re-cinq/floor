import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configure } from "@testing-library/react";
import { WebSocket } from "ws";
import "../../graph/vitest.setup";

// Page tests wait on a real backend and fake agents; on a machine busy with other work, a file's cold first test (jsdom, React, graph layout) can take several seconds to show a frame.
const PAGE_WAIT_MS = 10000;

configure({ asyncUtilTimeout: PAGE_WAIT_MS });

// Under jsdom the WebSocket is jsdom's, which fires events of a class vitest has replaced and so fails on open. The page is given the `ws` client instead: a real implementation of the same API.
if (typeof window !== "undefined") {
  globalThis.WebSocket = WebSocket as unknown as typeof globalThis.WebSocket;
}

// jsdom has no HTMLDialogElement.showModal; opening is the `open` attribute.
if (typeof HTMLDialogElement !== "undefined" && !Reflect.has(HTMLDialogElement.prototype, "showModal")) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
}

// A test run remembers its start values under XDG_CONFIG_HOME; no test may write into the real home config.
process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), "floor-studio-config-"));
