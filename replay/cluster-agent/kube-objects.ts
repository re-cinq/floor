// What an in-memory Kubernetes holds and how it refuses: objects by kind and name, and the errors the Kubernetes client throws.
import { ApiException } from "@kubernetes/client-node";

export interface KubeObject {
  apiVersion?: string;
  kind?: string;
  type?: string;
  metadata: { name: string; creationTimestamp?: string; resourceVersion?: string; labels?: Record<string, string>; annotations?: Record<string, string> };
  spec?: Record<string, unknown>;
  status?: Record<string, unknown>;
  data?: Record<string, string>;
}

const REASONS: Record<number, string> = { 403: "Forbidden", 404: "NotFound", 409: "Conflict", 422: "Invalid", 500: "InternalError" };

export function kubeError(code: number, message: string): ApiException<unknown> {
  const reason = REASONS[code] ?? "Unknown";

  return new ApiException(code, reason, { kind: "Status", status: "Failure", message, reason, code }, {});
}

/** A JSON merge patch (RFC 7386): an object is merged key by key, null removes a key, anything else replaces. */
export function mergePatched(target: unknown, patch: unknown): unknown {
  if (!isRecord(patch)) return patch;
  const merged: Record<string, unknown> = isRecord(target) ? { ...target } : {};

  for (const [key, value] of Object.entries(patch)) applyKey(merged, key, value);

  return merged;
}

function applyKey(merged: Record<string, unknown>, key: string, value: unknown): void {
  if (value === null) return void delete merged[key];
  if (value !== undefined) merged[key] = mergePatched(merged[key], value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether the labels answer a selector of `key` or `key=value` terms, comma-separated. */
export function selected(labels: Record<string, string> = {}, selector?: string): boolean {
  const terms = selector ? selector.split(",") : [];

  return terms.every((term) => {
    const [key = "", ...values] = term.split("=");

    return values.length === 0 ? key in labels : labels[key] === values[0];
  });
}

/** What the server keeps of a body it was sent: JSON, so an undefined field is no field. */
export function asStored<Value>(value: Value): Value {
  return JSON.parse(JSON.stringify(value)) as Value;
}
