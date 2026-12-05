import type { GivenNeed } from "../protocol.js";
import type { OutcomeField } from "../test-run/outcome-fields.js";
import type { ReportAction } from "../test-run/stand-in-actions.js";

export interface MockPromptInput {
  stationDescription?: string;
  action: ReportAction;
  given: GivenNeed[];
}

export function mockPromptOf({ stationDescription, action, given }: MockPromptInput): string {
  return [
    ...(stationDescription === undefined ? [] : [`Station: ${stationDescription}`]),
    outcomeLineOf(action.outcome, action.description),
    "Fields to answer with:",
    ...action.fields.map(fieldLineOf),
    ...(action.others.length === 0 ? [] : ["Other outputs, read by no later station:", ...action.others.map(fieldLineOf)]),
    "Given to the station:",
    ...given.map(givenLineOf),
    'Put each value field\'s text under "produced" and each file field\'s whole text under "files"; make the content up, only the format is checked.',
    'Reply with ONE JSON object {"produced": {...}, "files": {...}} and nothing else.',
  ].join("\n");
}

function outcomeLineOf(outcome: string, description: string | undefined): string {
  return description === undefined ? `Outcome: ${outcome}` : `Outcome: ${outcome} - ${description}`;
}

function fieldLineOf(field: OutcomeField): string {
  const notes = [field.description, isJsonFile(field) ? "The text must be JSON." : undefined].filter(Boolean).join(" ");

  return `- ${field.name} (${traitsOf(field).join(", ")})${notes === "" ? "" : `: ${notes}`}`;
}

function traitsOf(field: OutcomeField): string[] {
  const kind = field.path === undefined ? field.kind : `${field.kind} ${field.path}`;
  const allowed = field.enum === undefined ? [] : [`allowed: ${field.enum.join(", ")}`];

  return [kind, field.required ? "required" : "optional", ...allowed];
}

function isJsonFile({ path }: OutcomeField): boolean {
  return path?.endsWith(".json") === true;
}

function givenLineOf(need: GivenNeed): string {
  return `- ${need.name}: ${givenTextOf(need)}`;
}

function givenTextOf(need: GivenNeed): string {
  if (need.missing) {
    return "(missing)";
  }

  if (need.binary) {
    return "(binary, not shown)";
  }

  if (need.unreadable !== undefined) {
    return `(unreadable: ${need.unreadable})`;
  }

  return need.cut ? `${need.text} (cut)` : (need.text ?? need.ref);
}
