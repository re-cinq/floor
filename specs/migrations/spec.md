# Migrations

A migration is a pipeline file that was applied to the floor once. The floor remembers each file by its name and by the sha256 of what it held, so a file that ran is not run again and a file that changed since is told apart from the one that ran. This spec says what the three routes of migrations answer. The design page [api_sketch](../../docs/api_sketch.md) has the section "Migrations". Who may reach which route is in [security](../security/spec.md).

## Remembering a file

- `PUT /migrations/{name}` with the sha256 of a pipeline file remembers that the file ran, and answers 201.
- `PUT /migrations/{name}` with the sha256 that the name already ran as changes nothing and answers 201 again.
- `PUT /migrations/{name}` with another sha256 than the name ran as is refused with 409, and the answer names the sha256 it ran as.
- A name is remembered with one sha256 for good.
- A sha256 that is not 64 lowercase hex characters is refused with 400.

## Reading

- `GET /migrations` lists every file that ran.
- `GET /migrations/{name}` answers the sha256 the file ran as, and 404 for a name that has not run.

## Callers

- The routes of migrations take the service token alone.
