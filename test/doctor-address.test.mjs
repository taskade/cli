// `doctor` compares the address of each `taskade` entry with the server address. No test here uses the network:
// TASKADE_MCP_URL is a fake server or a server behind a fake `fetch`, and `doctor` sends no request to an entry.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { claudePlugin, fakeCommand, fakeMcpServer, runCli, runInTerminal, sandbox } from "./helpers.mjs";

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
    assert.deepEqual(entryChecks(json), [{ group: "clients", status: "fail", message, next }]);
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
    }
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
