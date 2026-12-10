---
title: Test a line with Studio
description: Run a real assembly line on your machine, plug in a station you are writing, and answer the rest by hand.
wordBudget: 640
sidebar:
  order: 5
---

Here you will run the `daily-digest` line from [Lore's assembly lines](https://github.com/re-cinq/lore-assembly-lines) on your machine. Its agent runs on your own CLI, a station you write takes its work from Studio, and you answer the last station by hand. You need Node 22 and one of `claude`, `codex` or `gemini`, logged in.

## 1. Open the pack

```sh
git clone https://github.com/re-cinq/lore-assembly-lines
export LORE_AGENT_IMAGE=example/agent:latest
export LORE_SKILLS_URL=https://skills.example.com/skills
npx @re-cinq/floor-studio lore-assembly-lines
```

The pack's files carry `${NAME}` placeholders that an install fills. Studio fills them from its own environment; the sidebar's environment list names each one and the files that use it. A name you leave unset stays as written: enough to draw the line, but a start refuses a field that must be a URL.

The line's refine agent runs a Gemini model. With Gemini on Vertex, also export `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION`.

Pick daily-digest in the sidebar. Collect and post are service stations; refine is an agent.

![The daily-digest line: collect, refine and post](../../../assets/studio/line.png)

## 2. Write the collect station

Save this as `digest-collect.mjs`. It stands in for the real collect station with a made-up draft:

```js title="digest-collect.mjs"
import { defineStation } from "@re-cinq/floor-station";

defineStation("digest-collect", async (brief, tools) => {
  const { channel, digest_date, digest_repos } = brief.needs;
  const draft = [`# ${channel}, ${digest_date}`, "", `- **ana**: merged 2 pull requests in ${digest_repos}; 1 open`].join("\n");
  await tools.produce("digest_draft", draft);
  return { outcome: "success" };
});
```

Start it in a second terminal:

```sh
npm install @re-cinq/floor-station
node --env-file=lore-assembly-lines/.floor-studio/floor.env --watch digest-collect.mjs
```

`floor.env` holds `FLOOR_API_URL` and `FLOOR_SERVICE_TOKEN` for the floor that Studio runs inside itself. They stay the same for this folder, and `--watch` restarts the worker on every save. The sidebar's floor server button gives the same command and shows which stations have a worker:

![The floor server dialog: the start command and each service station's worker](../../../assets/studio/floor-server.png)

## 3. Start a run

Press Start next to New run. Fill each argument, pick a workspace folder for the run's files, and leave the permission on `acceptEdits`. "Agents may use git and gh" lets an agent run both, logged in as you; the line under it says who that is.

![The start form: the arguments, who answers each station, the workspace and the permission](../../../assets/studio/start.png)

The who answers table says, before anything runs, which agent CLI and model run each agent, and whether a worker is connected for each service station. Press Start.

## 4. Follow the run

Under the graph, each visit lists its outcome, time, cost and who answered it, and the bag shows every value and file so far.

![The visits of the run and its bag](../../../assets/studio/visits.png)

Select a visit or a node to open the Inspector: what went in, the prompt and live transcript for an agent, and what came out.

![The refine agent's output](../../../assets/studio/agent-output.png)

## 5. Answer a station by hand

Nobody runs digest-post, so the run waits on it. Open its visit and the What came out tab. Pick an outcome, fill what the station produces and press Report. Mock with Claude fills the form with a made-up answer from your `claude`.

To try what your worker will send, use "As the worker sends it" below the form. It lists the worker's three requests and the `station_run.reported` event, checked as you type. Send as the worker posts it to the floor; Copy as curl gives the command.

![The answer form and the event a worker sends](../../../assets/studio/answer.png)

The run takes the success edge and finishes.

![The finished run](../../../assets/studio/settled.png)

## 6. Change it and run again

Edit `digest-collect.mjs`; the worker restarts. On the collect visit press Run again from here: a new run starts from that visit, with the visits before it copied. Edit the answer and Edit inputs replay with your changes. Runs stay in `.floor-studio/` across restarts.

To write a station from scratch, see [Write a custom station](/floor/tutorials/custom-station/). Every option is in [The floor-studio command](/floor/reference/studio/).
