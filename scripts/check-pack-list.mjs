// What a package would ship, checked before it ships: `node scripts/check-pack-list.mjs packages/station packages/pipeline`. A published version cannot be taken back, and the pack list is the only place where what ships is a fact.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SHIPPED_BESIDE_DIST = ["package.json", "README.md", "LICENSE"];
const RUNTIME_DEPENDENCY_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];
// from "x", import("x"), import "x", require("x")
const MODULE_SPECIFIER = /\bfrom\s*["']([^"']+)["']|\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)|\bimport\s*["']([^"']+)["']/g;
const PRIVATE_NAMES = privateNamesOfWorkspaces();
const USAGE_ERROR = 2;
const directories = process.argv.slice(USAGE_ERROR);

function problemsOf(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const packed = packListOf(directory);
  const required = [...SHIPPED_BESIDE_DIST, ...exportedFilesOf(manifest), ...Object.values(manifest.bin ?? {})];

  return [
    ...required.filter((path) => !packed.includes(path)).map((path) => `${manifest.name}: ${path} is missing`),
    ...packed.filter(isUnwanted).map((path) => `${manifest.name}: ${path} must not ship`),
    ...privateDependencyProblems(manifest),
    ...privateImportProblems(manifest, directory, packed),
  ];
}

function privateDependencyProblems(manifest) {
  const declared = RUNTIME_DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest[field] ?? {}));

  return declared.filter((name) => PRIVATE_NAMES.includes(name)).map((name) => `${manifest.name}: depends on ${name}, which is private`);
}

function privateImportProblems(manifest, directory, packed) {
  return packed
    .filter(isModuleFile)
    .flatMap((path) => privateImportsOf(join(directory, path)).map((name) => `${manifest.name}: ${path} imports ${name}, which is private`));
}

function isModuleFile(path) {
  return /\.[cm]?js$|\.d\.[cm]?ts$/.test(path);
}

function privateNamesOfWorkspaces() {
  return workspaceDirectoriesOf(rootDirectory())
    .filter((directory) => existsSync(join(directory, "package.json")))
    .map((directory) => JSON.parse(readFileSync(join(directory, "package.json"), "utf8")))
    .filter((manifest) => manifest.private === true)
    .map((manifest) => manifest.name);
}

function rootDirectory() {
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

function workspaceDirectoriesOf(root) {
  const globs = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).workspaces;

  return globs.flatMap((glob) => {
    const parent = join(root, dirname(glob));

    return readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(parent, entry.name));
  });
}

function privateImportsOf(file) {
  const specifiers = [...readFileSync(file, "utf8").matchAll(MODULE_SPECIFIER)].map((match) => match[1] ?? match[2] ?? match[3]);

  return [...new Set(specifiers.map(packageNameOf).filter((name) => PRIVATE_NAMES.includes(name)))];
}

// "@scope/name/sub" and "name/sub" both name the package they sit in.
function packageNameOf(specifier) {
  return specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
}

// Every file an export points at, as a path in the pack list.
function exportedFilesOf(manifest) {
  return Object.values(manifest.exports ?? {}).flatMap((target) => (typeof target === "string" ? [target] : Object.values(target))).map((path) => path.replace(/^\.\//, ""));
}

// `--ignore-scripts`: what is listed is what was built, and no second build of it.
function packListOf(directory) {
  const listed = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: directory, encoding: "utf8" });
  const [pack] = JSON.parse(listed);

  return pack.files.map((file) => file.path);
}

// A test tests what nobody receives, and a map names a source nobody receives.
function isUnwanted(path) {
  if (SHIPPED_BESIDE_DIST.includes(path)) return false;

  return !path.startsWith("dist/") || path.includes(".test.") || path.endsWith(".map");
}

const problems = directories.flatMap(problemsOf);

problems.forEach((problem) => console.error(problem));
if (problems.length > 0 || directories.length === 0) process.exitCode = 1;
if (problems.length === 0) console.log(`pack lists clean: ${directories.join(", ")}`);
