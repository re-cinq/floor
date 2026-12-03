import type { IncomingMessage, ServerResponse } from "node:http";
import type { ZodError, ZodType } from "zod";
import { answerBadRequest } from "./floor-answers.js";

const NOT_JSON = Symbol("not json");

export interface BodyRule<Body> {
  schema: ZodType<Body>;
  invalidDetail: string;
}

export async function answerBody<Body>(request: IncomingMessage, response: ServerResponse, { schema, invalidDetail }: BodyRule<Body>, answer: (body: Body) => void | Promise<void>): Promise<void> {
  const text = (await bytesOf(request)).toString("utf8");
  const payload: unknown = text === "" ? undefined : parseJson(text);
  const parsed = schema.safeParse(payload);

  if (payload === NOT_JSON) return answerBadRequest(response, "Invalid request payload JSON format");
  if (!parsed.success) return answerBadRequest(response, invalidDetail, issuesOf(parsed.error));
  await answer(parsed.data);
}

export function issuesOf({ issues }: ZodError): string[] {
  return issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return NOT_JSON;
  }
}

export async function bytesOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) chunks.push(chunk as Buffer);

  return Buffer.concat(chunks);
}
