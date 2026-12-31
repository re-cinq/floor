# Security

Every request to the floor comes from one kind of caller: a service with the service token, an agent's pod with a visit token, a cluster agent with a cluster token, a service outside the floor with a gateway token, or somebody with no credential. This spec says what each of them reaches, when a visit token stops working, which git credential a pod may ask for, and what a gateway token is. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) says how the rules are enforced, and the [API sketch](../../docs/api_sketch.md) lists the routes. How a cluster token is minted and replaced is in [distribution](../distribution/spec.md), and the shape of a refusal is in [errors](../errors/spec.md).

## Callers

- The service token opens every route of the floor, and a route is a service's alone unless it says otherwise.
- A gateway token is for a service outside the floor, and every guarded route of the floor answers it 401.
- `GET /healthz`, `GET /readyz`, `GET /version`, `GET /metrics`, `GET /.well-known/jwks.json` and `GET /skills/settings.json` are served with no credential, and each of the six answers every caller the same, whatever token the caller presents.
- `GET /assembly-runs/live` and `GET /assembly-runs/{id}/live` take the upgrade from every caller, and they close the socket with 4401 for every caller but the service token.
- A guarded route answers 401 to a request with no `Authorization` header, with a scheme other than `Bearer`, or with a token the floor does not know.
- A cluster token reaches ten routes: `PUT /clusters/{id}`, `GET /station-runs/{id}/brief` for a visit whose dispatch its cluster holds, `GET /agent-definitions/{id}/recipes`, the three repository secret routes under `/clusters/{id}`, `POST /events`, `POST /events/claim`, `POST /events/{id}/ack` and `POST /events/{id}/fail`. ([validated by refuses a cluster token on starting or cancelling a run, putting an agent definition, creating a cluster, foreign posts, and every route outside the cluster scope](../../apps/api/src/routes/cluster-tokens.acceptance.test.ts#L222), [validated by returns 200 with the service token's brief for the dispatch east holds](../../apps/api/src/routes/brief-cluster.acceptance.test.ts#L95))
- Every other guarded route answers a cluster token 403, and so does a route of the ten that names what is another cluster's. ([validated by refuses a cluster token on starting or cancelling a run, putting an agent definition, creating a cluster, foreign posts, and every route outside the cluster scope](../../apps/api/src/routes/cluster-tokens.acceptance.test.ts#L222), [validated by refuses a cluster token registering another id or tags beyond its own, and accepts its own id and allowed tags](../../apps/api/src/routes/cluster-tokens.acceptance.test.ts#L250), [validated by returns 403 for the claim, not the scope, when $holding](../../apps/api/src/routes/brief-cluster.acceptance.test.ts#L84), [validated by answers 403 to a cluster token on another cluster's report, changes and settlement, and on the service's routes](../../apps/api/src/routes/repository-secrets.test.ts#L332), [validated by cuts claim tags to the cluster's own, stamps claimed_by as cluster:<id>, and refuses ack or fail for another cluster's or waiting event](../../apps/api/src/routes/cluster-tokens.acceptance.test.ts#L265))

## Visit tokens

- A visit token is minted at every ask for the brief of its visit, it is scoped to that visit, and a token minted before keeps working until it expires.
- A visit token reaches eleven routes: the brief, the sink, the git credential, the records and the conversation of its visit, the blobs, `POST /events` for its own report, and `POST /assembly-lines/{id}/start`.
- Every other guarded route answers a visit token 403.
- The floor refuses a visit token that reaches for another visit, and the sink answers it 403.
- A visit token works until the deadline of its visit, also after a model fallback moved that deadline. ([validated by answers 204 to the end posted at 01:35 with the brief's token after a fallback at 00:45 moved the deadline to 01:45](../../apps/api/src/routes/sink-fallback-token.test.ts#L62), [validated by answers $statusCode to an end posted at $time with the brief's token, the deadline being 01:30](../../apps/api/src/routes/sink-fallback-token.test.ts#L121))
- The brief of a visit is refused with 409 once the visit is done or once its run has ended, so no token is minted for it.
- `POST /assembly-lines/{id}/start` answers the token of an open visit of a service station, answers an agent's visit 403, and answers a visit that has reported 409.
- A visit token is signed with the longest deadline its visit can get, which is the deadline at the moment of the brief, plus the `timeoutMinutes` of the agent when its definition names a model fallback, or 60 minutes from that moment for a visit with no deadline. ([validated by answers $statusCode to an end posted at $time with the brief's token, the deadline being 01:30](../../apps/api/src/routes/sink-fallback-token.test.ts#L121), [validated by is answered $statusCode $minutes minutes after the brief](../../apps/api/src/routes/sink-fallback-token.test.ts#L153), [validated by answers $statusCode to the visit token at $time, the 01:30 deadline plus 60 timeoutMinutes ending at 02:30](../../apps/api/src/routes/sink-fallback-token.test.ts#L92))
- A visit token that has expired is answered 401, and a visit token still authenticates after its visit has reported, so a route answers a reported visit 409 and not 401.

## Git credentials

- `POST /station-runs/{id}/git-credential` trades a visit token for a credential to a repository the visit has a `git` need for, read or write as the need declares, and for writing when the visit needs the repository both to read and to write.
- The git credential route answers 403 for any other repository, 501 on a floor with no provider, and 502 when the provider refuses.
- A visit gets a git credential only until it reports.
- The git credential route answers 400 for a request that names no repository and 404 for a visit the floor does not have.
- A pod names the repository as `owner/name` without the host, in any case and with or without `.git`, and a request that names the host too is answered 403.
- The floor asks the provider with the provider's own token and never the service token, it tells the provider the clone URL, the access, the run, the visit and how the run was started, it waits 20 seconds for the answer, and an answer that is not a username and a password is a refusal.
- A visit of a run that has ended gets no git credential.

## Gateway tokens

- The floor signs one gateway token for each visit and each MCP server whose entry in the agent definition asks for one, and puts it in the brief of the visit.
- A gateway token expires with the visit token of the same brief, or 24 hours after the brief when the time added for a model fallback would take it past that, and a later ask for the brief signs a fresh token. ([validated by gives a gateway token expiring at 02:30, the 01:30 deadline plus 60 timeoutMinutes](../../apps/api/src/routes/sink-fallback-token.test.ts#L71), [validated by answers the brief with a gateway token expiring 24 hours from now when a 15:30 deadline plus 900 timeoutMinutes would pass it](../../apps/api/src/routes/sink-fallback-token.test.ts#L77), [validated by signs a fresh gateway token, issued at 00:10, when the brief is asked for again at 00:10](../../apps/api/src/routes/sink-fallback-token.test.ts#L134))
- The floor refuses the brief with 422 rather than sign a token that would live more than 24 hours, a token for a visit whose deadline has passed, a token for a run that names no repository or one that is not exactly `host/owner/name`, or a token without a signing key. ([validated by returns 422 with the reason for a visit whose deadline is 25 hours away](../../apps/api/src/routes/sink-gateway-token.test.ts#L81), [validated by refuses the brief with 422 when it is asked for at 01:31, after the 01:30 deadline](../../apps/api/src/routes/sink-fallback-token.test.ts#L141), [validated by returns 422 for a run that names $naming](../../apps/api/src/routes/sink-gateway-token.test.ts#L74), [validated by gives no brief for a visit whose definition asks for a gateway token, naming the missing key](../../apps/api/src/routes/sink-gateway-token-unconfigured.test.ts#L15))
- A gateway token is a JWT signed with EdDSA whose header names its key by thumbprint, and it claims the floor's base URL as issuer, the audience the server's entry names, the visit as subject, the run, the repository in lower case, the scopes, and the times it was issued and expires.
- `GET /.well-known/jwks.json` lists the signing key first and the retired keys after it, lists a key once when it is both, publishes only public members, and lets a reader keep the answer for five minutes.

## Tokens on a cluster

- A cluster agent keeps the visit token in the `agent-secrets` Secret of its cluster under the key `visit-<visit id>-token`, and each gateway token under `visit-<visit id>-gateway-token.<server name>`.
- For a visit with a `git` need the cluster agent also writes the visit token in clear into the Agent resource, so whoever may read Agents in the namespace reads the token.
- The cluster agent refuses an agent whose definition names two MCP servers that ask for a gateway token and whose names differ only in case or in characters that are not letters or digits.
