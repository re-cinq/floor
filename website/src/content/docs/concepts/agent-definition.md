---
title: Agent definition
description: The model, prompt, image and limits that an agent station runs.
wordBudget: 500
sidebar:
  order: 4
---

An **agent definition** is what an `agent` [station](/floor/concepts/station/) runs. A station names it by id in `agent_definition`, and many stations can name the same one.

## What it holds

| Setting | Meaning |
| --- | --- |
| `model` | The model the agent runs on |
| `model_fallback` | A second model the run restarts on, once, when the agent CLI fails |
| `prompt` | What the agent is told. The floor keeps `{name}` as written, and the agent's pod fills it when the agent starts, from the values the visit was given |
| `image` | The container image of the pod |
| `timeout_minutes` | How long a visit may run |
| `tags` | A cluster agent claims a visit only when it offers every tag |
| `config` | Settings for the pod, such as skills, MCP servers and `max_turns` |
| `prices` | Cost per million tokens, for a model that reports tokens and no cost |

Floor holds no prices of its own. A model that reports its cost needs none, and any other needs an entry in `prices`.

The fields are in [Frontmatter](/floor/specs/agent-file/#2-frontmatter). The placeholders are in [Placeholders](/floor/specs/placeholders/#2-prompt-placeholders).

## Variants per repository

A definition can have a variant for one repository. When a run has that repository, the variant is laid over the settings by field, by key of `config` and by model of `prices`. You set variants on the floor with `PUT /agent-definitions/{id}`.

## In a collection

In a [collection](/floor/concepts/collection/), an agent is one markdown file. The frontmatter holds the settings and the body is the prompt.

```markdown
---
model: claude-sonnet-5-5
image: ${AGENT_IMAGE}
timeout_minutes: 10
---
Write one short sentence about {topic} into the file {note_path}.

LORE_NODE_RESULT: success
```

The file name is the agent's id. See [Agent file](/floor/specs/agent-file/).

## A fallback model

`model_fallback` names a second model, of any vendor. When the agent's CLI fails on `model`, for example because the vendor is down or the account is out of credit, the run starts again on the fallback model, once, from the start in a new pod. The visit reports how that second run ends, and keeps a `fallback` record saying it happened.

To give an agent one, add the line under `model` in its file:

```markdown
---
model: claude-sonnet-5-5
model_fallback: gemini-3.1-pro-preview
image: ${AGENT_IMAGE}
timeout_minutes: 10
prices:
  gemini-3.1-pro-preview: { input_per_million: 2, output_per_million: 12 }
---
```

Before you do, check:

- The cluster runs the ai-agent-subsystem v0.21.7 or later. An older one drops the field. An agent whose first model is a Gemini one needs v0.21.9, since an older one does not start the second run when the Gemini API refuses a call.
- The cluster's `agent-secrets` holds the fallback vendor's key, such as `GEMINI_API_KEY`. The pod gets both keys.
- The image can run the fallback vendor's CLI.
- A fallback model that reports tokens and no cost has an entry in `prices`. Without one, the second run's cost is left out.

A `model` that no cluster lists any more, for example one the vendor has withdrawn, does not stop the visit while the fallback can run: the run starts on `model`, fails, and starts again on the fallback.

A timeout, a killed pod or a failed setup ends the visit as before. A variant can set `model_fallback` for one repository only.
