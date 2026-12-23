// On npm, the commands of `taskade` and `taskade-cli` only import "@taskade/cli/bin/cli.mjs", so this
// path is public. If a release hides or moves the file, these commands stop with an error after a global
// install. `npx taskade` and `npx taskade-cli` still work, because both run the command `taskade`,
// which npm links to @taskade/cli directly.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sandbox } from "./helpers.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const load = (folder) => ({ folder, ...JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) });
const cli = load(ROOT);
const packages = readdirSync(join(ROOT, "packages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => load(join(ROOT, "packages", entry.name)));
// The other packages run @taskade/mcp-server, which is not in this repository.
const cliPackages = packages.filter((p) => p.dependencies?.["@taskade/cli"]);

/** Put package.json and each path in `files` into node_modules, in place of an install from npm. */
function install(pkg, cwd) {
  const folder = join(cwd, "node_modules", pkg.name);
  for (const file of ["package.json", ...pkg.files]) cpSync(join(pkg.folder, file), join(folder, file), { recursive: true });
  return folder;
}

test("the CLI has no dependency, runs no script on install, and packs only the named files", (t) => {
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "bundleDependencies", "bundledDependencies"]) {
    assert.equal(cli[key], undefined, key);
  }
  // npm runs `prepare` for an install from GitHub, and `prepack` before it packs.
  for (const script of ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack", "prepublish", "prepublishOnly"]) {
    assert.equal(cli.scripts[script], undefined, script);
  }
  const { root } = sandbox(t);
  // npm writes its cache and its log to the temporary folder. On Windows, npm is a .cmd file, which needs a shell.
  const env = { ...process.env, npm_config_cache: join(root, "npm-cache"), npm_config_update_notifier: "false" };
  const r = spawnSync("npm pack --dry-run --json --ignore-scripts", { cwd: ROOT, env, encoding: "utf8", shell: true });
  assert.equal(r.status, 0, r.stderr);
  const [{ files }] = Object.values(JSON.parse(r.stdout));
  assert.deepEqual(files.map((f) => f.path).sort(), [
    "LICENSE",
    "README.md",
    "bin/cli.mjs",
    "package.json",
    "src/cli.mjs",
    "src/clients.mjs",
    "src/config-file.mjs",
    "src/doctor.mjs",
    "src/plug.mjs",
    "src/system.mjs",
  ]);
});

test("the command taskade of the CLI is bin/cli.mjs", () => {
  assert.equal(cli.bin?.taskade?.replace(/^\.\//, ""), "bin/cli.mjs");
});

test("each package that runs the CLI starts an installed CLI through @taskade/cli/bin/cli.mjs", (t) => {
  const { cwd, env } = sandbox(t);
  assert.ok(cliPackages.length >= 2, "taskade and taskade-cli depend on @taskade/cli");
  install(cli, cwd);
  for (const pkg of cliPackages) {
    const folder = install(pkg, cwd);
    for (const file of Object.values(pkg.bin)) {
      const script = join(folder, file);
      // The versions on npm keep this import, so a new path in packages/ does not repair them.
      assert.ok(readFileSync(script, "utf8").includes('"@taskade/cli/bin/cli.mjs"'), `${pkg.name}: ${file} imports another path`);
      const r = spawnSync(process.execPath, [script, "--version"], { cwd, env, encoding: "utf8" });
      assert.equal(r.stdout.trim(), cli.version, `${pkg.name}: ${file}\n${r.stderr}`);
    }
  }
});

test("each package that runs the CLI has a range that admits the version of this repository", () => {
  const value = (version) => version.split(".").reduce((sum, part, i) => sum + Number(part) * 1e5 ** (2 - i), 0);
  for (const { name, dependencies } of cliPackages) {
    const range = dependencies["@taskade/cli"];
    const [, low, high] = /^>=([\d.]+) <([\d.]+)$/.exec(range) ?? assert.fail(`${name}: this test cannot read the range ${range}`);
    // npm takes no prerelease for such a range. Here its value is NaN, so it fails too.
    assert.ok(value(low) <= value(cli.version) && value(cli.version) < value(high), `${name}: ${range} does not admit ${cli.version}`);
  }
});

test("each package in packages/ runs no script on install, supports Node.js 18, and lists its files", () => {
  for (const { name, scripts = {}, engines, files } of packages) {
    for (const script of ["preinstall", "install", "postinstall", "prepare"]) assert.equal(scripts[script], undefined, `${name}: ${script}`);
    assert.equal(engines?.node, ">=18", `${name}: engines.node`);
    assert.ok(files?.length > 0, `${name}: files`);
  }
});
