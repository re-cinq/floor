# Principles

A few rules hold for the whole engine and belong to no single area. This spec states the ones that no other spec states, and the overview in [.specify/spec.md](../../.specify/spec.md) repeats them in short under "Business rules". Four rules of that list have an owner already and are not stated again here: that no code of Floor runs in an agent's pod is in [agent-pods](../agent-pods/spec.md), that at most one open run holds a subject in one repository is in [runs](../runs/spec.md), that the bag of a run is derived and stored nowhere is in [station-contract](../station-contract/spec.md), and that the cost of a run is worked out when it is asked for is in [costs](../costs/spec.md). The design page [assembly_run_storage](../../docs/assembly_run_storage.md) explains the rules, in the sections "The rule" and "Dispatch: every worker pulls". How a dispatch is claimed is in [dispatch](../dispatch/spec.md), and what the floor asks the git credential provider is in [security](../security/spec.md).

## Providers

- The floor holds no client for Kubernetes, for GitHub or for a chat service, so an `Agent` resource exists only for a visit whose dispatch a worker claimed.

## Workers pull

- The floor calls no worker: a dispatch reaches a worker only through that worker's own claim, so every claimed dispatch is held by a worker that asked for it.
- The only call the floor makes to anything outside itself is to the git credential provider, when a pod asks for a credential.

## State

- The node a run stands at is worked out from the visits of the run whenever it is asked for, and it is stored nowhere.
- The report of a visit and the step of the walk that follows it are written in one transaction, so a run that is open always has an open visit or the start event of its next node on the queue.
- A run executes one assembly line, and it keeps that line for as long as it exists.
