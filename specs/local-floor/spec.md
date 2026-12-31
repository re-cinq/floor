# A floor on one machine

The floor can run with no database and no cluster: a process holds the floor on memory stores, its state is saved to one file, and the agents of its lines run as command line tools on the same machine. This spec says what an embedded floor listens on and lacks, how the state file is written and read, and how the local agents run a visit and report its end. The package `@floor/store` holds the memory stores and the state file, and the package `agent-runner` holds the local agents. How a pod in a cluster runs a visit is in [agent-pods](../agent-pods/spec.md), how work is claimed is in [dispatch](../dispatch/spec.md), and what the floor does with a visit past its deadline is in [sweep](../sweep/spec.md).

## An embedded floor

- A floor embedded on memory stores listens on the loopback address alone.
- A floor embedded on memory stores has no git credential provider and signs no gateway token.

## The state file

- A floor with no database saves its whole state to one file, at most once per delay after a change.
- A save writes a temporary file and renames it, so a save that fails leaves the last file whole.
- A state file that cannot be read as a Floor state is ignored with a warning that names it, the floor starts empty, and the first change after that overwrites the file.
- When a floor with no database starts from a saved state, every agent visit that an open run left without a report is reported `failed` with the error `Studio stopped`, and the visits of service and human stations stay open.

## Local agents

- The local agents register as the cluster `local` unless they are told another id, and they claim the tags `kind:agent` and `cluster:<id>`.
- The local agents run the command line tool of the agent on the host: `claude` by default, `gemini` for a model whose name holds `gemini`, and `codex` for a model whose name holds `codex` or starts with `gpt`, `o1`, `o3` or `o4`.
- A visit whose model belongs to a vendor with no local command, which is `opencode` or `exec`, cannot be launched locally, and its dispatch is failed back.
- A local visit runs in the folder `<root>/<visit id>`, where each file need is downloaded and each git need is a link to the checkout configured for its repository, which is never cloned.
- A local visit whose file need cannot be fetched, whose git need has no local checkout, or whose need has a path outside the folder of the visit is reported as a failed init, and no tool is started for it.
- Each line of the tool's standard output that is JSON is posted to the sink in order, and a line that is not JSON and everything on standard error are dropped.
- When the tool ends, each file that the station produces by path is uploaded and posted, and then the end is posted as succeeded for exit code 0 and as failed otherwise.
- A local visit whose end could not be posted is failed by the check of ended agents, also when its tool exited with 0.
- The local agents that are told to stop end every tool in flight and post nothing more for those visits, which then wait for their deadline.
- A local visit gets none of the secrets, the MCP servers, the environment, the fallback model and the conversation of its agent definition, and nothing but the deadline of the floor ends a tool that does not end by itself.
- The local agents run with the permission `acceptEdits` unless they are set to `bypass`, and they grant `git` and `gh` only when asked to and only under `acceptEdits`.
