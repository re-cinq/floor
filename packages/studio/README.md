# @re-cinq/floor-studio

A local studio for a collection of assembly lines. A collection is a folder with one folder per assembly line, at the top or in a group folder, each holding `assembly-line.yaml` and `agents/<agent>.md`. The studio reads the folder and tells every client what it holds: each assembly line with its nodes, edges and problems, each agent with its settings and prompt, and each file it refused and why. A change to a file on disk reaches every client at once.

This package is the backend, the protocol, the command that starts them, and the page that draws the assembly lines (`web/`). It is published to npm, so this starts it without a checkout:

```
npx @re-cinq/floor-studio path/to/collection
```

## The four parts

| part | where | what it does |
|---|---|---|
| Backend | `src/backend`, exported as `@re-cinq/floor-studio/backend` | Headless. `startStudio({ dir, port, hostKeys, origins })` listens on `127.0.0.1` and speaks WebSocket only. It serves no page and knows nothing about a browser |
| Protocol | `src/protocol.ts`, exported as `@re-cinq/floor-studio/protocol` | Every frame as a zod schema and its type. It imports nothing from Node, so a browser bundle can take it |
| Shell | `src/cli.ts`, the command `floor-studio` | Parses the arguments, starts the backend, serves the built page from `dist/web` over plain HTTP on `127.0.0.1`, and opens the browser. A desktop app would replace only this part |
| Page | `web/`, built into `dist/web` | A Vite and React app, one client of the backend. It takes the socket and the token from its address and draws the collection |

## Run it from the checkout

```
npm install
npm run build
node packages/studio/dist/cli.js path/to/collection
```

```
floor-studio [dir] [--port <n>] [--floor-port <n>] [--host-key <name>]... [--origin <url>]... [--no-open] [--embedded-floor]
```

| option | meaning |
|---|---|
| `dir` | The collection. Default: the current directory. A directory that does not exist is an error, exit 1 |
| `--port <n>` | The port of the backend's socket on `127.0.0.1`. Default: a free one. The page's own port is always a free one |
| `--floor-port <n>` | The port of the embedded floor on `127.0.0.1`. Default: the port kept in `.floor-studio/floor.env`, a free one the first time. A given port replaces the kept one. A port that is taken stops the start with exit 1, naming the port and `--floor-port` |
| `--host-key <name>` | A frontmatter key the host owns, accepted in an agent file and left out of its settings. Repeat it as often as needed. The `host_keys` of the collection's `floor-collection.yaml` count too, and are read again when that file changes. Studio reads its `groups` as well |
| `--origin <url>` | Another page origin allowed to open the socket, such as the Vite dev server's `http://localhost:5173`. Repeat it as often as needed. It must be an `http` or `https` origin with no path, or the command exits 2. The command's own page stays allowed |
| `--no-open` | Print the url and do not open a browser. Without it the studio waits 3 seconds and opens the default browser with `xdg-open`, `open` or `start`. It skips that when a page has connected by then, such as a tab left open from before a restart. Failing to open a browser is not an error |
| `--embedded-floor` | Accepted so older scripts still start; it changes nothing. Studio always starts the real floor, embedded, and the local agents (see [Testing a whole line](#testing-a-whole-line)) |
| `--help` | Print the usage and exit 0. A bad argument prints the usage to standard error and exits 2 |

It prints the page's url as `floor-studio: <url>`. What the page needs is in the fragment, which a browser does not send to a server:

```
http://127.0.0.1:<page port>/#socket=ws%3A%2F%2F127.0.0.1%3A<socket port>&token=<token>
```

Then it prints where a station's own worker finds the floor:

```
floor-studio: floor for your own stations: <dir>/.floor-studio/floor.env
```

The file holds `FLOOR_API_URL=http://127.0.0.1:<floor port>` and `FLOOR_SERVICE_TOKEN=<token>`, the two variables a worker reads. Both stay the same for the collection across restarts, so a worker started once keeps working:

```
node --env-file=.floor-studio/floor.env --watch stations/my-station.js
```

When `dist/web` does not exist the page server answers a plain page saying the page is not built. It serves only files under `dist/web`, with `Cache-Control: no-store`. It refuses a path that leaves the folder, by `..`, by a percent-encoded `..` or by a symlink.

## The page

`web/` holds the page: Vite, React and TypeScript, styled with plain CSS custom properties and CSS Modules in lore's look. The tokens are in `web/src/theme/theme.css`, the fonts are IBM Plex Sans and JetBrains Mono as local files, and the theme is light, dark or auto. It draws the assembly lines with [`@re-cinq/floor-graph`](../graph/README.md) and loads nothing from another host. Everything the page needs is bundled, so React, Vite and the test tools are devDependencies and the published package needs none of them at run time. The backend bundles the private `@floor/*` code it uses, such as running an agent's CLI (`@floor/agent-runner`), so the published package depends on no private package; `scripts/check-pack-list.mjs` refuses a release that would.

| where | what |
|---|---|
| `npm run build:studio` (root) | Builds what Studio needs, `@floor/agent-runner` included, then Studio. In Studio, `tsc` writes only the `.d.ts` files, `vite.node.config.ts` bundles `cli`, `backend/index` and `protocol` into `dist`, and `vite build` writes only `dist/web` (it empties that folder and nothing else) |
| `dist/web/index.html` | The built page, the one the command serves |
| `npm run dev:web -w @re-cinq/floor-studio` | The Vite dev server with hot reload |
| `npm run typecheck -w @re-cinq/floor-studio` | Checks `src` and `web` |

### Working on Studio

```
npm run studio:dev -- path/to/collection
```

It builds Studio once, then keeps four things running, each line of output named: `tsc --watch` for the private `@floor/*` packages the backend bundle is made of (`agent-runner`, `store`, `api`), `vite build --watch` for the backend bundle in `dist`, the backend itself, and the Vite dev server for the page. A save in the page reloads it in place. A save in the backend or in those packages rebuilds the bundle, and the backend restarts on its own. Ctrl-C stops all of them.

It prints `Studio is at http://localhost:5173/#socket=ws%3A%2F%2F127.0.0.1%3A5198&token=<token>`, the page's url with the socket and the token in the fragment. The token is made once per run, so a restart of the backend keeps the open tab working. `STUDIO_DEV_TOKEN`, `STUDIO_DEV_SOCKET_PORT` (default 5198) and `STUDIO_DEV_PAGE_PORT` (default 5173) replace the token and the two ports.

Two things make that work. The backend refuses a browser page whose origin it was not told, and the command allows only its own page, so the script starts it with `--origin http://localhost:<page port>`. A restarted backend would otherwise make a new token, so the script sets `FLOOR_STUDIO_TOKEN`, which the command takes as the token when it is at least 32 characters and refuses when it is shorter.

### Selection

The page keeps the selected assembly line and node in the fragment (`&line=<id>&node=<id>&tab=<tab>`), so a reload keeps the place.

- Clicking an edge or its label selects that edge and drops the node (`&edge=<from>|<to>|<event>`). A Line inspector, a sheet only as tall as its text, says what happens when the station reports that event, the station's own description of it (muted), whether the edge is on the main path and its iteration and unattended limits. Close drops the edge.
- Choosing another node keeps the tab, or falls back to the first tab when that node lacks it. Escape clears the node and the tab.
- A `collection` push redraws the page in place and keeps the selection while the assembly line and node still exist.
- An open experiment is kept as `&experiment=<id>`, and its link in the sidebar's experiment list is marked current.

### Screens

- No address.
- Connecting.
- Cannot connect. The page retries with backoff and reads the collection again once it is back.
- Refused: a wrong token or another protocol version. It is not retried.
- Unreadable: the collection could not be read, shown with the reason. An unasked `refused` push, such as the folder being deleted, replaces a collection already drawn.
- An empty folder.
- The line view.
- An experiment: its id, an Edit tab and a Plan tab. Edit has Line and Station dropdowns filled from the open collection (a human station is listed but disabled; changing Line picks its first agent station) and lists the experiment's problems, checked again on every change. A line that left the pack stays chosen and is reported missing. Edit also has a Models group: one checkbox for each row of `models.list` with its sources, price and Effort select, an Add a model field, Refresh, the cell count line and a primary Save (ticks are the experiment's arms; unavailable rows are disabled with their reason) ([validated by lists models with prices and availability, updates cell count on tick/add/refresh, and marks cost-missing arms on Plan](web/src/app/App.model-picker.acceptance.test.tsx#L156)). Plan shows the cell count, the estimate and one row for each cell, and writes `plan.json`.

### The inspector tabs

The right-hand inspector shows the selected node's id and station, with tabs by kind. A marker has none. A station has Station and Events. An agent adds Prompt, Run and the five settings tabs. The arrow keys move between tabs and wrap, and Home and End go to the first and last.

| tab | what it shows |
|---|---|
| Station | The description, each need with a sentence on how it is covered, each produce with the downstream nodes that read it, and the outcomes, with each produce's and outcome's description after an em dash |
| Events | What starts the node: an edge, an outside event, or the assembly line's own start, with its condition. The outside events that answer it, with the outcome each reports. What it raises: its events, each outcome with the node its edge starts (or that the run stops there), and the assembly lines a settled run starts |
| Prompt | The agent's prompt with each `{placeholder}` marked by its state, by the same name rule the lint uses (`placeholderPattern`). A table of the placeholders with their source, state and the nodes that fill them. The needs the prompt never uses. An editor when connected |
| Run | Runs this one station on your machine, see [Running one station](#running-one-station) |
| Model | `model`, `permission_mode`, `max_turns`, `model_secret_key` |
| Tools | `skills`, `skills_source`, `disallowed_tools` |
| MCP | `mcp_servers` |
| Pod | `image`, `timeout_minutes`, `env`, `pod_resources` |
| Other | `tags`, `prices` and the rest of `config` |

The settings tabs show each setting the agent file writes. Without a studio connection a settings tab is a read-only `key: value` list, with objects and lists as compact JSON.

### Editing

Connected to a studio, the Prompt tab has an editor and "Save prompt". Each settings tab has a form and "Save settings", with a field per setting and nested ones such as `config` as YAML. Numbers stay numbers.

A save sends `agent.write` with the version of the file the edit started from. The backend refuses it when the file changed on disk since, or when the agent file it would write fails the same check the collection read uses. The tab shows the reason.

With no unsaved edits, a change on disk shows at once. With unsaved edits, the edits are kept and the tab offers "Take the version on disk" or "Keep my edits". A save before choosing is refused.

An agent extended by `<line>/agents/<agent>.extra.md` (or `<group>/<line>/agents/<agent>.extra.md`) also gets an "Extra prompt" editor for that file's text on its own, saved with the same version check. The studio is told no shipped agents, so it shows no merged prompt and the collection still lists the extension as refused.

### Running one station

The Run tab of an agent node runs that station alone, with the agent CLI on your machine. It runs `claude`, `codex` or `gemini`, by the agent's model. Any other model family is a blocker. When a launcher is registered for that family (see `runStudio`), the blocker reads "<model> runs through <name>; use Test locally to run it", because the Run tab itself only starts `claude` and `codex`.

The tab has a field for each need:

| need | what you give | what the studio does |
|---|---|---|
| value | text | passes it as is |
| file | the path of a file | copies it to the need's path in the folder |
| git | the path of a checkout | links it at the need's path. It links the real checkout, so the agent's commits land in it |

Folder is where the run happens. Permission is `acceptEdits` or `bypass`, as in the pod. Model overrides the agent file's model for this run (its placeholder is the agent file's model; leaving it empty keeps that model), and Effort sets `low`, `medium` or `high` (`--effort` on `claude`, `-c model_reasoning_effort=<effort>` on `codex`, and a blocker on `gemini`, which takes no effort; `Default` sends none), without changing the agent file.

The Start screen's "Agents may use git and gh" switch, under `acceptEdits`, lets claude run git and gh and gives codex network in its sandbox. The line beside it tells whether gh is logged in.

Preview shows the rendered prompt, the command and the blockers. A blocker is a required need with no value, a source path that does not exist, a model the studio cannot run, an effort given for a `gemini` model (`gemini takes no effort; clear Effort to run <model>`), a picked folder that is not an absolute path, or a need or produce whose declared `path` would land outside the picked folder (`../outside/plan.md`; a name that only begins with two dots, such as `..notes/plan.md`, stays inside and is allowed). A run with blockers is refused before the folder is created, and nothing is saved.

Run starts it and Cancel stops it. The transcript streams in as what the agent said, each tool it called (`› Read tests.json`), each refusal in red, and the run's turns, time and cost. It reads the lines of Claude, Gemini and Codex alike, and a line of a kind it does not know shows as an event row. Raw shows the lines as the agent printed them. The visit Inspector has one row of tabs: What went in (the given items), Prompt, Transcript and What came out; Prompt shows when the visit has a prompt, and an agent visit always has a Transcript tab, which reads "No turns yet." before its first turn. The Transcript's Raw switch sits quietly on its top line. The Transcript of a floor run updates live while the agent runs: each turn arrives as a `test.turn` push (run, visit, seq, line) and the page appends the turns past the visit detail's `lastTurnSeq`. It reads like Lore and leaves nothing out: a tool call and its answer on one row (folded to the answer's first line, `…` while the call waits for its answer) that opens to the call's full input (the whole command, a written file's path and content, an edit's old and new text, else the input as JSON) and then the full answer; the agent's own words, its final answer included; a user's text as its own row; thinking folded (empty thinking dropped); system events (`session · <model> · <n> tools`, hooks) and any other event as quiet rows that open to their JSON; paths inside the agent's folder shown relative to it; and the finished line last. The live transcript follows the newest turn while you are at the bottom, and stays put when you have scrolled up.

When the run ends the tab shows the agent's final answer under Answer. Its words are text, and any JSON object in it is laid out field by field, each list item a numbered block, with the `LORE_NODE_RESULT` line left out. Below it, each under its label:

- the outcome, which is the agent's verdict read from its final result
- the exit code, none when cancelled or when the agent's program could not be started, in which case the reason is shown (`could not start claude: spawn claude ENOENT`)
- each produce as found or missing. A produce `from: output` is found when the agent gave a final answer
- the edge taken, which is also lit on the graph
- the events raised next

Two things match the pod. The run gets the agent's `config.env` over the studio's own environment, so `CLAUDE_CODE_DISABLE_CLAUDE_MDS` and the like apply. And `/workspace`, as the pod spells the working folder, is replaced by the picked folder in the prompt's text and in the `<name>_path` parameters. The folder goes in as written: a folder whose own path has a `workspace` segment, a `$` or a `{name}` is not rewritten again.

The need values are saved in `.floor-studio/fixtures/<line>/<node>.json` and each run in `.floor-studio/runs/<id>.json` (`{ lines, ended, model, effort? }`), both in the collection folder. They are keyed by the line's name, so they do not move when a line folder moves into a group folder. The store folder gets a `.gitignore` of `*` on its first write. The run's id is kept in the page's fragment (`&run=<id>`), so after a reload the tab reads the transcript again with `run.read`, also for a run still going. Closing the studio cancels its runs.

### Testing a whole line

The backend can run a whole assembly line on your machine as a test run on the embedded floor (`startFloorTestRun` in `src/backend/floor-test-start.ts`), through the `test.*` and `folder.*` requests in the protocol. Every screen has a breadcrumb trail (collection folder, line, Test locally, run folder) whose crumbs link back. The line screen's Runs picker (`TestRunPicker`) starts on New run, whose Start button opens a start screen (workspace folder, inputs, the permission agents run under, a dropdown of `acceptEdits` or `bypass` with a (?) help, and Start; a blocker shows as the refusal); the run screen lists the visits (selecting one, by row or graph node, opens the visit Inspector, kept in the fragment as `visit=`: What went in and What came out as two tabs, opening on What came out when the visit answered or waits for an answer and on What went in otherwise, a given file marked missing when it is gone, binary with its size, or cut at 64 KiB of its size; What came out shows a produced file's content the same way, not "stored", with the cut mark and a quiet Open file button when the agent's file is on disk in the visit's folder; Escape or Close shuts it), marks each visit the run is running or waiting on (`aria-current="step"`; two in a fan-out, none once the run settles or stops), opens the Inspector on a visit the run waits on by itself (and follows to the next one after an answer, unless another visit was picked), where the answer is one Outcome choice, a row per outcome with its description beside it, with that outcome's fields (the outputs the next station reads, then, in a group Not read by the next station, the station's other outputs), a dropdown for an `enum` field and a field's `description` as help text (a file output is one field with a Paste text or File on disk switch, starting on File on disk, and only the shown side is sent), and one Report or Send button, and above the Outcome a Fill from dropdown with a quiet Fill button when the node has earlier answers (`test.answers`): it lists them as `<run folder name> · <node>, round <iteration> · <outcome>`, newest first, from the line's live and past runs, and Fill sets the outcome and the fields from the chosen one, so a waiting visit and Edit the answer start from a real example; the form opens filled with the newest earlier answer that still fits the station, under "Last answer, <date>", and Clear empties it (a form you already touched is never prefilled); an answer whose outcome the station no longer declares is not listed, a produce it no longer declares is dropped and a value outside the field's `enum` stays empty; beside it, on a waiting visit only, a quiet Mock with Claude (or Mock with Codex) button when `claude`, else `codex`, is on the PATH (`mock.harness`) asks that CLI for a made-up answer to the chosen outcome, or the first one (`test.mock`), reads Mocking… while it runs, fills the form with it, other outputs included (a file's text on the Paste text side) and says Mocked by Claude: the format is checked, the content is made up., or shows the refusal, and has Cancel and the folder buttons. Once the run is neither running nor waiting, the run header offers a Permission dropdown, starting on the run's, whose (?) help says what each choice lets the agent do and which flag it sets, and each visit's Inspector offers Run again from here, which replays the run from that visit (`test.replay`) and opens the new run; its title reads Replayed from <visit> of <old run folder name>, the name a link back to the old run, and a refusal shows in the run header. A visit that reported also offers Edit the answer under What came out: the answer form, prefilled with the reported outcome, values and files (a file as the old run's file, picked), whose Replay with <outcome> replays from that visit with the edited answer; Cancel goes back. In either replay form a changed field or outcome shows edited and what it was. A visit that reported also offers Edit inputs under What went in, beside what it was given: a field per need, prefilled with what the visit was given (Browse for a file), whose Run again with these inputs replays from that visit with the needs that changed. Every path is picked in one modal dialog, `PathPicker` in `web/src/app/PathPicker.tsx`: a folder or a file. The workspace picker opens in the folder typed in its field; every other picker, and the workspace picker with an empty field, opens in the home folder of the user the studio runs as. A path typed in any path field may start with `~` or `~/`, which Studio reads as the home folder of the user it runs as; `~other/` is not expanded. In file mode it lists only the files matching the chosen mask, and a file output declared at `annotated.md` offers `*.md` first, with All files always on offer. Its path bar works like a zsh line: the text after the last `/` filters the folder case-insensitively, by prefix and else by substring, hiding dot entries unless it starts with a dot; typing or deleting a `/` opens that folder; Tab completes one match in full or several to their common prefix; Enter chooses a file typed in full, opens a folder typed in full, or in folder mode uses the shown folder. The start screen shows the start inputs as the Bag at start: each input's kind, a subject mark, where the floor fills it from on each start event, and its value (git and file inputs with Browse), then a Stations table listing each station and who answers it: an agent on this machine with its model, your worker by tag, or you; a worker row says connected with its last claim when the floor saw a claim with its tag in the last 10 s, else not connected, refreshed every 2 s (`floor.workers`); the run screen shows the run's bag as it grows, each item with its value or path and the start or visit that put it there. Each row of the run screen's visits table ends with a Who answers cell, saying who answers its station as the Stations table does, without the worker's connected state. A value that is an `http` or `https` address, in the run's bag or in the visit Inspector, is a link that opens in a new tab, marked with an icon; a text field holding one gets an Open link beside it. A value that looks like markdown renders as markdown there, with a Rendered or Raw switch (Raw is the exact text); HTML in it is shown as text, an image as its alt text, and its links open in a new tab. The run screen scrolls in its own column and the Inspector sits on the window's bottom edge, so on a window wider than 900 px the window itself never scrolls; narrower, the sidebar stacks above the page, which scrolls, and the sheet holds to the window's bottom edge. On either screen, a refused request shows its reason until a later request succeeds. When the connection drops and returns, the run screen reads its run again, since pushed changes are not replayed. The workspace and inputs a line was last started with are remembered per collection in `$XDG_CONFIG_HOME/floor-studio/last-tests.json` (or `~/.config/floor-studio/last-tests.json`), written when a start succeeds; a file that is not valid JSON counts as nothing remembered, and a failed write never fails the start.

A test run reads the line as saved on disk. It is refused before anything is written when an argument or line file has no value, or when the line cannot run locally: it fails validation, a node pins a station (`reviewer@abc123`), or a node fans out. One message lists every reason.

The floor decides each next step, as it does deployed. An agent station is claimed and run by the local agents: `claude`, `codex` or `gemini` on this machine, or the launcher `runStudio` was given for the model's vendor. Any other station waits: a service station for its own worker (`station:<id>`) or a person, a human station for a person, who answers with an outcome, values, and a file for each file output, picked from disk or pasted. Studio checks the answer before it posts it to the floor as `station_run.reported`: it is refused, and the visit stays open, when the outcome is not the station's, a required field is neither entered nor supplied as a file, a value is outside the item's `enum`, a picked file is not an absolute path, not on disk, or a folder rather than a file, or a file is for an output that is not a file output. A visit answers once, and a settled run takes no answers. Cancel cancels the run on the floor. A Studio that serves no floor refuses a start with `the floor is not running`.

`floorRunStateOf` (`src/test-run/floor-run-state.ts`) builds a run's state from the floor's views of the run, its bag and its visits. The floor's `success` is shown as `finished`, an outcome Studio does not know is refused by name, and a visit the floor cancelled offers no answer. The run header shows the run's permission. Open visit folder opens an agent visit's folder (<run folder>/<visit id>); other visits have none. An open visit of a cancelled run reads cancelled. A waiting service visit reads "waiting for station:x", then "claimed by <worker>" from the floor's dispatch events (`dispatchOf`), shown on the run's next change. On the embedded floor a visit's cost and agent time come from the floor's latest llm_call for it (the agent's result line), else "not stated". A floor run's visits are shown by a label like `002-review-1` (position, node, iteration); the floor's visit id ends the Inspector's meta line. The Bag's "by" column and a replay refusal use the label too.

`startFloorRun(floor, { collectionDir, lineId, entered, hostKeys, env })` (`src/backend/floor-run-start.ts`) starts a run of a line on a real floor and resolves to `{ run, checkouts, joined, subject }`: the floor's run, each checkout folder by its https repository url, whether the floor joined an open run, and the subject as `<arg> <value>`. `startFloorTestRun` calls it. It refuses what a test run refuses, before anything reaches the floor: a line the collection does not have, an argument or line file with no value, a line that cannot run locally, a file that is not on disk. Then it reads the collection as `floor-pipeline apply` does: each `${NAME}` is filled from `env`, and a name `env` does not hold stays as written, so the floor's refusal names the field. It puts the started line's pipeline and the agents its stations name on the floor, and nothing else. `startFloorTestRun` and the replay give it the studio's own environment, `process.env` with the context's `runEnv` over it. A file the reader refused blocks the start only when it is in the started line's own folder, at the top or in a group; the refusal is given as `<path>: <reason>`. So a line with no `subject: true` argument does not start. Each file start item is stored as a blob before the collection is put, so a file the floor refuses leaves no line behind, and the run is started by its hash. Starting the same line twice with the same subject joins the open run, which `startFloorTestRun` refuses. When the floor itself refuses the start, its words are given and what was put stays: definitions are versions by content, and putting them again changes nothing. A `git` argument's value is a checkout folder: its `repoUrlOfCheckout` repository becomes the start item, and the first declared one is the run's `repo`. A folder is compared and mapped by its real path, so one checkout written two ways is one. Refused: `<folder> is not a folder on disk`, and two folders of one repository as `the git arguments <a> and <b> name two checkouts of <url>; pick one folder for both or checkouts of different repositories`.

The run's folder is made inside the workspace folder you give, named after the line and the start time in UTC (`review-loop-20261127-141230`). It holds `studio-run.json` (the floor's run id, the line, the permission, git and gh, the checkouts and the replay source) and a folder for each agent visit, where the local agent works. The visits, the bag, the reports, the records and the blobs are the floor's, kept in `.floor-studio/floor-state.json`.

Runs from before Studio ran the embedded floor hold `run.json`, `timeline.jsonl` and `visits/` instead. They are still listed and read, and their visits open in the Inspector, but Run again from here on one is refused with `run <run> predates the embedded floor: start line <line> again`.

### The floor for your own stations

Studio serves the real floor, embedded (see [Use the backend on its own](#use-the-backend-on-its-own)), so a `kind: service` station's own worker, started however you start it, claims its visits and reports as it would on a deployed floor, meeting the floor's own tokens, deadlines and refusals. It listens on `127.0.0.1`. The port and the token are kept per collection in `.floor-studio/floor.env` (`floorEnvFor` in `src/backend/floor-env.ts`), decided the first time as a free port and a fresh token. The file is written only once the floor listens (`saveFloorEnv`), so a port that turned out to be taken never replaces the kept one. The token of an older `.floor-studio/test-floor.json` is taken over. A `floor.env` the studio did not write, with a variable missing or a URL that is not `http://127.0.0.1:<port>`, stops the start with exit 1, naming the file and what is wrong; delete it to get a new one.

A waiting service visit's Inspector, and on a run on the embedded floor every waiting visit, human included (posting with the service token), also shows the Event JSON and Copy as curl under the form, in a section "As the worker sends it" (`web/src/app/WorkerAnswer.tsx`) with the worker's steps and this floor's URLs. The form and the Event JSON are one answer (`web/src/app/use-answer.ts`): the JSON is the `station_run.reported` body for the chosen outcome, each produce holding what the form holds; an optional one left empty is left out, and a required one left empty holds a placeholder (an `enum`'s first value or `""`). A file output's value is its blob hash: pasted text is hashed in the page, a picked file is stored through the floor's `POST /blobs` (`floor.blob`) and the floor's hash used. While the file is read the JSON shows `<blob hash of NAME>` for a required output and leaves an optional one out, the check says "reading the file" and Send is off; a missing file is refused by name. Editing the JSON chooses its outcome and fills its values in the form; the edited text stays until the form changes the answer. The editor (`JsonEditor.tsx`) colours the JSON and numbers its lines. Each edit is checked against the station in the floor's own words (`answerOfEventText` in `event-json.ts`: not JSON, not a `station_run.reported` event, an undeclared outcome or output, a value outside its `enum`), and Send is off while the check refuses. Send as the worker first stores each pasted file through `floor.blob`, then posts the text unchanged through `floor.post`, so the floor's own checks answer what the page cannot see, such as an unknown visit, and shows `The floor answered <status>: <detail>` for anything but a 2xx. Copy as curl copies the same post as a command reading `$FLOOR_SERVICE_TOKEN`, and Reset to the fields puts the generated text back.

The floor's own routes answer the worker ([the API sketch](../../docs/api_sketch.md)). A waiting service visit's row reads "waiting for station:<id>", then "claimed by <worker>". The sidebar's floor server button has a dot that says whether a worker is connected; its dialog has two steps: the command to start a station with Copy (the export lines sit under "For other languages or curl"), then a table of each service station's worker with a status dot.

### The environment

The sidebar lists the variables the settings name as `${NAME}`, with the files using each. A setting written that way shows as a chip, `env: NAME`. The page does not fill it; a start fills it from the environment the studio was started in, so `LORE_SKILLS_URL=https://… npx @re-cinq/floor-studio .` gives a line's agents that url.

Override opens the field to type a value in its place. Saved with nothing typed, the setting keeps its `${NAME}`.

The install that applies the collection fills the variable in once, and applying fails when it is not set. In Lore it is set on lore-api by its Helm chart, or in `.env.local` when Lore runs locally.

## Use the backend on its own

```ts
import { startStudio } from "@re-cinq/floor-studio/backend";

const studio = await startStudio({ dir: "collection", port: 0, hostKeys: ["review_required"], origins: [] });
// studio.url is ws://127.0.0.1:<port>; open it with ?token=<studio.token>
await studio.close();
```

`startStudio` resolves to `{ url, token, close }`. `url` has the real port and not the token. `close()` closes the sockets, the server and the watcher. `startStudio` rejects when `dir` is not a directory.

`runStudio({ dir, launchers })` is what `npx floor-studio` runs: the studio, the embedded floor and the local agents together. `launchers` adds a launcher per model family, such as `runStudio({ dir, launchers: { gemini: myGeminiLauncher } })`. It resolves to `{ url, token, floor: { url, token }, floorEnvFile, pageCount(), close() }`, and `close()` stops all three.

`startEmbeddedFloor({ stateFolder, port, serviceToken, visitTokenSecret, onWarning })` starts the real floor inside the caller's process, on `127.0.0.1:<port>`, and resolves to `{ url, stop }`. It is the floor's own server and loop on in-memory stores, not a copy:

- Its state is read from `<stateFolder>/floor-state.json` at start, and written back after each change and on `stop()`. A file that is not a snapshot counts as empty, and `onWarning` is told once.
- An agent visit that was running when the snapshot was written is failed with "Studio stopped".
- A port already taken rejects with `the floor port <port> is already in use`, and nothing is left running.

`startEmbeddedAgents({ floorUrl, serviceToken, root, permission, gitAndGh, checkouts, launchers, onWarning })` (in `src/backend/embedded-agents.ts`, not exported; `runStudio` starts it) runs the agent stations of that floor on this machine and returns `{ stop }`. It is the claim loop of `@floor/agent-runner` with its `LocalCliLauncher`, registered as the cluster `local`:

- Each agent visit runs `claude`, `codex` or `gemini` in `<root>/<visit id>`, and what the CLI prints goes to the floor's sink, as from a pod.
- The optional `picksOfRun(runId)` gives a run's own picks (root, permission, git and gh, checkouts), which replace the agents' own for that run's visits; a run without picks uses theirs.
- A floor that cannot be reached or refuses the token is told to `onWarning` as `The local agents could not reach the floor: <why>`, and the loop tries again.
- `stop()` ends the loop and every agent CLI still running, and resolves when none is left. Such a visit is not reported; the next start fails it with "Studio stopped".

`watchFloorRun(floor, { runId, line, folder }, { onState, onProblem })` (`src/backend/floor-run-watch.ts`, not exported either) follows one run of that floor and returns `{ stop, ended }`. Each time a visit opens or reports, or the run settles or reopens, and once when the floor has replayed what already happened, it reads the run and its visits and gives `onState` the state the page reads (`floorRunStateOf`). Agent output causes no read. The first state of a fresh run may hold no visit yet. A run the floor refuses to show (unknown, or a wrong token) is told to `onProblem` once and the watch ends; a read that fails is told as `Could not read run <id>: <why>`, a state the caller could not take as `Could not show run <id>: <why>`, and the watch goes on. It ends by itself when the run settles. Nothing is told after `stop()`, and `ended` never rejects.

`readFloorVisitDetail(floor, { runId, visitId, line })` (`src/backend/floor-visit-detail.ts`, not exported either) is the Inspector's detail of one visit of such a run, read from the floor. A visit the floor does not have, or one of another run, is refused as `the run has no visit <id>`. What the visit was given comes from its brief, in the order the station declares its needs, a file by its blob: its text up to the same cut as a test run, marked binary when it is, and marked missing when the floor no longer holds the blob. Where the report led comes from the line's edges. The prompt is the text of the visit's newest `prompt` log record, marked cut when that record says `cut: true`. The transcript is the visit's `turn` records in order, each as its JSON, cut as a test run's is, then a result line built from the visit's newest `llm_call` record; the floor is asked for no further page of turns once what was read is past that cut.

The command starts this floor and the local agents, on the port and token of `.floor-studio/floor.env`, which it writes once the floor listens. The floor keeps its state in `.floor-studio/floor-state.json`, the agents work under `.floor-studio/agents` with the permission `acceptEdits`, without git and gh and with no checkouts unless a run gives its own, and a warning from either goes to standard error after `floor-studio: `. A taken port ends the command with `the floor port <n> is already in use` and exit 1. Closing the studio stops the agents, then the floor. Each run Studio starts is remembered (`studio-run.json` in its folder, `.floor-studio/runs.json`); on start Studio follows again every remembered run the floor still has, restoring its permission, git-and-gh and checkouts, and warns of what it cannot restore.

The studio's `test.start` and `test.read` use both: a started run's folder, permission and git checkouts reach the local agents as that run's picks, and a just-started run reads as running with no visits until the floor's first frame. A problem while following a run is the run state's `problem` text (the read, refused and show messages of `watchFloorRun`), carried by `test.changed` and `test.read`, and the next good state clears it. `test.visit` answers a visit's detail from the floor (`readFloorVisitDetail`) and `folder.open` opens folders in the run's folder. `test.event` on such a run posts the event to the floor's `POST /events`, adding the run's id as `payload.runId` when the payload names neither `runId` nor `subjectKey` (the floor routes outside events by the payload), and answers the visits it answers, and each visit's `floorVisitId` is its own id. `test.replay` on such a run starts a new floor run at the visit's node with the old run's start items and the earlier visits' outputs. Its `needs` replace those start items, files stored as blobs, a missing file refused first. Its `answer` is reported on the new run's first open visit of that node, and the run's picks mark that visit `answeredHere`, so no local agent runs for it; a failed report is the run's problem. `test.cancel` on such a run cancels it on the floor (`POST /assembly-runs/<id>/cancel`), which settles it `cancelled` and sends the open visits' workers `station_run.abort`; a finished run is refused with the floor's text. `test.report` on such a run checks the answer as before, uploads its files as blobs, and posts `station_run.reported` to the floor's `POST /events`. A visit that already reported is refused, as before, instead of posting a second report the floor would ignore.

`repoUrlOfCheckout(folder)` (`src/backend/checkout-repo-url.ts`, not exported from the package, called by `startFloorRun` for each `git` argument) answers the repository url of a checkout: its `origin` as `https://host/path`, with no user name, secret, port, query or `.git`. It is lower case because the floor lower-cases the repository of a git start item and the local launcher matches the url exactly. With no origin that has a host, or one whose path holds an `@` (the floor cuts a git ref at the first `@`), it answers `https://local/checkout/<folder name>`. A folder not on disk is refused as `<folder> is not a folder on disk`.

Three functions of the backend's source are what a caller that runs more than one station builds on. `readCollectionView(dir, hostKeys)` reads the view of any collection folder, not only the one the studio was started in. `previewOf(collection, request)` works out a node's run against a view it is handed, and `previewFor(context, request)` does the same against the studio's own folder. `startAgentRun(context, previewed, { node, folder })` runs the agent and resolves to `{ run, ended }`, where `ended` is a promise of the same ending the `run.ended` frame carries. `run.start` is `previewFor` followed by `startAgentRun`, so a station runs through one piece of code whoever starts it.

## The protocol

Every frame is JSON in one WebSocket message. A request carries an `id` the client chooses and is answered by one `result` or `refused` frame with that `id`. The backend also pushes frames nobody asked for.

| direction | frame | when |
|---|---|---|
| backend to client | `{ type: "hello", version }` | First, when a socket opens. `version` is `PROTOCOL_VERSION` |
| client to backend | `{ id, type: "collection.read" }` | The client wants the whole collection |
| client to backend | `{ id, type: "agent.write", line, agent, prompt, settings?, version }` | Rewrite an agent file. The body becomes `prompt`, and the frontmatter becomes `settings` when given, with comments and key order kept. `version` is the sha256 of the file as the client read it (each node's `agent.version`). Refused when the assembly line has no such agent, the file changed since, or the file it would write fails the agent-file check. The result is `{ written: <file> }` |
| client to backend | `{ id, type: "extra.write", line, agent, text, version }` | Replace the whole text of the agent's `.extra.md` (each node's `extra`). `version` is the sha256 of the file as read. Refused when the assembly line has no extra file for that agent or the file changed since. The text is saved ending in one newline. The result is `{ written: <file> }` |
| client to backend | `{ id, type: "fixture.write", line, node, needs }` | Save the need values (`needs`, a text for each need name) of a node in `.floor-studio/fixtures/<line>/<node>.json`. The result is `{ written: <file> }` |
| client to backend | `{ id, type: "fixture.read", line, node }` | Read the saved need values of a node. The result is `{ needs }`, empty when none were saved |
| client to backend | `{ id, type: "run.preview", line, node, fixture, folder, permission, model?, effort? }` | What a run would do. The result is `{ prompt, command, copies, links, blockers }`. `permission` is `acceptEdits` or `bypass`; `effort` is `low`, `medium` or `high` |
| client to backend | `{ id, type: "run.start", line, node, fixture, folder, permission, model?, effort? }` | Start a run of an agent node. Refused when the preview has blockers. The result is `{ run }`, the run's id |
| client to backend | `{ id, type: "run.cancel", run }` | Stop a running run. Refused when none runs under that id. The result is `{ cancelled: run }` |
| client to backend | `{ id, type: "run.read", run, after }` | The transcript of a run from line number `after` on, running or ended, also after a restart. The result is `{ lines, ended? }` |
| client to backend | `{ id, type: "test.preview", line, entered }` | What starting a test run of the line would take. The result is `{ asked, missing, blockers, startItems, definitions }`: each argument and line file asked for with its kind, the ones without a value, why the line cannot run locally, the start items, and the collection files a start would copy |
| client to backend | `{ id, type: "test.start", line, workspace, entered, permission, gitAndGh? }` | Start a test run of the line as saved on disk on the embedded floor, in a new folder inside `workspace`. Refused, with nothing written, as `the floor is not running` when Studio serves no floor, for the reasons the preview lists, or for a workspace that is relative or not a folder. The start puts to the floor only the started line and the agents its stations name, so another line's broken agent does not block it; the floor's own 400 for one of them reads `invalid agent_definition "<id>" body: <field>: <reason>`. A run never reuses a folder: when `<line>-<UTC time>` is taken, as by a start in the same second, it takes the first free `-2`, `-3` and on. A start that fails after its folder is made removes that folder. The result is `{ run, folder }`. `gitAndGh` is the run's pick; a replay keeps it |
| client to backend | `{ id, type: "github.status" }` | Runs `gh auth status` on this machine. The result is `{ state: "logged-in", account, host }`, `{ state: "logged-out" }` or `{ state: "missing" }` |
| client to backend | `{ id, type: "test.replay", run, visit, permission, answer?, needs? }` | Run a settled floor run again from one of its visits, as a new floor run at that visit's node with the old run's start items and the earlier visits' outputs, in a new folder beside it, with the collection as saved now. The new run's state notes `replayOf: { run, visit }` and lists the earlier visits copied from the old run. Refused, with nothing started, as `run <run> predates the embedded floor: start line <line> again` for a run from before the embedded floor, `cancel run <run> before replaying from it` while the run is running or waiting, `run <run> has no visit <visit>`, or `the line on disk no longer sends <visit>'s <outcome> to <node>` (or `starts at <node>`) when the line as saved no longer walks the copied visits to `visit`. With `answer` (`{ outcome, produced, files? }`, as `test.report` takes them), the answer is checked as a person's is and reported on the new run's first open visit of that node. With `needs` (name to value, or path for a file need), those replace the start items, files stored as blobs; each must be a need of its station (`<node> has no need <name>: its station <station> needs <names>`) and a file need a file on disk (`<name>: the file <path> is not on disk`). A replay takes an answer or needs, not both. Its agents run under `permission`. The result is `{ run, folder }`, as for `test.start` |
| client to backend | `{ id, type: "test.list" }` | The runs Studio follows on the embedded floor, started at the floor's `createdAt`, plus the past runs found in the workspaces each line was started in (from their `run.json`; a run a restart left mid-way is `stopped`), newest first: `[{ run, line, folder, status, startedAt, ending? }]`. The line screen's Runs picker lists a line's past runs after New run, grouped by day (Today, Yesterday, then the date), each as time, outcome or status, and folder name; Open opens the chosen one, and a chosen run that leaves the list falls back to New run. The page also badges each line in the sidebar with its runs in progress, asking again whenever the connection opens and on a `test.changed` frame that brings news (an unknown run, or a changed status or ending). `test.read` opens a past run from disk, read-only, but only a folder this scan found; in a stopped run, a visit that never reported reads stopped. A past run's bag is rebuilt from its `run.json`, its visits' `visit.json` and the line in its `definitions/`; with that folder gone it reads back without a bag. A `visit.json` that is not JSON reads as that visit unreported, and a `timeline.jsonl` line that is not JSON, such as one half written when the studio stopped, is skipped |
| client to backend | `{ id, type: "test.last", line }` | The values the line was last started with in this collection. The result is `{ workspace, entered }`, or `null` when nothing is remembered |
| client to backend | `{ id, type: "test.report", run, visit, outcome, produced, files? }` | Answer for a waiting visit, as the person standing in for its station. `files` maps each file output to `{ picked: <path> }` or `{ pasted: <text> }`. The result is `{ reported: visit }` once the run has stepped on |
| client to backend | `{ id, type: "test.event", run, event, payload }` | Send an external event. It answers each waiting visit whose node `reports` match it, as the floor does, and is recorded either way. The result is `{ answered }`, the visit ids |
| client to backend | `{ id, type: "test.read", run }` | The run's state. The result is the same `state` that `test.changed` carries |
| client to backend | `{ id, type: "test.visit", run, visit }` | What one visit was given and gave back, for the Inspector: `{ visit, given, answerActions, next?, prompt?, promptCut?, transcript?, transcriptCut?, produced? }`, `produced` being the visit's produced files as `{ name, found, ref, text?, size?, cut?, binary?, unreadable?, path? }` read like a given file (`path` only when the file is on disk inside the visit's folder), `answerActions` being one report action per outcome of the visit's station, whatever its kind (none when the run's `definitions/` is gone). A given file's text and the prompt stop at 64 KiB (`cut`, `promptCut`); a binary or missing file is flagged (`binary`, `missing`), and one that cannot be read carries the reason (`unreadable`) while the rest of the visit still reads. The transcript stops at 1 MiB (`transcriptCut`). Refused with `there is no test run <run>`, `the run has no visit <visit>`, or `cannot read <path>: <reason>` when the visit's own prompt or transcript cannot be read |
| client to backend | `{ id, type: "test.answers", line, node }` | The earlier answers of the node in the runs `test.list` lists for the line, live and past, and in the line's runs Studio follows on the embedded floor, newest `reportedAt` first: `[{ run, folder, visit, iteration, reportedAt, outcome, produced }]`. A visit counts when it reported (it has an `outcome` and no `error`); a `visit.json` that is missing or not JSON is skipped. A file output's `produced` value is the absolute path of the file in that visit's `outputs/` folder |
| client to backend | `{ id, type: "mock.harness" }` | Names the agent CLI the studio can mock an answer with: `{ harness }`, `"claude"` when an executable `claude` is on the PATH the studio runs agents with, else `"codex"`, else `null` |
| client to backend | `{ id, type: "test.mock", run, visit, outcome }` | Asks that CLI, in a scratch folder removed afterwards, for a made-up answer of the waiting visit with that outcome: the prompt holds the station's and outcome's descriptions, each field (kind, file path, required, `enum`, description) and what the visit was given. The reply is checked as a report (a required field present, a value inside its `enum`, a `.json` file that parses; an undeclared field dropped) and asked once more with the refusal when it fails. The result is `{ outcome, produced, files }`, `files` holding each file output's text. Refused with `no claude or codex on PATH`, `<visit> is not waiting`, `the station reports no outcome <outcome>`, the CLI's failure (`claude ended with exit code <n>: <stderr>`, `codex wrote no reply`, `could not start <cli>: ...`), or the second reply's refusal, naming the field |
| client to backend | `{ id, type: "test.cancel", run }` | Stop the run's agent, if one runs, and settle the run as `cancelled`. The result is `{ cancelled: run }`, sent once it has settled |
| client to backend | `{ id, type: "floor.connection" }` | Where the [floor](#the-floor-for-your-own-stations) listens and its service token: `{ url, token }`. Refused with `the floor is not running` before it listens or after it closed. No pushed frame carries the token |
| client to backend | `{ id, type: "floor.post", text }` | Posts `text` unchanged to the floor's `POST /events` with the service token, as a worker would, and answers the floor's `{ status, body }` for any status, so a 400 is a result, not a refusal. Refused with `the floor is not running` |
| client to backend | `{ id, type: "floor.blob", source }` | Stores a blob in the floor's `POST /blobs` with the service token. `source` is exactly one of `{ text }` or `{ path }`, the absolute path of a file the studio reads. The result is the blob's `{ hash }`, `sha256-<hex>`. Refused with `give exactly one of text or path`, `no file at <path>` (missing, a folder or relative), `the floor is not running`, `the floor refused the blob: <status> <body>`, or `cannot reach the floor at <url>` |
| client to backend | `{ id, type: "floor.workers" }` | The workers that claimed from the floor, each `{ tag, claimedBy, lastClaimAt }`, the time of its latest claim. Refused with `the floor is not running` |
| client to backend | `{ id, type: "experiment.list" }` | Every folder under `experiments/`, each `{ id, line? }`, sorted by id. `line` is left out when its `experiment.json` is missing, unreadable or names no line as text |
| client to backend | `{ id, type: "experiment.create", experiment_id, experiment }` | Make `experiments/<experiment_id>/` with `experiment.json` and its `.gitignore`. Refused when the id is not letters, digits, dots, dashes and underscores, or is already used; an existing folder is never touched. The result is `{ created }` |
| client to backend | `{ id, type: "experiment.save", experiment_id, experiment }` | Rewrite an existing experiment's `experiment.json`, with `id` set to the folder name. Only the shape is checked, so a draft that disagrees with the collection can be saved; a body that is not an experiment is refused with each shape problem. The result is `{ saved }` |
| client to backend | `{ id, type: "experiment.read", experiment_id }` | The experiment's `experiment.json` as JSON: `{ experiment }`. Refused when it does not exist |
| client to backend | `{ id, type: "experiment.validate", experiment }` | Every way the body disagrees with its shape, the open collection or the subject repository (a `start_sha` that is not a commit there). The result is `{ problems }`, empty when it can be planned |
| client to backend | `{ id, type: "models.list" }` | The models this machine can run, built afresh on every call: `{ clis, models }`, from `codex debug models`, the agents' `model`, `model_fallback` and `prices`, and the arms of readable experiments ([validated by builds models.list from cli, agent, prices, and readable experiments, sorted by vendor and model with availability and efforts](src/backend/models-list.acceptance.test.ts#L80)) |
| client to backend | `{ id, type: "experiment.plan", experiment_id }` | Write `plan.json` and `.gitignore` into the experiment's folder and answer the plan: `{ id, count, cells, estimate: { waves, maxCostUsd, unpriced } }`, where `unpriced` lists the models no agent gives a price. Refused, with the problems joined by `; `, when `experiment.validate` would answer any |
| client to backend | `{ id, type: "folder.list", path? }` | The names in a folder, for the page's picker: `{ path, parent, folders, files }`, each sorted. With no `path` it lists the home folder of the user the studio runs as. `parent` is `null` at the root. File contents are never read. Refused when `path` is relative or not a folder. A link to a folder is listed under `files` |
| client to backend | `{ id, type: "folder.open", path }` | Open a test run's folder, or a folder inside one, in the desktop's file manager; a past run `test.list` finds counts too. Only an existing folder whose real path, links resolved, lies inside a test run's folder is opened: a file, a missing path, a path that climbs out with `..`, and a link pointing out of the run are refused. The result is `{ opened: path }` |
| client to backend | `{ id, type: "file.open", path }` | Open a file a visit produced, in the desktop's default application. The same safety as `folder.open`: only an existing regular file whose real path, links resolved, lies inside a test run's folder is opened; a folder, a missing path, a path that climbs out with `..`, and a link pointing out of the run are refused. The result is `{ opened: path }` |
| backend to client | `{ id, type: "result", result }` | The answer to a request. For `collection.read`, `result` is the collection view |
| backend to client | `{ id?, type: "refused", reason }` | A frame that is not JSON, fails its schema or has an unknown `type`, or a request that failed. The `id` is there when one could be read. Also pushed unasked, without an `id`, when a re-read after a change on disk fails, such as the folder being deleted. The socket stays open |
| backend to client | `{ type: "collection", collection }` | A file the collection reads changed on disk, whoever changed it. The whole view is sent again |
| backend to client | `{ type: "test.changed", run, state }` | A test run changed: a visit opened or reported, an event came in, the run settled, or the floor reported a service visit's dispatch. `state` is `{ folder, lineId, status, ending?, replayOf?, problem?, visits, actions }`, with `status` one of `running`, `waiting` and `settled`; `actions` lists, by visit id, what each visit waiting for a person offers; a settled run offers none. A service visit of a live run carries `dispatch: { tag, claimedAt?, claimedBy?, gaveUp? }`: just `tag` while unclaimed or put back after a fail, `claimedAt` and `claimedBy` once claimed, `gaveUp` with the error once failed for good; none once it reported, nor on a settled or past run. A request naming a run the studio does not have is refused with `there is no test run <id>` |
| backend to client | `{ type: "test.turn", run, visit, seq, line }` | One turn record of an agent visit on the embedded floor, as its JSON, pushed while the agent runs. `seq` is the record's number on the floor; the page appends it to the visit's transcript when it is past the visit detail's `lastTurnSeq` |
| backend to client | `{ type: "run.output", run, line: { stream, text } }` | One line a run wrote, on `stdout` or `stderr`, sent to every socket |
| backend to client | `{ type: "run.ended", run, exitCode, error?, outcome?, costUsd?, durationMs?, produced?, edge? }` | A run ended. `exitCode` is `null` when it was cancelled, and then the rest is absent. It is also `null` when the agent's program could not be started, and then `error` says why. Otherwise `outcome` is the agent's verdict, `produced` lists each file produce as `{ name, found }`, and `edge` is the `{ from, to, on }` the outcome takes (none from a terminal node). `costUsd` and `durationMs` are what the agent's final `result` line states as `total_cost_usd` and `duration_ms`. Each is absent unless the agent stated it as a finite number of zero or more, so an unstated cost is never read as zero |

A new request type is one schema in `src/protocol.ts` and one handler in the table in `src/backend/requests.ts`.

### The collection view

`collectionView(files, { hostKeys, groups })` is pure and takes `{ path, text }` values. It answers plain JSON: `lines`, `agents`, `refused` and `counts`. The backend adds `folder`, the name of the collection's folder, to what it sends. A node that names a `fanout` carries it as `fanout: { over, to }`. The types are in `src/view.ts` and exported from the protocol.

- An assembly line with problems is still shown. Each assembly line is read on its own, so one the collection's overlay would refuse appears with `problems` listing each one: `rule`, the `node` when there is one, and the `message`. The rules of the lint and the floor's own check of a line body are both there. A fault they both name is listed once, as the lint's rule.
- A file that cannot be read at all is in `refused` with its path and the reason. Examples are YAML that does not parse, an agent file with no frontmatter, or a `pipeline.yaml` beside an `assembly-line.yaml`. The other files still draw.
- Settings are shown as the file writes them. `${NAME}` is filled from the environment only when a run starts.
- Each node holds its station's `kind`, `description`, `outcomes`, `needs` and `produces`. Each need has its `coverage` from `needCoverage`. Each produce has `readBy`, the nodes downstream of it (by `downstreamOf`) whose station needs it. The node has its `events` from `nodeEvents`. For an agent station whose agent a file defines, it also has `agent` and the `placeholders` of that agent's prompt from `promptPlaceholders`.

## Security

The backend writes files and starts processes, so no web page may reach it. Three rules keep it shut.

- It listens on `127.0.0.1` and never on `0.0.0.0`.
- A random token of 256 bits is made at start. A socket is accepted only when its url carries `?token=<token>`, compared in constant time. Without it the upgrade is refused with 401.
- A browser always sends an `Origin`. A socket that has one is accepted only when it is in the `origins` list given to `startStudio`. The shell passes the origin of its own page, as `127.0.0.1` and as `localhost` on the same port. Any other origin is refused with 403, whatever the token. A client that sends no `Origin` is not a browser, and the token is enough.

A refused upgrade gets no socket at all.

The embedded floor listens on `127.0.0.1` only and checks the bearer token as the deployed floor does.

## Change watching

The backend watches `dir` with `fs.watch` and `recursive: true`. It ignores a path the collection does not read and anything under a dot folder. It waits about 100 ms for the changes to settle, then pushes one `collection` frame to every open socket, or one `refused` frame without an `id` when the read fails. A file that is deleted or renamed is handled the same way. A watcher error does not stop the backend.
