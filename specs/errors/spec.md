# Errors

Every route of the floor refuses in one shape, so a caller reads a refusal the same way wherever it comes from. This spec says what a refusal carries, what the floor answers for an id that cannot be one, and what it never answers. The design page [api_sketch](../../docs/api_sketch.md) has the section "Errors", and the website's page [HTTP API](../../website/src/content/docs/specs/http-api.md) lists the routes. Who may reach which route is in [security](../security/spec.md).

## The shape of a refusal

- Every refusal is answered as `application/problem+json` with a `type`, a `title`, a `status` and a `detail`.
- The refusal of a body that failed its check carries every problem of the body in `errors`, and not only the first.
- What the server refuses by itself, which is a missing token or a route out of the caller's scope, is answered in the same shape.

## An id that cannot be one

- An id in a path that cannot be an id names nothing, and the route answers 404 with `nothing is at <path>`.
- An id in a query or in a body that cannot be an id is refused with 400, and the refusal names the field. ([validated by answers 400 naming $field to GET $url](../../apps/api/src/routes/bad-requests.test.ts#L116), [validated by answers 400 naming runId to a posted event with runId %j, and queues nothing](../../apps/api/src/routes/bad-requests.test.ts#L126))
