import type { IncomingMessage } from "node:http";
import type { VisitTokens } from "../test-floor/visit-tokens.js";
import { isSameToken } from "./guard.js";

const BEARER_PREFIX = "Bearer ";

export type Credentials = { kind: "service" } | { kind: "visit"; visitId: string };

export interface CredentialSources {
  token: string;
  tokens: VisitTokens;
}

export function credentialsOf(request: IncomingMessage, { token, tokens }: CredentialSources): Credentials | undefined {
  const authorization = request.headers.authorization ?? "";
  const bearer = authorization.slice(BEARER_PREFIX.length);

  if (!authorization.startsWith(BEARER_PREFIX)) return undefined;
  if (isSameToken(bearer, token)) return { kind: "service" };
  const visitId = tokens.visitOf(bearer);

  return visitId === undefined ? undefined : { kind: "visit", visitId };
}

export const mayUse = (credentials: Credentials, { visitsToo }: { visitsToo?: true }): boolean => credentials.kind === "service" || visitsToo === true;
