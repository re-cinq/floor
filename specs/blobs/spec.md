# Blobs

A blob is the stored bytes behind every `file` item of a bag. This spec says how a blob is stored and what names it, what an upload is refused for, who reads which blob, which fields an item of the bag carries, and how the arguments of a start and the files of an assembly line seed the bag of a run. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [api_sketch](../../docs/api_sketch.md) describes the routes and the size bounds, and the website's pages [the bag](../../website/src/content/docs/concepts/bag.md), [HTTP API](../../website/src/content/docs/reference/http-api.md) and [pipeline file](../../website/src/content/docs/specs/pipeline-file.md) say the same for whoever writes a line. When a blob is reaped is in [sweep](../sweep/spec.md), how the bag fills a need is in [station-contract](../station-contract/spec.md), what a start checks of its arguments is in [starting](../starting/spec.md), and which routes a visit token reaches is in [security](../security/spec.md).

## Storing a blob

- `POST /blobs` stores the bytes of its body as a blob and answers their sha256.
- A blob is named by the sha256 of its content and by nothing else.
- Storing bytes the floor already holds creates no second blob and answers the hash of the blob that exists.
- A blob is at most 64 MB, and `POST /blobs` answers 413 for a body above that bound.
- A body above the bound is refused whole and is never truncated, so nothing of it is stored.

## Reading a blob

- `GET /blobs/{hash}` answers the bytes stored under that hash.
- The service token reads any blob.
- A visit token reads only the blobs of the files its visit was given and the blobs it has uploaded itself.
- `GET /blobs/{hash}` answers a visit token 404 for any other hash.

## An item of the bag

- Each item of the bag has a name, a `kind`, which is `value`, `file` or `git`, a `ref` and a `by`.
- The `ref` of a `value` item is its text, the `ref` of a `file` item is the hash of its blob, and the `ref` of a `git` item is `host/owner/name@branch`.
- A `git` item also carries a `sha`, which is what the branch pointed at when the item was written, and no item of another kind carries one.
- The `by` of an item says who put it in the bag: `start` for an item a start gave, `line` for one of the files of the assembly line, and the visit for an item a visit produced.
- `GET /assembly-runs/{id}` answers the bag of the run, which holds its items by name.

## Seeding the bag

- A start gives one item for each argument of the assembly line, and each becomes an item of the bag of the run under the name of its argument.
- An assembly line names its files by item name and blob hash, and each file is seeded into the bag of every run of the line at its start, as a `file` item whose `ref` is that hash and whose `by` is `line`.
- A start item the caller gave under the name of one of the files of the assembly line wins, and that file is not seeded over it.
- A start is refused when its assembly line names a file whose hash the floor holds no blob for, and the refusal names the file.
