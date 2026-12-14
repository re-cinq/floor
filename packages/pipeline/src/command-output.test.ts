import { describe, expect, it } from "vitest";
import { messageOf } from "./command-output.js";

describe("messageOf", () => {
  it("returns the message when the error is an Error", () => {
    expect(messageOf(new Error("no such file"))).toEqual("no such file");
  });

  it("returns the text when a string is thrown", () => {
    expect(messageOf("boom")).toEqual("boom");
  });
});
