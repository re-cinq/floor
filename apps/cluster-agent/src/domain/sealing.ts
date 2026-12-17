// The cluster agent's half of a sealed secret value: it makes an X25519 key pair when it starts, tells the floor the public half, and alone can open what the floor seals for it. The private half is held in memory and nowhere else, so a value sealed before a restart cannot be opened after it and is set again. The format is written out in apps/api/src/sealing.ts.
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, type KeyObject } from "node:crypto";
import type { SealedSecretValue } from "@re-cinq/floor-contracts";

export interface SealContext {
  clusterId: string;
  secret: string;
  key: string;
}

export interface SealingKeys {
  /** The raw public key in base64: what the floor seals a value for. */
  sealingKey: string;
  /** The first 16 hex characters of the SHA-256 of the public key. */
  keyId: string;
  /** The value, or a throw when it was sealed for another key, cluster, Secret or key name, or was altered. */
  open(sealed: SealedSecretValue, context: SealContext): string;
}

const LABEL = "floor/repository-secret/v1";
const RAW_KEY_BYTES = 32;
const TAG_BYTES = 16;
const KEY_ID_LENGTH = 16;
const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");

/** A fresh pair, or the pair of the raw private key given, which only a test gives. */
export function createSealingKeys(privateRaw?: Buffer): SealingKeys {
  const privateKey = privateRaw ? createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, privateRaw]), format: "der", type: "pkcs8" }) : generateKeyPairSync("x25519").privateKey;
  const publicRaw = rawPublicOf(privateKey);

  return { sealingKey: publicRaw.toString("base64"), keyId: createHash("sha256").update(publicRaw).digest("hex").slice(0, KEY_ID_LENGTH), open: (sealed, context) => opened(privateKey, publicRaw, sealed, context) };
}

function rawPublicOf(privateKey: KeyObject): Buffer {
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });

  return spki.subarray(spki.length - RAW_KEY_BYTES);
}

function opened(privateKey: KeyObject, publicRaw: Buffer, sealed: SealedSecretValue, { clusterId, secret, key }: SealContext): string {
  const ephemeralRaw = Buffer.from(sealed.ephemeralKey, "base64");
  const shared = diffieHellman({ privateKey, publicKey: createPublicKey({ key: Buffer.concat([SPKI_PREFIX, ephemeralRaw]), format: "der", type: "spki" }) });
  const derived = Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephemeralRaw, publicRaw]), LABEL, RAW_KEY_BYTES));
  const body = Buffer.from(sealed.ciphertext, "base64");
  const decipher = createDecipheriv("aes-256-gcm", derived, Buffer.from(sealed.nonce, "base64"));

  decipher.setAAD(Buffer.from([clusterId, secret, key].join("\n"), "utf8"));
  decipher.setAuthTag(body.subarray(body.length - TAG_BYTES));

  return Buffer.concat([decipher.update(body.subarray(0, body.length - TAG_BYTES)), decipher.final()]).toString("utf8");
}
