// `doctor` compares the address of each `taskade` entry with the server address. No test here uses the network:
// TASKADE_MCP_URL is a fake server or a server behind a fake `fetch`, and `doctor` sends no request to an entry.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { calls, claudePlugin, fakeCommand, fakeMcpServer, runCli, runInTerminal, sandbox } from "./helpers.mjs";

const HOSTED = "https://www.taskade.com/mcp";
const NO_WWW = "https://taskade.com/mcp";
const TOKEN = "tskdp_good_token_123";
const DOCTOR = ["doctor", "--json"];

/** Write one `taskade` entry where the client keeps it for `scope`. For Codex, `toml` holds more lines of the file. */
function writeEntry(box, client, scope, { toml = "", ...entry }) {
  const folder = scope === "project" ? box.cwd : box.home;
  const servers = { mcpServers: { taskade: entry } };
  const [file, content] = {
    "claude-code": [scope === "project" ? ".mcp.json" : ".claude.json", scope === "local" ? { projects: { [realpathSync(box.cwd)]: servers } } : servers],
    codex: [join(".codex", "config.toml"), `[mcp_servers.taskade]\nurl = "${entry.url}"\n${toml}\n`],
    cursor: [join(".cursor", "mcp.json"), servers],
    vscode: [join(".vscode", "mcp.json"), { servers: servers.mcpServers }],
  }[client];
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), typeof content === "string" ? content : JSON.stringify(content));
}

// Each way to send a token in config.toml, and lines that send none: https://developers.openai.com/codex/mcp
const CODEX_TOKENS = [
  'bearer_token_env_var = "TASKADE_TOKEN"',
  `http_headers = { "X-Team" = "a", Authorization = "Bearer ${TOKEN}" }`,
  `http_headers.authorization = "Bearer ${TOKEN}"`,
  `\n[mcp_servers.taskade.http_headers]\nAuthorization = "Bearer ${TOKEN}"`,
  '\n[mcp_servers."taskade".env_http_headers] # headers\n"Authorization" = "TASKADE_AUTH"',
];
const CODEX_NO_TOKENS = [
  'http_headers = { "X-Team" = "a" }',
  `# http_headers = { Authorization = "Bearer ${TOKEN}" }`,
  '\n[mcp_servers.other]\nhttp_headers = { Authorization = "Bearer x" }',
  '\n[mcp_servers.other.http_headers]\nAuthorization = "Bearer x"',
  '\n[mcp_servers.taskade.http_headers]\nX-Team = "a"\n\n[[notes]]\nAuthorization = "x"',
];

/** The checks of `doctor --json` about a client that has a `taskade` entry. */
const entryChecks = (r) => JSON.parse(r.stdout).checks.filter((c) => c.message.includes(": taskade server in "));

/** Replace `fetch` of this process for one test. `runInTerminal` runs the CLI in this process. */
function replaceFetch(t, replacement) {
  const { fetch } = globalThis;
  t.after(() => (globalThis.fetch = fetch));
  globalThis.fetch = (target, init) => replacement(fetch, target, init);
}

test("doctor fails for an entry with another address, and gives both addresses and the next step", async (t) => {
  const box = sandbox(t);
  const { url } = await fakeMcpServer(t);
  const start = `Grok Build (formerly Cursor): taskade server in ${join("~", ".cursor", "mcp.json")} (user, sign-in) points at `;
  for (const [address, shown = address] of [
    [NO_WWW],
    ["http://www.taskade.com/mcp"],
    ["https://www.taskade.com/mcpx"],
    ["https://www.taskade.com/MCP"],
    ["https://www.taskade.com"],
    ["https://www.taskade.com:8443/mcp"],
    ["https://example.com/mcp"],
    [`https://example.com/mcp?token=${TOKEN}`, "https://example.com/mcp?token=tskdp_…"],
    ["www.taskade.com/mcp"],
  ]) {
    writeEntry(box, "cursor", "user", { url: address });
    const message = `${start}${shown} and not at ${url}.`;
    const next = "npx @taskade/cli plug cursor";
    const json = await runCli(box, DOCTOR, { TASKADE_MCP_URL: url });
    const preview = "npx -y @taskade/cli plug cursor --json";
    assert.deepEqual(entryChecks(json), [{ group: "clients", id: "wrong_address", status: "fail", message, next, client: "cursor", preview }]);
    const text = await runCli(box, ["doctor"], { TASKADE_MCP_URL: url });
    assert.ok(text.stdout.includes(`\nfail  ${message}\n      Next: ${next}\n`), text.stdout);
    assert.doesNotMatch(text.stdout, /Every check passed/);
    for (const r of [json, text]) {
      assert.equal(r.code, 1, address);
      assert.ok(!r.stdout.includes(TOKEN), "no output holds the full token");
    }
  }
});

test("doctor keeps ok for each form of the server address, and for an address that it does not judge", async (t) => {
  const box = sandbox(t);
  const { url } = await fakeMcpServer(t);
  for (const entry of [
    ...[url, HOSTED].flatMap((server) => [server, `${server}/`, `${server}?token=${TOKEN}`]).map((address) => ({ url: address })),
    { url: "https://www.taskade.com:443/mcp" },
    { url: "https://WWW.Taskade.com/mcp" },
    { serverUrl: HOSTED },
    // A server on this machine.
    { url: `http://localhost:3000/sse?access_token=${TOKEN}` },
    { url: "http://127.0.0.1:3000/mcp" },
    { url: "http://[::1]:3000/mcp" },
    // Only the client can read a variable.
    { url: "${TASKADE_URL}" },
    { url: "https://${env:TASKADE_HOST}/mcp" },
    { url: "${TASKADE_URL:-https://www.taskade.com/mcp}" },
    // The local package has a command and no address.
    { command: "npx", args: ["-y", "@taskade/mcp-server"] },
  ]) {
    writeEntry(box, "cursor", "user", entry);
    const r = await runCli(box, DOCTOR, { TASKADE_MCP_URL: url });
    assert.equal(r.code, 0, JSON.stringify(entry));
    assert.deepEqual(entryChecks(r).map((c) => [c.status, c.next]), [["ok", undefined]], JSON.stringify(entry));
  }
});

test("the address in TASKADE_MCP_URL and the hosted address are right, and the line names the first one", async (t) => {
  const box = sandbox(t);
  const TASKADE_MCP_URL = "https://mcp.example.com/mcp";
  // The server check fails, because no request leaves this machine. The client check still runs.
  replaceFetch(t, async () => {
    throw new TypeError("fetch failed");
  });
  for (const [address, status, end] of [[TASKADE_MCP_URL, "ok", "."], [HOSTED, "ok", "."], [NO_WWW, "fail", ` and not at ${TASKADE_MCP_URL}.`]]) {
    writeEntry(box, "cursor", "user", { url: address });
    const [check] = entryChecks(await runInTerminal(box, DOCTOR, { extraEnv: { TASKADE_MCP_URL } }));
    assert.equal(check.status, status, address);
    assert.ok(check.message.endsWith(` points at ${address}${end}`), check.message);
  }
});

test("with a TASKADE_MCP_URL that the CLI refuses, doctor compares an entry with the hosted address", async (t) => {
  const box = sandbox(t);
  const TASKADE_MCP_URL = "http://www.taskade.com/mcp";
  for (const [address, status, end] of [[HOSTED, "ok", "."], [TASKADE_MCP_URL, "fail", ` and not at ${HOSTED}.`]]) {
    writeEntry(box, "cursor", "user", { url: address });
    const [check] = entryChecks(await runCli(box, DOCTOR, { TASKADE_MCP_URL }));
    assert.equal(check.status, status, address);
    assert.ok(check.message.endsWith(` points at ${address}${end}`), check.message);
  }
});

test("the next step names the client and the scope, and keeps the kind of access", async (t) => {
  const { url } = await fakeMcpServer(t);
  const plug = "npx @taskade/cli plug";
  for (const [client, scope, step] of [
    ["claude-code", "user", `${plug} claude-code`],
    ["claude-code", "project", `${plug} claude-code --project`],
    ["claude-code", "local", `Run claude mcp remove --scope local taskade, then ${plug} claude-code`],
    ["codex", "user", `${plug} codex`],
    ["cursor", "user", `${plug} cursor`],
    ["cursor", "project", `${plug} cursor --project`],
    ["vscode", "project", `${plug} vscode --project`],
  ]) {
    const box = sandbox(t);
    for (const name of ["claude", "codex", "cursor", "code"]) fakeCommand(box, name);
    // The case of a header name does not matter.
    const tokens = client === "codex" ? CODEX_TOKENS.map((toml) => ({ toml })) : ["Authorization", "authorization"].map((name) => ({ headers: { [name]: `Bearer ${TOKEN}` } }));
    for (const [access, next] of [[{}, step], ...tokens.map((token) => [token, `${step} --token`])]) {
      writeEntry(box, client, scope, { url: NO_WWW, ...access });
      const checks = entryChecks(await runCli(box, DOCTOR, { TASKADE_MCP_URL: url }));
      assert.deepEqual(checks.map((c) => [c.status, c.next]), [["fail", next]], `${client}, ${scope}`);
      // The preview is the same plug command for an agent: with -y and --json.
      // The local scope has none: plug does not write that scope, so the removal in the next step comes first.
      const preview = scope === "local" ? undefined : `npx -y @taskade/cli ${next.slice(next.indexOf("plug "))} --json`;
      assert.deepEqual(checks.map((c) => [c.client, c.preview, c.signIn]), [[client, preview, undefined]], `${client}, ${scope}`);
    }
  }
});

test("doctor --json names the client of each client check by its id, and gives a preview only where plug can help", async (t) => {
  const { url } = await fakeMcpServer(t);
  const clientChecks = async (box) => JSON.parse((await runCli(box, DOCTOR, { TASKADE_MCP_URL: url })).stdout).checks.filter((c) => c.group === "clients");
  const ids = ["claude-code", "claude-desktop", "cursor", "codex", "vscode"];

  // No client on the machine: each check names its client, and none has a preview.
  const empty = sandbox(t);
  const none = await clientChecks(empty);
  assert.deepEqual(none.map((c) => [c.client, c.status, c.preview]), ids.map((id) => [id, "skip", undefined]));

  // Each client installed with no entry: the preview is the plug command of the client. Claude Desktop has none.
  const box = sandbox(t);
  for (const name of ["claude", "codex", "cursor", "code"]) fakeCommand(box, name);
  mkdirSync(join(box.home, "Library", "Application Support", "Claude"), { recursive: true });
  mkdirSync(join(box.home, "AppData", "Roaming", "Claude"), { recursive: true });
  const installed = await clientChecks(box);
  const desktop = process.platform === "darwin" || process.platform === "win32";
  assert.deepEqual(
    installed.map((c) => [c.client, c.status, c.preview]),
    ids.map((id) => [id, "skip", id === "claude-desktop" ? undefined : `npx -y @taskade/cli plug ${id} --json`]),
  );
  if (desktop) assert.match(installed[1].message, /^Claude Desktop: installed\./);

  // A right entry that signs in says that the CLI does not know the sign-in. An entry with a token or a command does not say it.
  for (const [entry, signIn] of [
    [{ url: HOSTED }, "unknown"],
    [{ url: HOSTED, headers: { Authorization: `Bearer ${TOKEN}` } }, undefined],
    [{ command: "npx", args: ["-y", "@taskade/mcp-server"] }, undefined],
  ]) {
    writeEntry(box, "cursor", "user", entry);
    const [check] = (await clientChecks(box)).filter((c) => c.client === "cursor");
    assert.deepEqual([check.status, check.signIn], ["ok", signIn], JSON.stringify(entry));
  }
  // No other check has the key: it is only for an entry that the CLI found and judged as right.
  assert.ok(installed.every((c) => c.signIn === undefined) && none.every((c) => c.signIn === undefined));

  // A right entry has no preview. A file that is not valid JSON has none either, because plug refuses that file.
  writeEntry(box, "cursor", "user", { url: HOSTED });
  mkdirSync(join(box.cwd, ".vscode"), { recursive: true });
  writeFileSync(join(box.cwd, ".vscode", "mcp.json"), "{ not json");
  const mixed = await clientChecks(box);
  assert.deepEqual(mixed.filter((c) => c.client === "cursor").map((c) => [c.status, c.preview]), [["ok", undefined]]);
  assert.deepEqual(mixed.filter((c) => c.client === "vscode").map((c) => [c.status, c.preview]), [["fail", undefined], ["skip", "npx -y @taskade/cli plug vscode --json"]]);

  // A user file that is not valid JSON: plug refuses that file, so the offer has no preview. The project file of VS Code
  // is not the target of the command in the next step, so that offer keeps its preview.
  writeFileSync(join(box.home, ".cursor", "mcp.json"), "{ not json");
  const broken = (await clientChecks(box)).filter((c) => c.client === "cursor");
  assert.deepEqual(broken.map((c) => [c.status, c.next, c.preview]), [
    ["fail", "Fix the file. The CLI reads only JSON with no comment and no trailing comma.", undefined],
    ["skip", "npx @taskade/cli plug cursor", undefined],
  ]);
  const refused = JSON.parse((await runCli(box, ["plug", "cursor", "--json"])).stdout);
  assert.deepEqual([refused.action, refused.changed], ["failed", false]);
  writeEntry(box, "cursor", "user", { url: HOSTED });

  // The checks of the other groups have no client.
  const all = JSON.parse((await runCli(box, DOCTOR, { TASKADE_MCP_URL: url })).stdout).checks;
  for (const check of all.filter((c) => c.group !== "clients")) assert.equal(check.client, undefined, check.message);
  // The text output shows no preview.
  const text = await runCli(box, ["doctor"], { TASKADE_MCP_URL: url });
  assert.ok(!text.stdout.includes("--json") && !text.stdout.includes("npx -y"), text.stdout);
});

test("a wrong entry in the local scope of Claude Code has no preview, because plug alone does not repair it", async (t) => {
  const { url } = await fakeMcpServer(t);
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const servers = (address) => ({ mcpServers: { taskade: { type: "http", url: address } } });
  writeFileSync(join(box.home, ".claude.json"), JSON.stringify({ ...servers(HOSTED), projects: { [realpathSync(box.cwd)]: servers(NO_WWW) } }));
  const checks = JSON.parse((await runCli(box, DOCTOR, { TASKADE_MCP_URL: url })).stdout).checks.filter((c) => c.client === "claude-code");
  assert.deepEqual(checks.map((c) => [c.status, c.preview, c.signIn]), [["ok", undefined, "unknown"], ["fail", undefined, undefined]]);
  assert.equal(checks[1].next, "Run claude mcp remove --scope local taskade, then npx @taskade/cli plug claude-code");
  // The plug command without the removal reads only the user scope, and reports the right entry there.
  assert.equal(JSON.parse((await runCli(box, ["plug", "claude-code", "--json"])).stdout).action, "already_connected");
});

test("the sign-in step of a right entry comes from plug in the scope of the entry", async (t) => {
  const { url } = await fakeMcpServer(t);
  const box = sandbox(t);
  fakeCommand(box, "cursor");
  // The entry is only in the project file. doctor says that it is right, and that the sign-in is unknown.
  writeEntry(box, "cursor", "project", { url: HOSTED });
  const [check] = entryChecks(await runCli(box, DOCTOR, { TASKADE_MCP_URL: url }));
  assert.deepEqual([check.status, check.signIn, check.preview], ["ok", "unknown", undefined]);
  assert.match(check.message, / \(project, sign-in\) /);
  // With --project, plug reads the same entry and gives the sign-in step.
  const inScope = JSON.parse((await runCli(box, ["plug", "cursor", "--project", "--json"])).stdout);
  assert.equal(inScope.action, "already_connected");
  assert.equal(inScope.next, "To sign in again: open the settings of Grok Build (formerly Cursor), then MCP. Find taskade and sign in when the editor asks.");
  // Without --project, plug reads the user scope: it offers a second entry and has no sign-in step. An agent must not apply it.
  const userScope = JSON.parse((await runCli(box, ["plug", "cursor", "--json"])).stdout);
  assert.deepEqual([userScope.action, userScope.next, userScope.changed], ["preview", undefined, false]);
});

test("the preview command of doctor gives a preview object of plug and changes nothing", async (t) => {
  const { url } = await fakeMcpServer(t);
  for (const [client, scope, access] of [
    ["cursor", "user", {}],
    ["cursor", "project", { headers: { Authorization: `Bearer ${TOKEN}` } }],
    ["claude-code", "project", {}],
    ["codex", "user", {}],
    ["vscode", "project", {}],
  ]) {
    const box = sandbox(t);
    for (const name of ["claude", "codex", "cursor", "code"]) fakeCommand(box, name);
    writeEntry(box, client, scope, { url: NO_WWW, ...access });
    const [check] = entryChecks(await runCli(box, DOCTOR, { TASKADE_MCP_URL: url }));
    const [run, ...args] = check.preview.split(" @taskade/cli ");
    assert.equal(run, "npx -y");
    const r = await runCli(box, args.join(" ").split(" "), { TASKADE_TOKEN: TOKEN });
    const result = JSON.parse(r.stdout);
    assert.deepEqual([result.client, result.action, result.changed, result.replaces], [client, "preview", false, true], check.preview);
    // The apply command of that object keeps the scope and the kind of access.
    assert.equal(result.apply, check.preview.replace(" --json", " --yes --json"));
    for (const name of ["claude", "codex", "code"]) assert.deepEqual(calls(box, name), []);
  }
});

test("doctor reads the address in each form of config.toml that Codex loads", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const { url } = await fakeMcpServer(t);
  const file = join(box.home, ".codex", "config.toml");
  mkdirSync(dirname(file));
  for (const config of [
    (address) => `[mcp_servers.taskade]\nurl = "${address}"\n`,
    (address) => `[mcp_servers.taskade]\nurl = '${address}' # the server\n`,
    (address) => `[mcp_servers.taskade]\nurl = """${address}"""\n`,
    (address) => `[mcp_servers.taskade]\nurl = "${address.replace("/mcp", "/\\u006dcp")}"\n`,
    (address) => `[mcp_servers]\ntaskade = { url = "${address}" }\n`,
    (address) => `mcp_servers.taskade.url = '${address}'\n`,
  ]) {
    for (const [address, status, end] of [[url, "ok", "."], [NO_WWW, "fail", ` and not at ${url}.`]]) {
      writeFileSync(file, config(address));
      const [check] = entryChecks(await runCli(box, DOCTOR, { TASKADE_MCP_URL: url }));
      assert.equal(check?.status, status, config(address));
      assert.ok(check.message.endsWith(` points at ${address}${end}`), check.message);
    }
  }
});

test("doctor finds each kind of token in config.toml, and shows none", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const { url } = await fakeMcpServer(t);
  for (const [access, lines] of [["token", CODEX_TOKENS], ["sign-in", CODEX_NO_TOKENS]]) {
    for (const toml of lines) {
      writeEntry(box, "codex", "user", { url, toml });
      const r = await runCli(box, DOCTOR, { TASKADE_MCP_URL: url });
      const [check] = entryChecks(r);
      assert.ok(check.message.endsWith(` (user, ${access}) points at ${url}.`), `${toml}\n${check.message}`);
      assert.ok(!r.stdout.includes(TOKEN));
    }
  }
});

test("after the next step, the entry has the right address and the same kind of access", async (t) => {
  for (const [client, scope] of [["cursor", "user"], ["cursor", "project"], ["vscode", "project"]]) {
    for (const [access, headers] of [["sign-in", {}], ["token", { headers: { Authorization: `Bearer ${TOKEN}` } }]]) {
      const box = sandbox(t);
      for (const name of ["cursor", "code"]) fakeCommand(box, name);
      const env = { TASKADE_MCP_URL: (await fakeMcpServer(t)).url, TASKADE_TOKEN: TOKEN };
      writeEntry(box, client, scope, { url: NO_WWW, ...headers });
      const [{ next }] = entryChecks(await runCli(box, DOCTOR, env));
      const plug = await runCli(box, [...next.replace("npx @taskade/cli ", "").split(" "), "--yes"], env);
      assert.equal(plug.code, 0, plug.stderr);
      const r = await runCli(box, DOCTOR, env);
      assert.equal(r.code, 0, r.stdout);
      const [check] = entryChecks(r);
      assert.ok(check.message.endsWith(` (${scope}, ${access}) points at ${env.TASKADE_MCP_URL}.`), check.message);
    }
  }
});

test("an entry with another address fails, also when a plugin gives the right server", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const { url } = await fakeMcpServer(t);
  claudePlugin(box, { url });
  writeEntry(box, "claude-code", "user", { type: "http", url: NO_WWW });
  const r = await runCli(box, DOCTOR, { TASKADE_MCP_URL: url });
  assert.equal(r.code, 1);
  const checks = JSON.parse(r.stdout).checks.filter((c) => c.message.startsWith("Claude Code: "));
  assert.deepEqual(checks.map((c) => [c.status, c.next]), [["fail", "npx @taskade/cli plug claude-code"], ["ok", undefined]]);
});

test("doctor sends no request to the address of an entry, with and without a token", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const origins = new Set();
  replaceFetch(t, (fetch, target, init) => {
    origins.add(new URL(target).origin);
    return fetch(target, init);
  });
  writeEntry(box, "cursor", "user", { url: "https://example.com/mcp", headers: { Authorization: `Bearer ${TOKEN}` } });
  for (const TASKADE_TOKEN of ["", TOKEN]) {
    const [check] = entryChecks(await runInTerminal(box, DOCTOR, { extraEnv: { TASKADE_MCP_URL: server.url, TASKADE_TOKEN } }));
    assert.equal(check.status, "fail");
  }
  assert.deepEqual([...origins], [new URL(server.url).origin]);
});
