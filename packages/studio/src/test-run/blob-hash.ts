// A file value that names a blob the floor already holds, instead of a path or pasted text.
const BLOB_HASH = /^sha256-[0-9a-f]{64}$/;

export function isBlobHash(value: string): boolean {
  return BLOB_HASH.test(value);
}
