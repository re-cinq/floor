// Seals a value for one cluster agent, so the floor can queue it without being able to read it back. The format, which apps/cluster-agent/src/domain/sealing.ts opens: an ephemeral X25519 key agrees a secret with the agent's public key, HKDF-SHA256 (salt: both public keys; info: the label below) makes an AES-256-GCM key of it, and the context is authenticated with the value, so a sealed value cannot be moved to another cluster, Secret or key. See docs/decisions.md, "A repository's secrets are changed through the floor".
import { createCipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from "node:crypto";

export interface SealedValue {
  /** Which key of the agent this was sealed for: the first 16 hex characters of the SHA-256 of its public key. */
  keyId: string;
  ephemeralKey: string;
  nonce: string;
  /** The ciphertext with its 16-byte tag after it. */
  ciphertext: string;
}

export interface SealContext {
  clusterId: string;
  secret: string;
  key: string;
}

/** What the seal is made with beyond the recipient: fresh for every value, and injectable so a test can pin the bytes. */
export interface SealEntropy {
  /** A raw X25519 private key, 32 bytes. */
  ephemeralPrivateKey?: Buffer;
  nonce?: Buffer;
}

const LABEL = "floor/repository-secret/v1";
const RAW_KEY_BYTES = 32;
const NONCE_BYTES = 12;
const KEY_ID_LENGTH = 16;
const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");

/** Whether the text is a raw X25519 public key in base64 that a value can be sealed for, which is what a cluster agent reports. A point of low order is refused here, where its cluster hears of it, because the key agreement refuses it and a set would otherwise fail for every cluster at once. */
export function isSealingKey(sealingKey: string): boolean {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(sealingKey) || Buffer.from(sealingKey, "base64").length !== RAW_KEY_BYTES) return false;

  try {
    diffieHellman({ privateKey: generateKeyPairSync("x25519").privateKey, publicKey: publicKeyOf(Buffer.from(sealingKey, "base64")) });

    return true;
  } catch {
    return false;
  }
}

function publicKeyOf(raw: Buffer): KeyObject {
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
}

export function sealingKeyId(sealingKey: string): string {
  return createHash("sha256").update(Buffer.from(sealingKey, "base64")).digest("hex").slice(0, KEY_ID_LENGTH);
}

export function sealFor(sealingKey: string, value: string, context: SealContext, entropy: SealEntropy = {}): SealedValue {
  const recipientRaw = Buffer.from(sealingKey, "base64");
  const ephemeral = ephemeralPair(entropy.ephemeralPrivateKey);
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: publicKeyOf(recipientRaw) });
  const key = Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephemeral.publicRaw, recipientRaw]), LABEL, RAW_KEY_BYTES));
  const nonce = entropy.nonce ?? randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);

  cipher.setAAD(Buffer.from(sealContext(context), "utf8"));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]);

  return { keyId: sealingKeyId(sealingKey), ephemeralKey: ephemeral.publicRaw.toString("base64"), nonce: nonce.toString("base64"), ciphertext: body.toString("base64") };
}

/** What is authenticated with a value: none of the three may hold a line break, which a cluster id, a Secret's name and its key never do. */
export function sealContext({ clusterId, secret, key }: SealContext): string {
  return [clusterId, secret, key].join("\n");
}

function ephemeralPair(privateRaw: Buffer | undefined): { privateKey: KeyObject; publicRaw: Buffer } {
  const privateKey = privateRaw ? createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, privateRaw]), format: "der", type: "pkcs8" }) : generateKeyPairSync("x25519").privateKey;
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });

  return { privateKey, publicRaw: spki.subarray(spki.length - RAW_KEY_BYTES) };
}
