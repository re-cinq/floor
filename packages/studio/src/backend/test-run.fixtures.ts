import type { CollectionFile } from "@re-cinq/floor-pipeline";

const REVIEW_LOOP_LINE = `line:
  id: review-loop
  entry: write
  exit: done
  fail: abandoned
  args:
    topic:
      kind: value
      subject: true
  nodes:
    - id: write
      station: draft-writer
      bind:
        feedback: review_feedback
    - id: review
      station: reviewer
    - id: done
    - id: abandoned
  edges:
    - from: write
      to: review
      on: success
    - from: write
      to: abandoned
      on: failed
    - from: review
      to: done
      on: approved
    - from: review
      to: write
      on: changes_requested
      iteration_max: 3
stations:
  draft-writer:
    description: An agent drafts a short text about the topic and addresses the reviewer's feedback.
    kind: agent
    agent_definition: draft-writer
    outcomes:
      - success
      - failed
    outcome_descriptions:
      success: The draft is written to draft.md.
    needs:
      - name: topic
        kind: value
      - name: feedback
        kind: value
        optional: true
        fresh: true
    produces:
      - name: draft
        kind: file
        path: draft.md
  reviewer:
    description: A person reads the draft and approves it or asks for changes.
    kind: human
    outcomes:
      - approved
      - changes_requested
    needs:
      - name: draft
        kind: file
    produces:
      - name: review_feedback
        kind: value
`;

const DRAFT_WRITER_AGENT = `---
model: claude-sonnet-5-5
image: \${AGENT_IMAGE}
timeout_minutes: 10
config:
  max_turns: 10
---
Write a short draft about {topic} into the file {draft_path}.

If there is feedback, address it: {feedback}

When the file is written, end your reply with this line on its own:

LORE_NODE_RESULT: success
`;

export const REVIEW_LOOP_COLLECTION: readonly CollectionFile[] = [
  { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_LINE },
  { path: "review-loop/agents/draft-writer.md", text: DRAFT_WRITER_AGENT },
];

const TOPIC_ARG = "    topic:\n      kind: value\n      subject: true\n";

/** The review-loop collection whose line also takes the git arg repo and the file arg brief at start. */
export const REPO_AND_BRIEF_COLLECTION: readonly CollectionFile[] = [
  { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_LINE.replace(TOPIC_ARG, `${TOPIC_ARG}    repo:\n      kind: git\n    brief:\n      kind: file\n`) },
  { path: "review-loop/agents/draft-writer.md", text: DRAFT_WRITER_AGENT },
];

const REVIEWER_FEEDBACK_PRODUCE = "      - name: review_feedback\n        kind: value\n";

/** The review-loop collection whose reviewer also produces the file annotated.md as annotated. */
export const ANNOTATING_REVIEWER_COLLECTION: readonly CollectionFile[] = [
  { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_LINE.replace(REVIEWER_FEEDBACK_PRODUCE, `${REVIEWER_FEEDBACK_PRODUCE}      - name: annotated\n        kind: file\n        path: annotated.md\n`) },
  { path: "review-loop/agents/draft-writer.md", text: DRAFT_WRITER_AGENT },
];

const ANNOTATED_NEED_ANCHOR = "        optional: true\n        fresh: true\n";

/** The annotating review-loop collection whose draft-writer also needs the file annotated. */
export const REQUIRED_ANNOTATION_COLLECTION: readonly CollectionFile[] = ANNOTATING_REVIEWER_COLLECTION.map((file) => ({
  ...file,
  text: file.text.replace(ANNOTATED_NEED_ANCHOR, `${ANNOTATED_NEED_ANCHOR}      - name: annotated\n        kind: file\n        optional: true\n        fresh: true\n`),
}));

/** The annotating review-loop collection with annotated declared at ../../escape.md. */
export const ESCAPING_REVIEWER_COLLECTION: readonly CollectionFile[] = ANNOTATING_REVIEWER_COLLECTION.map((file) => ({ ...file, text: file.text.replace("path: annotated.md", "path: ../../escape.md") }));

/** The annotating review-loop collection whose annotated declares no path. */
export const PATHLESS_ANNOTATING_COLLECTION: readonly CollectionFile[] = ANNOTATING_REVIEWER_COLLECTION.map((file) => ({ ...file, text: file.text.replace("        path: annotated.md\n", "") }));

/** The review-loop collection whose reviewer also produces the value review_mode (links_only or whole_diff) and the file evidence at evidence.json, both optional needs of draft-writer. */
export const MOCKABLE_REVIEW_COLLECTION: readonly CollectionFile[] = REVIEW_LOOP_COLLECTION.map((file) => ({ ...file, text: withModeAndEvidence(file.text) }));

function withModeAndEvidence(lineText: string): string {
  const producing = lineText.replace(REVIEWER_FEEDBACK_PRODUCE, `${REVIEWER_FEEDBACK_PRODUCE}      - name: review_mode\n        kind: value\n        enum: [links_only, whole_diff]\n      - name: evidence\n        kind: file\n        path: evidence.json\n`);

  return producing.replace(ANNOTATED_NEED_ANCHOR, `${ANNOTATED_NEED_ANCHOR}      - name: review_mode\n        kind: value\n        optional: true\n      - name: evidence\n        kind: file\n        optional: true\n`);
}

const REVIEW_NODE ="    - id: review\n      station: reviewer\n";

/** The review-loop collection whose node review pins station reviewer@abc123. */
export const PINNED_REVIEWER_COLLECTION: readonly CollectionFile[] = [
  { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_LINE.replace(REVIEW_NODE, "    - id: review\n      station: reviewer@abc123\n") },
  { path: "review-loop/agents/draft-writer.md", text: DRAFT_WRITER_AGENT },
];

/** The review-loop collection whose node review is also answered by the event review.answered with decision approved. */
export const EVENT_REVIEW_COLLECTION: readonly CollectionFile[] = [
  { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_LINE.replace(REVIEW_NODE, `${REVIEW_NODE}      reports:\n        - on: review.answered\n          when:\n            decision: approved\n          outcome: approved\n`) },
  { path: "review-loop/agents/draft-writer.md", text: DRAFT_WRITER_AGENT },
];

const reviewLoopDraftingAt = (draftPath: string): readonly CollectionFile[] => REVIEW_LOOP_COLLECTION.map((file) => ({ ...file, text: file.text.replace("path: draft.md", `path: ${draftPath}`) }));

/** The review-loop collection whose draft-writer produces draft at ../../escape.md. */
export const ESCAPING_WRITER_COLLECTION: readonly CollectionFile[] = reviewLoopDraftingAt("../../escape.md");

/** The review-loop collection whose draft-writer produces draft at notes/draft.md. */
export const NOTES_WRITER_COLLECTION: readonly CollectionFile[] = reviewLoopDraftingAt("notes/draft.md");

const SERVICE_LINE = `line:
  id: service-line
  entry: build
  exit: done
  fail: stopped
  nodes:
    - id: build
      station: builder
    - id: done
    - id: stopped
  edges:
    - from: build
      to: done
      on: success
    - from: build
      to: stopped
      on: failed
stations:
  builder:
    description: A worker of yours builds the digest.
    kind: service
    outcomes:
      - success
      - failed
    needs: []
    produces: []
`;

/** The line text with a value arg ticket, its subject, which a floor needs to refuse a second run for the same thing. */
export const withTicketArg = (text: string): string => text.replace("  nodes:\n", "  args:\n    ticket:\n      kind: value\n      subject: true\n  nodes:\n");

/** A collection whose line service-line opens with the service station builder, reporting success or failed. */
export const SERVICE_LINE_COLLECTION: readonly CollectionFile[] = [{ path: "service-line/assembly-line.yaml", text: SERVICE_LINE }];

/** The service-line collection whose node build is also answered by the event build.done with status ok, outcome success. */
export const SERVICE_EVENT_COLLECTION: readonly CollectionFile[] = [
  { path: "service-line/assembly-line.yaml", text: SERVICE_LINE.replace("      station: builder\n", "      station: builder\n      reports:\n        - on: build.done\n          when:\n            status: ok\n          outcome: success\n") },
];

/** The service-line collection whose builder produces the value digest, a required need of the person's node publish after success. */
export const DIGEST_SERVICE_COLLECTION: readonly CollectionFile[] = [
  {
    path: "service-line/assembly-line.yaml",
    text: SERVICE_LINE.replace("    - id: done\n", "    - id: publish\n      station: publisher\n    - id: done\n")
      .replace("      to: done\n      on: success\n", "      to: publish\n      on: success\n    - from: publish\n      to: done\n      on: approved\n")
      .replace("    produces: []\n", "    produces:\n      - name: digest\n        kind: value\n  publisher:\n    description: A person publishes the digest.\n    kind: human\n    outcomes:\n      - approved\n    needs:\n      - name: digest\n        kind: value\n    produces: []\n"),
  },
];

/** The digest service collection whose builder also produces the file evidence at evidence.json, a required need of the person's node publish. */
export const EVIDENCE_SERVICE_COLLECTION: readonly CollectionFile[] = DIGEST_SERVICE_COLLECTION.map((file) => ({ ...file, text: withEvidenceFile(file.text) }));

function withEvidenceFile(lineText: string): string {
  const producedEvidence = lineText.replace("      - name: digest\n        kind: value\n  publisher:", "      - name: digest\n        kind: value\n      - name: evidence\n        kind: file\n        path: evidence.json\n  publisher:");

  return producedEvidence.replace("    needs:\n      - name: digest\n        kind: value\n", "    needs:\n      - name: digest\n        kind: value\n      - name: evidence\n        kind: file\n");
}

/** The service-line collection whose builder produces the file notes. */
export const NOTES_SERVICE_COLLECTION: readonly CollectionFile[] = [
  { path: "service-line/assembly-line.yaml", text: SERVICE_LINE.replace("    produces: []\n", "    produces:\n      - name: notes\n        kind: file\n") },
];

const GREET_LINE = `line:
  id: greet
  entry: greeting
  exit: done
  fail: stopped
  args:
    name:
      kind: value
  nodes:
    - id: greeting
      station: greeter
    - id: done
    - id: stopped
  edges:
    - from: greeting
      to: done
      on: success
    - from: greeting
      to: stopped
      on: failed
stations:
  greeter:
    description: A worker of yours greets the name.
    kind: service
    outcomes:
      - success
      - failed
    needs:
      - name: name
        kind: value
    produces: []
`;

/** The service-line collection plus the line greet, which takes the required value arg name at start. */
export const GREET_COLLECTION: readonly CollectionFile[] = [...SERVICE_LINE_COLLECTION, { path: "greet/assembly-line.yaml", text: GREET_LINE }];
