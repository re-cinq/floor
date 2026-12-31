# Placeholders

A placeholder is a name in braces that is replaced with a value. This spec says which placeholders a start template and an agent's prompt may hold, what each is replaced with and when, what a placeholder with nothing to fill it does, and which start templates refuse a start. The website's page [placeholders](../../website/src/content/docs/specs/placeholders.md) holds the details, the design page [assembly_run_storage](../../docs/assembly_run_storage.md) says the same in its sections "Templates" and "The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod", and [decisions](../../docs/decisions.md) says why a prompt is told where things are and why the receiver flattens a payload. That every key of `start.args` must be a declared argument is in [assembly-lines](../assembly-lines/spec.md), what a station needs and produces and how the bag fills a need are in [station-contract](../station-contract/spec.md), what the brief of a visit holds is in [agent-pods](../agent-pods/spec.md), and how a run starts and walks is in [runs](../runs/spec.md).

## Start templates

- A value of a line's `start.args` is a template, and when an event starts a run each `{name}` in it is replaced with the payload's field of that name, which gives one argument of the run.
- A name in a start template is a letter or `_`, followed by letters, digits and `_`.
- A start template reads only the top-level fields of the payload, so a field inside an object is not there to fill it.
- When the payload has no field that a start template names, the run does not start and the event keeps the reason `a template names {x}, which is not there to fill it`.
- When the field a start template names is an object, a list or null, the run does not start and the event keeps the reason `{x} is not text, a number or a boolean`.
- When a filled value is over 4096 bytes, the run does not start and the event keeps the reason `a rendered value is over 4096 bytes`.

## Filling a prompt

- A `{name}` in an agent's prompt is filled when a visit opens at a node that runs the agent.
- The prompt of a visit is rendered once, in the pod, by the ai-agent-subsystem from the parameters of the visit, and the floor does not render it a second time.
- A name in a prompt placeholder is made of letters, digits, `_`, `.` and `-`.
- A placeholder with nothing to fill it is left in the prompt as written, so `{previous_error}` stays as that text on the first visit of a node.
- Nothing is escaped in a prompt: a value is put in as it is.
- A `${NAME}` in a prompt is never filled, and it reaches the agent as written.
- No placeholder has conditions, loops or defaults, and a template is filled in a single pass.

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
