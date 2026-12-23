import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { helpText } from "../src/cli.mjs";
import { CLIENTS } from "../src/clients.mjs";
import { runCli, sandbox } from "./helpers.mjs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const pkg = JSON.parse(read("package.json"));
const TOKEN = "tskdp_secret_value_0123456789";

test("help prints the commands, the clients, and the setup prompt", async (t) => {
  const box = sandbox(t);
  for (const args of [["help"], ["--help"], ["-h"], []]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 0, args.join(" "));
    for (const word of ["plug", "doctor", "connect", "whoami", "claude-desktop", "--token", "SKILL.md"]) {
      assert.ok(r.stdout.includes(word), `${args.join(" ")}: ${word}`);
    }
  }
});

test("--version and -v print the package version", async (t) => {
  const box = sandbox(t);
  for (const flag of ["--version", "-v"]) {
    const r = await runCli(box, [flag]);
    assert.equal(r.code, 0);
    assert.equal(r.stdout.trim(), pkg.version);
  }
});

test("an unknown command prints a short message and exits 1", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["nonexistent"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Unknown command: nonexistent/);
  assert.ok(r.stderr.split("\n").length <= 3, "the message is short");
});

test("an unknown option exits 1", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--force"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Unknown option: --force/);
});

test("an error about a wrong argument never shows a full token", async (t) => {
  const box = sandbox(t);
  const token = "tskdp_secret_value_0123456789";
  for (const [args, message] of [
    [["plug", "cursor", `--tok=${token}`], "Unknown option: --tok=tskdp_…"],
    [["plug", "cursor", `-${token}`], "Unknown option: -tskdp_…"],
    [[`key=${token}`], "Unknown command: key=tskdp_…"],
    [["plug", `key=${token}`], "Unknown client: key=tskdp_…"],
    [["plug", "cursor", `key=${token}`], "Too many arguments for plug: key=tskdp_…"],
    [["doctor", `key=${token}`], "Too many arguments for doctor: key=tskdp_…"],
  ]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, message);
    assert.equal(r.stderr.split("\n")[0], message);
    assert.ok(!(r.stdout + r.stderr).includes(token), message);
  }
});

test("an option of another command exits 1", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["doctor", "--yes"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--yes does not apply to doctor/);
});

test("--print and --yes together exit 1", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--print", "--yes"]);
  assert.equal(r.code, 1);
});

test("an unknown client exits 1 and lists the known clients", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "notepad"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Unknown client: notepad/);
  assert.match(r.stderr, /claude-code, claude-desktop, cursor, codex, vscode/);
});

test("TASKADE_MCP_URL must be https, except for localhost", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--print"], { TASKADE_MCP_URL: "http://example.com/mcp" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /must use https:\/\//);
});

test("plug --json gives one object on stdout for a wrong argument", async (t) => {
  const box = sandbox(t);
  for (const [args, error, client] of [
    [["plug", "cursor", "--force", "--json"], /^Unknown option: --force$/, "cursor"],
    [["plug", "--json", "cursor", "--verbose"], /^The option --verbose does not apply to plug\.$/, "cursor"],
    [["connect", "cursor", "codex", "--json"], /^Too many arguments for connect: codex$/, "cursor"],
    [["plug", "cursor", "--print", "--yes", "--json"], /^Use --print or --yes, not both\.$/, "cursor"],
    [["plug", "--json", TOKEN], /^Never pass a token on the command line/, null],
    [["plug", `--token=${TOKEN}`, "--json"], /^Never pass a token on the command line/, null],
    [["plug", "--token", "abc123notaclient", "--json"], /^Never pass a token on the command line/, null],
    [["plug", `--header=Authorization: Bearer ${TOKEN}`, "--json"], /^Unknown option: --header=Authorization: Bearer tskdp_…$/, null],
    [["plug", "--header=Bearer\tabcdefghijkl", "--json"], /^Unknown option: --header=Bearer\tabcdef…$/, null],
  ]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.equal(r.stderr, "");
    const { error: text, ...rest } = JSON.parse(r.stdout);
    assert.deepEqual(rest, { ok: false, client, action: "failed", changed: false });
    assert.match(text, error);
    assert.ok(!r.stdout.includes(TOKEN) && !r.stdout.includes("abc123notaclient"));
  }
});

test("a wrong argument outside plug stays text on stderr, also with --json", async (t) => {
  const box = sandbox(t);
  for (const args of [["nonexistent", "--json"], ["doctor", "extra", "--json"], ["doctor", "--yes", "--json"], ["plug", "--force"]]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.equal(r.stdout, "");
    assert.ok(r.stderr.length > 0);
  }
});

test("the help, README.md and AGENTS.md name each client and each action, and llms.txt names each client", () => {
  const actions = ["listed", "preview", "applied", "already_connected", "command_missing", "manual", "failed"];
  for (const word of [...CLIENTS.map((c) => c.id), ...actions]) assert.ok(helpText().includes(word), `help: ${word}`);
  for (const name of ["README.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const client of CLIENTS) assert.ok(text.includes(`\`${client.id}\``), `${name}: ${client.id}`);
    if (name === "llms.txt") continue;
    for (const client of CLIENTS) for (const alias of client.aliases) assert.ok(text.includes(`\`${alias}\``), `${name}: ${alias}`);
    for (const action of actions) assert.ok(text.includes(`| \`${action}\` |`), `${name}: ${action}`);
  }
});
