import { createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, hkdfSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isSealingKey, sealFor, sealingKeyId, type SealedValue } from "./sealing.js";

const VECTOR = JSON.parse(readFileSync(new URL("./testdata/sealing-vector.json", import.meta.url), "utf8")) as {
  recipientPrivateKey: string;
  sealingKey: string;
  ephemeralPrivateKey: string;
  nonce: string;
  context: { clusterId: string; secret: string; key: string };
  value: string;
  sealed: SealedValue;
};

const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");

function openAsTheAgentWould(sealed: SealedValue, context: string): string {
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(VECTOR.recipientPrivateKey, "base64")]), format: "der", type: "pkcs8" });
  const ephemeralRaw = Buffer.from(sealed.ephemeralKey, "base64");
  const shared = diffieHellman({ privateKey, publicKey: createPublicKey({ key: Buffer.concat([SPKI_PREFIX, ephemeralRaw]), format: "der", type: "spki" }) });
  const key = Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephemeralRaw, Buffer.from(VECTOR.sealingKey, "base64")]), "floor/repository-secret/v1", 32));
  const body = Buffer.from(sealed.ciphertext, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.nonce, "base64"));

  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(body.subarray(body.length - 16));

  return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8");
}

const CONTEXT = "east\nagent-secrets-acme-shop-c566806a55dcd4dd\nnpm-token";

describe("sealFor", () => {
  it("seals the vector's value to the vector's bytes when given its ephemeral key and nonce", () => {
    const sealed = sealFor(VECTOR.sealingKey, VECTOR.value, VECTOR.context, { ephemeralPrivateKey: Buffer.from(VECTOR.ephemeralPrivateKey, "base64"), nonce: Buffer.from(VECTOR.nonce, "base64") });

    expect(sealed).toEqual(VECTOR.sealed);
  });

  it("seals a value the holder of the private key reads back, with a fresh ephemeral key and nonce each time", () => {
    const first = sealFor(VECTOR.sealingKey, "npm_s3cret", VECTOR.context);
    const second = sealFor(VECTOR.sealingKey, "npm_s3cret", VECTOR.context);

    expect({ read: openAsTheAgentWould(first, CONTEXT), sameEphemeralKey: second.ephemeralKey === first.ephemeralKey, sameNonce: second.nonce === first.nonce }).toEqual({ read: "npm_s3cret", sameEphemeralKey: false, sameNonce: false });
  });

  it("names the key it sealed for by the first 16 hex characters of its SHA-256", () => {
    const sealed = sealFor(VECTOR.sealingKey, "x", VECTOR.context);

    expect({ keyId: sealed.keyId, hex16: /^[0-9a-f]{16}$/.test(sealed.keyId) }).toEqual({ keyId: sealingKeyId(VECTOR.sealingKey), hex16: true });
  });

  it.each(["west\nagent-secrets-acme-shop-c566806a55dcd4dd\nnpm-token", "east\nagent-secrets-acme-docs-0000000000000000\nnpm-token", "east\nagent-secrets-acme-shop-c566806a55dcd4dd\nlicense-key"])(
    "cannot be opened as %j, another cluster, Secret or key than it was sealed for",
    (moved) => {
      const sealed = sealFor(VECTOR.sealingKey, "npm_s3cret", VECTOR.context);

      expect(() => openAsTheAgentWould(sealed, moved)).toThrow();
    },
  );

  it("holds none of the value's text in what it answers", () => {
    const sealed = sealFor(VECTOR.sealingKey, "npm_s3cret", VECTOR.context);

    const readable = JSON.stringify(sealed) + Buffer.from(sealed.ciphertext, "base64").toString("latin1");

    expect(readable).not.toContain("npm_s3cret");
  });
});

describe("isSealingKey", () => {
  it.each([
    { label: "the vector's key", key: VECTOR.sealingKey, valid: true },
    { label: "an empty text", key: "", valid: false },
    { label: "31 bytes", key: Buffer.alloc(31).toString("base64"), valid: false },
    { label: "text that is no base64", key: "not a key at all, not a key at all, not a k=", valid: false },
  ])("answers $valid for $label", ({ key, valid }) => {
    expect(isSealingKey(key)).toBe(valid);
  });
});
