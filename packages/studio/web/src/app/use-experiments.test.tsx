// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { StudioConnection } from "@/socket/studio-connection";
import { useExperiments } from "./use-experiments";

describe("useExperiments", () => {
  it("reports experiments unreadable as the problem when the list is refused", async () => {
    const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });

    studio.listExperiments = () => Promise.reject(new Error("experiments unreadable"));
    const { result } = renderHook(() => useExperiments(studio, null));

    await waitFor(() => expect(result.current.problem).toBe("experiments unreadable"));
  });
});
