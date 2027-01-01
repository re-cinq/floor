// The environment of each configuration a replica of the model can have.
import { generateKeyPairSync } from "node:crypto";
import { ed25519TestKey } from "../../apps/api/src/gateway-test-keys.js";

const { privateKey: otherKindKey } = generateKeyPairSync("x25519");
const { privateKey: retiredKey } = generateKeyPairSync("ed25519");
const otherKind = otherKindKey.export({ type: "pkcs8", format: "pem" }).toString();
const privateMember = retiredKey.export({ format: "jwk" });

const SIGNING = "FLOOR_GATEWAY_SIGNING_KEY";
const RETIRED = "FLOOR_GATEWAY_RETIRED_KEYS";
const SOUND = { PORT: "0", FLOOR_SERVICE_TOKEN: "replay-service-token", FLOOR_VISIT_TOKEN_SECRET: "replay-visit-secret", [SIGNING]: ed25519TestKey().pem };

const without = (...names: string[]) => Object.fromEntries(Object.entries(SOUND).filter(([name]) => !names.includes(name)));

export const CONFIGS: Record<string, Record<string, string>> = {
  sound: SOUND,
  portTaken: SOUND,
  noGatewayKeys: without(SIGNING),
  providerWithoutToken: { ...SOUND, FLOOR_GIT_CREDENTIAL_URL: "http://127.0.0.1:1" },
  signingKeyOfOtherKind: { ...SOUND, [SIGNING]: otherKind },
  retiredKeyNotPublic: { ...SOUND, [RETIRED]: JSON.stringify([{ kty: "RSA" }]) },
  retiredKeyWithPrivateMember: { ...SOUND, [RETIRED]: JSON.stringify([privateMember]) },
  noServiceToken: without("FLOOR_SERVICE_TOKEN"),
  noVisitTokenSecret: without("FLOOR_VISIT_TOKEN_SECRET"),
  retiredKeysNotList: { ...SOUND, [RETIRED]: "{}" },
  numberNotANumber: { ...SOUND, FLOOR_POLL_MS: "soon", FLOOR_SWEEP_MS: "soon", FLOOR_REAP_MS: "soon" },
};
