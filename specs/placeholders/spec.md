# Placeholders

A placeholder is a name in braces that is replaced with a value. This spec says which placeholders a start template and an agent's prompt may hold, what each is replaced with and when, what a placeholder with nothing to fill it does, and which start templates refuse a start. The website's page [placeholders](../../website/src/content/docs/specs/placeholders.md) holds the details, the design page [assembly_run_storage](../../docs/assembly_run_storage.md) says the same in its sections "Templates" and "The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod", and [decisions](../../docs/decisions.md) says why a prompt is told where things are and why the receiver flattens a payload. That every key of `start.args` must be a declared argument is in [assembly-lines](../assembly-lines/spec.md), what a station needs and produces and how the bag fills a need are in [station-contract](../station-contract/spec.md), what the brief of a visit holds is in [agent-pods](../agent-pods/spec.md), and how a run starts and walks is in [runs](../runs/spec.md).

## Start templates

- A value of a line's `start.args` is a template, and when an event starts a run each `{name}` in it is replaced with the payload's field of that name, which gives one argument of the run.
- A name in a start template is a letter or `_`, followed by letters, digits and `_`.
- A start template reads only the top-level fields of the payload, so a field inside an object is not there to fill it.
- When the payload has no field that a start template names, the run does not start and the event keeps the reason `line "<id>": a template names {x}, which is not there to fill it`.
- When the field a start template names is an object, a list or null, the run does not start and the event keeps the reason `line "<id>": {x} is not text, a number or a boolean`.
- When a filled value is over 4096 bytes, the run does not start and the event keeps the reason `line "<id>": a rendered value is over 4096 bytes`.
- A start template has no way to write a literal `{name}`: every `{name}` in it is a placeholder, and one that the payload cannot fill refuses the start.
- The bound of 4096 bytes is on the whole value after filling, so a template with no placeholder that is longer than 4096 bytes refuses the start too.
- A field is put into a start template as its text with nothing escaped, so a number and a boolean are written as they read.

## Filling a prompt

- The values that fill the `{name}`s of an agent's prompt are fixed as the parameters of a visit when the visit opens at a node that runs the agent.
- The floor never renders the prompt of a visit that runs in a pod: it hands over the prompt as written and the parameters of the visit, and the ai-agent-subsystem renders the prompt once, in the pod.
- A name in a prompt placeholder starts with a letter or `_`, which letters, digits, `_`, `.` and `-` follow.
- A placeholder with nothing to fill it is left in the prompt as written, so `{previous_error}` stays as that text on the first visit of a node.
- Nothing is escaped in a prompt: a value is put in as it is.
- The floor never fills a `${NAME}` in a prompt: the command of a visit on the host is given it as written, and so is the `AgentDefinition` of a visit in a pod. ([validated by fills {run_id} while leaving ${run_id} and unknown placeholders as written](../../packages/agent-runner/src/render-prompt.acceptance.test.ts#L9), [validated by gives the CLI the prompt run-1 beside ${run_id} when the prompt is {run_id} beside ${run_id} and run_id is run-1](../../packages/agent-runner/src/local-cli-launcher.test.ts#L265), [validated by keeps the prompt Echo ${run_id} as written on the AgentDefinition when run_id is run-1](../../apps/cluster-agent/src/domain/agent-triple-recipe.test.ts#L41))
- No placeholder has conditions, loops or defaults, and a template is filled in a single pass.
- For a visit that runs on the host and not in a pod, the launcher renders the prompt itself, `{<need>_path}` is the path under the folder of the visit and not under `/workspace`, and the rendered prompt is posted to the sink as a `prompt` event cut to fit 64 KiB.

## What a prompt placeholder is replaced with

- `{<need>}` is replaced with the text of the `value` need of that name.
- `{<need>_path}` is replaced with the full path under `/workspace` at which a `file` need or a `git` need of that name is in the pod.
- `{<produce>_path}` is replaced with the full path under `/workspace` at which the agent writes a produce of that name that has a `path`.
- `{run_id}`, `{line_id}` and `{node_id}` are replaced with the run, its line and the node of the visit.
- `{previous_error}` is replaced with the error of the last failed visit at the same node, cut to 2500 characters at most.
- `{previous_failures}` is replaced with the errors of up to three failed visits at the same node, newest first, with a line of `---` between them.
- In the body of a fan-out, `{item}` is replaced with the entry of the list that the branch of the visit runs for.
- When a `value` need and a path have the same name, the placeholder is replaced with the `value` need.
- A placeholder names a need by the name the station gives it and not by the name the bag holds the item under, so with a `bind` of `target` to `repo` the prompt says `{target_path}`.
- An argument of the line is filled in a prompt only when the station lists it as a need.
- A visit with a `git` need is given the parameters `git_credential` and `git_credential_url` for the credential helper of the clone, and these two names are the floor's own.
- `{run_id}`, `{line_id}` and `{node_id}` give way to a `value` need of the same name.
- No `{<name>_path}` is given for a need or a produce whose path leads out of `/workspace`, and a `file` need or a `git` need with no `path` is placed at its own name.
- `{previous_failures}` leaves out a failed visit that recorded no error before it takes the newest three.
- `{previous_error}` and `{previous_failures}` are filled from every failed visit of the node in the run, also from those before a start by hand or a reopening, and only for a visit of an agent station.

## The needs the floor fills

- The needs `previous_error` and `previous_failures` are the floor's to fill, so a station may list one as a need, `optional` or not, and its visit opens. ([validated by accepts a required "%s", which the floor treats as optional](../../packages/assembly-lines/src/line-run-ends.test.ts#L98), [validated by accepts an optional "previous_error"](../../packages/assembly-lines/src/line-run-ends.test.ts#L102), [validated by opens the first visit with an optional "previous_error"](../../packages/store/src/assembly-run-store-failure-needs.test.ts#L70), [validated by opens the retry with "lint failed" as $name](../../packages/store/src/assembly-run-store-failure-needs.test.ts#L92))
- The failures are added to the needs of a visit before its needs are judged, and a visit with no earlier failure at its node opens without them. ([validated by opens the first visit with no $name](../../packages/store/src/assembly-run-store-failure-needs.test.ts#L64), [validated by opens the retry with "lint failed" as $name](../../packages/store/src/assembly-run-store-failure-needs.test.ts#L92), [validated by opens the retry with "lint failed" as "why" bound as previous_error](../../packages/store/src/assembly-run-store-failure-needs.test.ts#L106), [validated by opens "second" with no previous_error after "lint failed" at the node "review"](../../packages/store/src/assembly-run-store-failure-needs.test.ts#L76))
