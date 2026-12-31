# Security

Every request to the floor comes from one kind of caller: a service with the service token, an agent's pod with a visit token, a service outside the floor with a gateway token, or somebody with no credential. This spec says what each of them reaches, when a visit token stops working, which git credential a pod may ask for, and what a gateway token is. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) says how the rules are enforced, and the [API sketch](../../docs/api_sketch.md) lists the routes.

## Callers

- The service token opens every route of the floor, and a route is a service's alone unless it says otherwise.
- A gateway token is for a service outside the floor, and the floor's own routes answer it 401.
- `GET /.well-known/jwks.json` is unauthenticated: it answers a caller who presents no credential.

## Visit tokens

- A visit token is minted when the brief of its visit is asked for, and it is scoped to that visit.
- A visit token reaches eleven routes: the brief, the sink, the git credential, the records and the conversation of its visit, the blobs, `POST /events` for its own report, and `POST /assembly-lines/{id}/start`.
- Every other route answers a visit token 403.
- The floor refuses a visit token that reaches for another visit, and the sink answers it 403.
- A visit token stops working at the deadline of its visit.
- The brief of a visit is refused with 409 once the visit is done or once its run has ended, so no token is minted for it.
- `POST /assembly-lines/{id}/start` answers the token of an open visit of a service station, answers an agent's visit 403, and answers a visit that has reported 409.

## Git credentials

- `POST /station-runs/{id}/git-credential` trades a visit token for a credential to a repository the visit has a `git` need for, read or write as the need declares.
- The git credential route answers 403 for any other repository, 501 on a floor with no provider, and 502 when the provider refuses.
- A visit gets a git credential only until it reports.

## Gateway tokens

- The floor signs one gateway token for each visit and each MCP server whose entry in the agent definition asks for one, and puts it in the brief of the visit.
- A gateway token expires at the deadline of its visit and is not renewed.
- The floor refuses the brief with 409 rather than sign a token that would live more than 24 hours, a token for a run that names no repository, or a token without a signing key.
