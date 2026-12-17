import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SealedSecretValue } from "@re-cinq/floor-contracts";
import { createSealingKeys, type SealContext } from "./sealing.js";

const VECTOR = JSON.parse(readFileSync(new URL("../../../api/src/testdata/sealing-vector.json", import.meta.url), "utf8")) as {
  recipientPrivateKey: string;
  sealingKey: string;
  context: SealContext;
  value: string;
  sealed: SealedSecretValue;
};

const keys = createSealingKeys(Buffer.from(VECTOR.recipientPrivateKey, "base64"));

describe("createSealingKeys", () => {
  it("opens the value the api sealed in the shared vector", () => {
    expect(keys.open(VECTOR.sealed, VECTOR.context)).toBe(VECTOR.value);
  });

  it("answers the vector's public key and the key id the api sealed under", () => {
    expect({ sealingKey: keys.sealingKey, keyId: keys.keyId }).toEqual({ sealingKey: VECTOR.sealingKey, keyId: VECTOR.sealed.keyId });
  });

  it.each([
    { label: "another cluster", context: { ...VECTOR.context, clusterId: "west" } },
    { label: "another Secret", context: { ...VECTOR.context, secret: "agent-secrets-acme-docs-0000000000000000" } },
    { label: "another key", context: { ...VECTOR.context, key: "license-key" } },
  ])("refuses to open the vector for $label", ({ context }) => {
    expect(() => keys.open(VECTOR.sealed, context)).toThrow();
  });

  it("refuses a ciphertext with one byte changed", () => {
    const body = Buffer.from(VECTOR.sealed.ciphertext, "base64");

    body[0] ^= 1;

    expect(() => keys.open({ ...VECTOR.sealed, ciphertext: body.toString("base64") }, VECTOR.context)).toThrow();
  });

  it("refuses the vector with a key pair made for another start of the agent", () => {
    expect(() => createSealingKeys().open(VECTOR.sealed, VECTOR.context)).toThrow();
  });

  it("makes a different pair at every start", () => {
    expect(createSealingKeys().sealingKey).not.toBe(createSealingKeys().sealingKey);
  });
});
