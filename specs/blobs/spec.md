# Blobs

A blob is the stored bytes behind every `file` item of a bag. This spec says how a blob is stored and what names it, what an upload is refused for, who reads which blob, which fields an item of the bag carries, and how the arguments of a start and the files of an assembly line seed the bag of a run. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [api_sketch](../../docs/api_sketch.md) describes the routes and the size bounds, and the website's pages [the bag](../../website/src/content/docs/concepts/bag.md), [HTTP API](../../website/src/content/docs/reference/http-api.md) and [pipeline file](../../website/src/content/docs/specs/pipeline-file.md) say the same for whoever writes a line. When a blob is reaped is in [sweep](../sweep/spec.md), how the bag fills a need is in [station-contract](../station-contract/spec.md), what a start checks of its arguments is in [starting](../starting/spec.md), and which routes a visit token reaches is in [security](../security/spec.md).

## Storing a blob

- `POST /blobs` stores the bytes of its body as a blob and answers 201 with the hash of the blob and its size.
- A blob is named by `sha256-` followed by the hex sha256 of its content, and by nothing else.
- Storing bytes the floor already holds creates no second blob and answers 201 with the hash and the size of the blob that exists.
- A blob is at most 64 MiB, a body of exactly that size is stored, and `POST /blobs` answers 413 for a body above that bound.
- A body above the bound is refused whole and is never truncated, so nothing of it is stored.
- A blob keeps the content type of its first upload, and a later upload of the same bytes under another content type changes nothing.
- A conversation archive is a blob like any other, stored as `application/gzip` under a bound of its own, which is 256 MiB.

## Reading a blob

- `GET /blobs/{hash}` answers the bytes stored under that hash with the content type the blob keeps, and with `application/octet-stream` when it keeps none.
- The service token reads any blob.
- A visit token reads only the blobs of the files its visit was given and the blobs it has uploaded itself.
- `GET /blobs/{hash}` answers a visit token 404 for any other hash.
- The floor takes a blob as uploaded by a visit when the token of the visit stored its bytes with `POST /blobs`, and a file event that the visit posts to its own sink makes no blob its upload. ([validated by answers 200 with note.md to the visit that uploaded it](../../apps/api/src/routes/blobs.test.ts#L91), [validated by answers 404 for the service's note.md the visit only named in a file event to its sink](../../apps/api/src/routes/blobs.test.ts#L81))
- `GET /blobs/{hash}` answers 404 for a hash the floor holds no blob under, whoever asks.
- `GET /blobs/{hash}` answers an empty blob 200 with no bytes.

## An item of the bag

- Each item of the bag has a name, a `kind`, which is `value`, `file` or `git`, a `ref` and a `by`.
- The `ref` of a `value` item is its text, the `ref` of a `file` item is the hash of its blob, and the `ref` of a `git` item is `host/owner/name@branch`.
- A `git` item also carries a `sha`, which is what the branch pointed at when the item was written, and the floor itself writes a `sha` on no item of another kind.
- The `by` of an item says who put it in the bag: the name of the event for an item that a start by an event filled from the payload, `line` for one of the files of the assembly line, the id of the visit for an item a visit produced, and `fanout` for the item of a branch of a fan-out and for a collected list.
- `GET /assembly-runs/{id}` answers the bag of the run, which holds its items by name.
- An item that the caller of a start passes keeps the `by` and the `sha` the caller sent, whatever its kind.

## Seeding the bag

- A start gives one item for each argument of the assembly line, and each becomes an item of the bag of the run under the name of its argument.
- An assembly line names its files by item name and blob hash, and each file is seeded into the bag of every run of the line at its start, as a `file` item whose `ref` is that hash and whose `by` is `line`.
- A start item the caller gave under the name of one of the files of the assembly line wins, and that file is not seeded over it.
- A start is refused with 400 when its assembly line names a file whose hash the floor holds no blob for and neither the caller nor the starting event gave an item under that name, and the refusal names the file and the hash. ([validated by refuses a start naming a file hash the blobs table does not hold](../../packages/store/src/line-files.test.ts#L55), [validated by starts with the caller's value "override" when it replaces a file whose blob is missing](../../packages/store/src/line-files.test.ts#L86), [validated by answers 400 naming "notes" alone when the start replaces "plan" and both blobs are missing](../../apps/api/src/routes/start-files.test.ts#L16), [validated by begins a run whose "plan" is the event's text "from the event" when an event replaces the missing "plan"](../../apps/api/src/routes/start-files.test.ts#L24))
