// Whether a pull request needs the model replays, from the names of its changed files on stdin: `git diff --name-only HEAD^1 HEAD | node scripts/needs-replays.mjs`. They cannot fail for docs and the website alone. A spec.md counts as code, since the models link its statements.
import { readFileSync } from "node:fs";

const WORDS_ALONE = /^(docs|website)\/|^[^/]+\.md$|^(apps|packages|replay)\/(.+\/)?README\.md$/;
const changed = readFileSync(0, "utf8").split("\n").filter(Boolean);

console.log(changed.length === 0 || changed.some((file) => !WORDS_ALONE.test(file)));
