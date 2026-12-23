import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { compareVersions } from "../src/clients.mjs";
import { calls, claudePlugin, codexPlugin, downUrl, fakeCommand, fakeMcpServer, gitFolders, runCli, runInTerminal, sandbox } from "./helpers.mjs";

const GOOD = "tskdp_good_token_123";
const BAD = "tskdp_fake_token_000000";
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("doctor with no token: the server answers 401 with sign-in metadata", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok\s+Node\.js/m);
  assert.match(r.stdout, /^ok\s+The server answers/m);
  assert.match(r.stdout, /^ok\s+Sign-in metadata: http:\/\/127\.0\.0\.1:\d+\/mcp\/\.well-known\/oauth-protected-resource/m);
  assert.match(r.stdout, /^ok\s+Authorization server: .*\/\.well-known\/oauth-authorization-server/m);
  assert.match(r.stdout, /^--\s+TASKADE_TOKEN is not set/m);
  assert.match(r.stdout, /Every check passed/);
  assert.ok(server.requests.every((q) => !q.headers.authorization), "no request carries a token");
});

test("whoami is an alias of doctor", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const r = await runCli(box, ["whoami"], { TASKADE_MCP_URL: server.url });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Taskade doctor/);
});

test("doctor with a bad token reports the refusal and exits 1", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: BAD });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^fail\s+The server refused the token \(401: Invalid or expired token\)/m);
  assert.match(r.stdout, /Next: Create a new token at https:\/\/www\.taskade\.com\/settings\/api/);
  assert.ok(!r.stdout.includes(BAD) && !r.stderr.includes(BAD));
});

test("doctor refuses a token with a space or a line break, sends no request with it and never shows it", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  // fetch refuses a line break in a header, but it sends a space.
  for (const token of [`${BAD}\nsecond line`, `${BAD} second`]) {
    const env = { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: token };
    const text = await runCli(box, ["doctor"], env);
    assert.match(text.stdout, /^fail\s+TASKADE_TOKEN holds a space or a line break\.\n\s+Next: Set TASKADE_TOKEN to the token only\.$/m);
    const json = await runCli(box, ["doctor", "--json"], env);
    const checks = JSON.parse(json.stdout).checks.filter((c) => c.group === "token");
    assert.deepEqual(checks.map((c) => c.status), ["fail"]);
    for (const r of [text, json]) {
      assert.equal(r.code, 1);
      assert.ok(!(r.stdout + r.stderr).includes(BAD), "no output holds the full token");
    }
  }
  assert.ok(server.requests.every((q) => !q.headers.authorization), "no request carries the token");
});

for (const mode of ["json", "sse"]) {
  test(`doctor with a working token, ${mode} answers: initialize and tools/list`, async (t) => {
    const box = sandbox(t);
    const server = await fakeMcpServer(t, mode);
    const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: GOOD });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^ok\s+The token works and the server lists its tools\./m);
    assert.doesNotMatch(r.stdout, /list_spaces/, "tool names only with --verbose");
    assert.ok(!r.stdout.includes(GOOD));

    const posts = server.requests.filter((q) => q.method === "POST" && q.headers.authorization);
    assert.deepEqual(
      posts.map((q) => JSON.parse(q.body).method),
      ["initialize", "notifications/initialized", "tools/list"],
    );
    assert.equal(posts[2].headers["mcp-session-id"], "session-1");
    assert.equal(posts[2].headers["mcp-protocol-version"], "2025-06-18");
    assert.match(posts[0].headers.accept, /application\/json/);
    assert.match(posts[0].headers.accept, /text\/event-stream/);
    const withToken = server.requests.filter((q) => q.headers.authorization);
    assert.ok(withToken.every((q) => q.url === "/mcp"), "the token goes only to the server URL");
  });
}

test("doctor --verbose prints the tool names", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const r = await runCli(box, ["doctor", "--verbose"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: GOOD });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /- list_spaces/);
  assert.match(r.stdout, /- create_task/);
});

test("doctor --json prints the result as JSON", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const r = await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: GOOD });
  assert.equal(r.code, 0);
  const result = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(result), ["ok", "version", "server", "checks"]);
  assert.equal(result.version, version);
  assert.equal(result.ok, true);
  assert.equal(result.server, server.url);
  assert.ok(result.checks.some((c) => c.group === "token" && c.status === "ok"));
  assert.equal(result.tools, undefined);

  const bad = await runCli(box, ["doctor", "--json", "--verbose"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: BAD });
  assert.equal(bad.code, 1);
  assert.equal(JSON.parse(bad.stdout).ok, false);
});

test("doctor reports a 403 and points to the reason", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t, "forbidden");
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: GOOD });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /refused access \(403: MCP access is not available/);
  assert.match(r.stdout, /Next: Act on the reason above\./);
  assert.doesNotMatch(r.stdout, /paid/i);
});

test("doctor reports an empty tool list without asking for a paid plan", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t, "empty");
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: GOOD });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /lists no tools/);
  assert.match(r.stdout, /Next: On a Free workspace, verify your email address/);
  assert.doesNotMatch(r.stdout, /paid/i);
});

test("doctor reports a server that is down", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: await downUrl() });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^fail\s+Cannot reach http:\/\/127\.0\.0\.1:\d+\/mcp: no connection \(\w+\)\.$/m);
  assert.doesNotMatch(r.stdout, /fetch failed/, "the text of Node.js for each network error says nothing to the user");
});

test("doctor never sends the token on through a redirect", async (t) => {
  const box = sandbox(t);
  const seen = [];
  const other = createServer((req, res) => {
    seen.push(req.headers.authorization);
    res.end();
  });
  await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => other.close(resolve)));
  const redirecting = createServer((req, res) => {
    if (!req.headers.authorization) {
      const base = `http://127.0.0.1:${redirecting.address().port}`;
      res.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/meta"` });
      return res.end();
    }
    res.writeHead(307, { location: `http://127.0.0.1:${other.address().port}/mcp` });
    res.end();
  });
  await new Promise((resolve) => redirecting.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => redirecting.close(resolve)));
  const r = await runCli(box, ["doctor"], {
    TASKADE_MCP_URL: `http://127.0.0.1:${redirecting.address().port}/mcp`,
    TASKADE_TOKEN: GOOD,
  });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /redirect \(307\)/);
  assert.ok(seen.every((h) => h === undefined), "the other host never gets the token");
});

test("doctor refuses an http URL that is not localhost and sends nothing", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: "http://example.com/mcp", TASKADE_TOKEN: GOOD });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /must use https:\/\//);
  assert.doesNotMatch(r.stdout, /Cannot reach/);
});

test("doctor lists the clients and their taskade entries, read only", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  mkdirSync(join(box.home, ".cursor"));
  writeFileSync(join(box.home, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { taskade: { url: server.url } } }));
  mkdirSync(join(box.cwd, ".vscode"));
  writeFileSync(join(box.cwd, ".vscode", "mcp.json"), "{ not json");
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url });
  assert.match(r.stdout, /^ok\s+Grok Build \(formerly Cursor\): taskade server in ~[\\/]\.cursor[\\/]mcp\.json \(user, sign-in\)/m);
  assert.match(r.stdout, /^--\s+Codex: not found on this machine\./m);
  assert.equal(r.code, 0, "an invalid file of a client that is not installed is not checked");
});

test("doctor masks a token in the URL of a config entry", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const entry = { url: `${server.url}?token=${BAD}` };
  mkdirSync(join(box.home, ".cursor"));
  writeFileSync(join(box.home, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { taskade: entry } }));
  const text = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url });
  assert.match(text.stdout, /^ok\s+Grok Build \(formerly Cursor\): taskade server in .* points at http:\/\/127\.0\.0\.1:\d+\/mcp\?token=tskdp_…$/m);
  const json = await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: server.url });
  assert.ok(JSON.parse(json.stdout).checks.some((c) => c.message.endsWith("/mcp?token=tskdp_…")));
  for (const r of [text, json]) {
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.ok(!(r.stdout + r.stderr).includes(BAD), "no output holds the full token");
  }
});

test("doctor fails on an invalid config file of an installed client", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  mkdirSync(join(box.home, ".cursor"));
  writeFileSync(join(box.home, ".cursor", "mcp.json"), "{ not json");
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^fail\s+Grok Build \(formerly Cursor\): .*not valid JSON/m);
});

test("doctor discovers OpenID Connect metadata appended to an issuer path", async (t) => {
  const box = sandbox(t);
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === "/mcp" && req.method === "POST") {
      res.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
      return res.end();
    }
    if (req.url === "/.well-known/oauth-protected-resource") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ resource: `${base}/mcp`, authorization_servers: [`${base}/tenant/`] }));
    }
    if (req.url === "/tenant/.well-known/openid-configuration") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          issuer: `${base}/tenant`,
          authorization_endpoint: `${base}/tenant/authorize`,
          token_endpoint: `${base}/tenant/token`,
          registration_endpoint: `${base}/tenant/register`,
          code_challenge_methods_supported: ["S256"],
        }),
      );
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: `http://127.0.0.1:${server.address().port}/mcp` });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok\s+Authorization server: .*\/tenant\/\.well-known\/openid-configuration$/m);
});

test("doctor reports an invalid authorization server URL and runs the other checks", async (t) => {
  const box = sandbox(t);
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === "/mcp") {
      res.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/meta"` });
      return res.end();
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ resource: `${base}/mcp`, authorization_servers: ["not-a-url"] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const r = await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: `http://127.0.0.1:${server.address().port}/mcp` });
  assert.equal(r.code, 1, r.stderr);
  const result = JSON.parse(r.stdout);
  assert.equal(result.ok, false);
  const failed = result.checks.filter((c) => c.status === "fail");
  assert.equal(failed.length, 1);
  assert.equal(failed[0].group, "server");
  assert.match(failed[0].message, /invalid authorization_servers URL: not-a-url\.$/);
  assert.ok(result.checks.some((c) => c.group === "clients"), "the client checks still run");
});

test("each request of doctor names the CLI in the User-Agent", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const r = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url, TASKADE_TOKEN: GOOD });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(
    server.requests.map((q) => `${q.method} ${q.url} ${q.headers["user-agent"]}`),
    [
      `POST /mcp taskade-cli/${version}`,
      `GET /mcp/.well-known/oauth-protected-resource taskade-cli/${version}`,
      `GET /.well-known/oauth-authorization-server taskade-cli/${version}`,
      `POST /mcp taskade-cli/${version}`,
      `POST /mcp taskade-cli/${version}`,
      `POST /mcp taskade-cli/${version}`,
      `DELETE /mcp taskade-cli/${version}`,
    ],
  );
});

test("the last line of a failed doctor does not promise a Next line", async (t) => {
  const box = sandbox(t);
  // A redirect of the token request is one of the failed checks with no next step.
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.headers.authorization) res.writeHead(307, { location: `${base}/other` });
    else res.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/meta"` });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const env = { TASKADE_MCP_URL: `http://127.0.0.1:${server.address().port}/mcp`, TASKADE_TOKEN: GOOD };
  const { checks } = JSON.parse((await runCli(box, ["doctor", "--json"], env)).stdout);
  assert.ok(checks.some((c) => c.status === "fail" && !c.next));
  const r = await runCli(box, ["doctor"], env);
  assert.equal(r.code, 1);
  assert.ok(r.stdout.endsWith("\nA check failed. Read each fail line.\nA Next line gives the step when the CLI knows one.\n"));
});

test("doctor gives a fail line, and no error of the program, for a server answer of another shape", async (t) => {
  const box = sandbox(t);
  // Each case changes one answer of a server that passes each check.
  const cases = {
    "the sign-in metadata is null": [{ resource: null }, "server", /^Cannot read the sign-in metadata: \S+ did not return a JSON object\.$/],
    "code_challenge_methods_supported is a number": [{ methods: 256 }, "server", /lacks: code_challenge_methods_supported with S256\.$/],
    "the tool list is an object": [{ tools: {} }, "token", /^The token works, but the server lists no tools\.$/],
  };
  let answers = {};
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const base = `http://127.0.0.1:${server.address().port}`;
    const json = (status, value, headers = {}) => res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value));
    if (req.url === "/meta") return json(200, "resource" in answers ? answers.resource : { resource: `${base}/mcp`, authorization_servers: [base] });
    if (req.url === "/.well-known/oauth-authorization-server") {
      const endpoints = { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register` };
      return json(200, { ...endpoints, code_challenge_methods_supported: answers.methods ?? ["S256"] });
    }
    if (!req.headers.authorization) return json(401, {}, { "www-authenticate": `Bearer resource_metadata="${base}/meta"` });
    if (req.method === "DELETE") return res.writeHead(204).end();
    const message = JSON.parse(body);
    if (message.id === undefined) return res.writeHead(202).end();
    const result = message.method === "initialize" ? { protocolVersion: "2025-06-18" } : { tools: answers.tools ?? [{ name: "list_spaces" }] };
    return json(200, { jsonrpc: "2.0", id: message.id, result });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const env = { TASKADE_MCP_URL: `http://127.0.0.1:${server.address().port}/mcp`, TASKADE_TOKEN: GOOD };

  const good = await runCli(box, ["doctor", "--json"], env);
  assert.equal(good.code, 0, good.stdout + good.stderr);
  for (const [name, [change, group, message]] of Object.entries(cases)) {
    answers = change;
    const r = await runCli(box, ["doctor", "--json"], env);
    assert.equal(r.stderr, "", name);
    assert.equal(r.code, 1, name);
    const failed = JSON.parse(r.stdout).checks.filter((c) => c.status === "fail");
    assert.deepEqual(failed.map((c) => c.group), [group], name);
    assert.match(failed[0].message, message, name);
  }
});

// An entry that runs a command

test("doctor names the command of an entry with no URL, and never its token", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const file = join(box.home, ".cursor", "mcp.json");
  mkdirSync(dirname(file));
  const local = { command: "npx", args: ["-y", "@taskade/mcp-server"] };
  for (const [entry, end] of [
    [{ ...local, env: { TASKADE_API_KEY: BAD } }, "(user, local package, token) runs npx -y @taskade/mcp-server."],
    [local, "(user, local package) runs npx -y @taskade/mcp-server."],
    [{ ...local, args: [...local.args, BAD, "--legacy"] }, "(user, local package) runs npx -y @taskade/mcp-server tskdp_… --legacy."],
    // This bridge signs in with the browser.
    [{ command: "npx", args: ["-y", "mcp-remote", server.url] }, `(user, local command) runs npx -y mcp-remote ${server.url}.`],
  ]) {
    writeFileSync(file, JSON.stringify({ mcpServers: { taskade: entry } }));
    const text = await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url });
    assert.ok(text.stdout.includes(`mcp.json ${end}\n`), text.stdout);
    const json = await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: server.url });
    const check = JSON.parse(json.stdout).checks.find((c) => c.message.startsWith("Grok Build (formerly Cursor): "));
    assert.equal(check.status, "ok");
    assert.ok(check.message.endsWith(`mcp.json ${end}`), check.message);
    for (const r of [text, json]) {
      assert.equal(r.code, 0, r.stdout + r.stderr);
      assert.ok(!(r.stdout + r.stderr).includes(BAD), "no output holds the full token");
    }
  }
});

// A server that a plugin gives

const WINDOWS = process.platform === "win32";
const PLUGIN = "taskade@taskade-skills";
const NOT_FOUND = {
  "Claude Code": ["--    Claude Code: installed, no taskade server found.", "      Next: npx @taskade/cli plug claude-code"],
  Codex: ["--    Codex: installed, no taskade server found.", "      Next: npx @taskade/cli plug codex"],
};

/** The lines of doctor about one client, with the Next line under each. */
function linesOf(r, name) {
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const lines = r.stdout.split("\n");
  return lines.filter((line, i) => line.includes(`  ${name}: `) || (line.includes("Next: ") && lines[i - 1].includes(`  ${name}: `)));
}

async function clientLines(box, server, name, env = {}) {
  return linesOf(await runCli(box, ["doctor"], { TASKADE_MCP_URL: server.url, ...env }), name);
}

/** Check that doctor names the plugin with `scope`, or finds no server when `scope` is null. */
async function checkPlugin(box, server, name, scope, message) {
  const expected = scope ? [pluginLine(name, server, scope)] : NOT_FOUND[name];
  assert.deepEqual(await clientLines(box, server, name), expected, message);
}

function pluginLine(name, server, scope, plugin = PLUGIN) {
  return `ok    ${name}: taskade server from the plugin ${plugin} (${scope}, sign-in) points at ${server.url}.`;
}

/** Each path under `dir`, with the time of its last change and the content of a file. */
function snapshot(dir) {
  return readdirSync(dir, { recursive: true })
    .sort()
    .map((name) => {
      const stat = statSync(join(dir, name));
      return [name, stat.mtimeMs, stat.isFile() ? readFileSync(join(dir, name), "utf8") : null];
    });
}

function editJson(file, change) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  change(data);
  writeFileSync(file, JSON.stringify(data));
}

test("doctor --json: each state gives its id and its status", async (t) => {
  const box = sandbox(t);
  const good = await fakeMcpServer(t);
  const checks = async (env) => JSON.parse((await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: good.url, ...env })).stdout).checks;
  const ids = async (group, env) => (await checks(env)).filter((c) => c.group === group).map((c) => `${c.id} ${c.status}`);
  assert.deepEqual(await ids("machine"), ["node_version ok"]);
  assert.deepEqual(await ids("server"), ["server_answer ok", "sign_in_metadata ok", "authorization_server ok"]);
  assert.deepEqual(await ids("server", { TASKADE_MCP_URL: "http://example.com/mcp" }), ["server_url fail"]);
  const down = await downUrl();
  assert.deepEqual(await ids("server", { TASKADE_MCP_URL: down }), ["server_unreachable fail"]);
  assert.deepEqual(await ids("token", { TASKADE_MCP_URL: down, TASKADE_TOKEN: GOOD }), ["server_unreachable fail"]);
  assert.deepEqual(await ids("server", { TASKADE_MCP_URL: good.url.replace("/mcp", "/nothing") }), ["server_answer fail"]);
  assert.deepEqual(await ids("token"), ["token_unusable skip"]);
  assert.deepEqual(await ids("token", { TASKADE_TOKEN: "one two" }), ["token_unusable fail"]);
  assert.deepEqual(await ids("token", { TASKADE_TOKEN: GOOD }), ["token_check ok"]);
  assert.deepEqual(await ids("token", { TASKADE_TOKEN: BAD }), ["token_refused fail"]);
  for (const mode of ["forbidden", "empty"]) {
    const { url } = await fakeMcpServer(t, mode);
    assert.deepEqual(await ids("token", { TASKADE_MCP_URL: url, TASKADE_TOKEN: GOOD }), ["access_refused fail"], mode);
  }
  const cursor = async () => (await checks()).filter((c) => c.client === "cursor").map((c) => `${c.id} ${c.status}`);
  assert.deepEqual(await cursor(), ["client_not_found skip"]);
  const file = join(box.home, ".cursor", "mcp.json");
  mkdirSync(dirname(file));
  assert.deepEqual(await cursor(), ["entry_missing skip"]);
  for (const [text, id] of [
    [JSON.stringify({ mcpServers: { taskade: { url: good.url } } }), "entry_found ok"],
    [JSON.stringify({ mcpServers: { taskade: { url: "https://taskade.com/mcp" } } }), "wrong_address fail"],
  ]) {
    writeFileSync(file, text);
    assert.deepEqual(await cursor(), [id]);
  }
  writeFileSync(file, "{ // a comment\n}");
  assert.equal((await cursor())[0], "config_unreadable fail");
});

test("doctor sees the Taskade server of a Claude Code plugin, runs no client command and changes no file", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  claudePlugin(box, { url: server.url });
  const before = snapshot(box.root);
  assert.deepEqual(await clientLines(box, server, "Claude Code"), [pluginLine("Claude Code", server, "user")]);
  const json = await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: server.url });
  const [check] = JSON.parse(json.stdout).checks.filter((c) => c.message.startsWith("Claude Code: "));
  // The check has no next step and no preview, because the client has the server. The CLI cannot see the sign-in.
  assert.deepEqual(check, { group: "clients", id: "entry_found", status: "ok", message: check.message, client: "claude-code", signIn: "unknown" });
  assert.equal(check.status, "ok");
  assert.deepEqual(calls(box, "claude"), []);
  assert.deepEqual(snapshot(box.root), before);
});

test("doctor names the scope in which a Claude Code plugin works", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  // The scopes of the install records, the value in each settings file, and the scope in the line. "user" means all projects.
  for (const [installs, on, scope] of [
    [["user"], { user: true, project: false, local: true }, "user"],
    [["user"], { user: false, project: true }, "project"],
    [["user"], { project: true }, "project"],
    [["user"], { local: true }, "local"],
    [["project"], { project: true }, "project"],
    [["project"], { user: true }, "project"],
    [["local"], { local: true }, "local"],
    [["project", "user"], { user: true }, "user"],
    [["project", "user"], { project: true }, "project"],
  ]) {
    claudePlugin(box, { url: server.url, installs, on });
    assert.deepEqual(await clientLines(box, server, "Claude Code"), [pluginLine("Claude Code", server, scope)], JSON.stringify([installs, on]));
  }
});

test("doctor names no Claude Code plugin that is off, not installed here, or for another server", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  const states = {
    "off": [{ user: false }],
    "a version list in place of true": [{ user: ["0.10.4"] }],
    "off in the project file": [{ user: true, project: false }],
    "off in the local file": [{ user: true, project: true, local: false }],
    "settings that are not valid JSON": [{ user: true }, (f) => writeFileSync(f.user, "{ not json")],
    "on, but never installed": [{ user: true }, (f) => rmSync(dirname(f.installed), { recursive: true })],
    "on, but the plugin files are gone": [{ user: true }, (f) => rmSync(f.servers)],
    "installed only for another folder": [
      { user: true },
      (f) => editJson(f.installed, (s) => Object.assign(s.plugins[PLUGIN][0], { scope: "project", projectPath: join(box.root, "other") })),
    ],
    "an install record with another shape": [{ user: true }, (f) => editJson(f.installed, (s) => (s.plugins[PLUGIN] = [null, { scope: "user" }]))],
    "another server URL": [{ user: true }, (f) => editJson(f.servers, (s) => (s.mcpServers.taskade.url = "https://example.com/mcp"))],
    "a server with no URL": [{ user: true }, (f) => editJson(f.servers, (s) => (s.mcpServers.taskade = { command: "x" }))],
  };
  for (const [name, [on, change]] of Object.entries(states)) {
    const files = claudePlugin(box, { url: server.url, on });
    change?.(files);
    assert.deepEqual(await clientLines(box, server, "Claude Code"), NOT_FOUND["Claude Code"], name);
  }
});

test("doctor counts the folders and the worktrees of a git repository as one Claude Code project", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  const { root, sub, worktree } = gitFolders(box);
  const put = (folder, name, value) => {
    mkdirSync(join(folder, ".claude"), { recursive: true });
    writeFileSync(join(folder, ".claude", name), JSON.stringify({ enabledPlugins: { [PLUGIN]: value } }));
  };
  const local = "settings.local.json";
  // The install records, the user file, the other files, and the scope in the root, in the subfolder and in the worktree.
  for (const [installs, on, files, scopes] of [
    // The local file of the main checkout works in each folder, but not on Windows. It overrides the local file of a subfolder.
    [["user"], { user: true }, [[root, local, false]], WINDOWS ? [null, "user", "user"] : [null, null, null]],
    [["user"], {}, [[root, local, true]], WINDOWS ? ["local", null, null] : ["local", "local", "local"]],
    [["user"], { user: true }, [[root, local, true], [sub, local, false]], ["user", WINDOWS ? null : "user", "user"]],
    [["user"], { user: true }, [[sub, local, false]], ["user", null, "user"]],
    // The project file works only in its own folder.
    [["user"], { user: true }, [[root, "settings.json", false]], [null, "user", "user"]],
    [["project"], {}, [[root, "settings.json", true], [worktree, "settings.json", true]], ["project", null, "project"]],
    // An install for one folder works in the whole repository.
    [["project"], { user: true }, [], ["project", "project", "project"]],
    [["local"], {}, [[root, local, true]], WINDOWS ? ["local", null, null] : ["local", "local", "local"]],
  ]) {
    for (const folder of [root, sub, worktree]) rmSync(join(folder, ".claude"), { recursive: true, force: true });
    claudePlugin(box, { url: server.url, installs, on });
    for (const file of files) put(...file);
    for (const [i, cwd] of [root, sub, worktree].entries()) {
      await checkPlugin({ ...box, cwd }, server, "Claude Code", scopes[i], JSON.stringify([installs, on, files, i]));
    }
  }
});

test("doctor counts a submodule of a worktree and a copy of a worktree as projects of their own", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  const { root, worktree } = gitFolders(box);
  const submodule = join(worktree, "module");
  const copy = join(realpathSync(box.root), "copy");
  mkdirSync(submodule);
  writeFileSync(join(submodule, ".git"), `gitdir: ${root.replaceAll("\\", "/")}/.git/worktrees/worktree/modules/module\n`);
  cpSync(worktree, copy, { recursive: true });
  claudePlugin(box, { url: server.url });
  writeFileSync(join(box.home, ".claude.json"), JSON.stringify({ projects: { [root.replaceAll("\\", "/")]: { disabledMcpServers: ["plugin:taskade:taskade"] } } }));
  for (const [cwd, scope] of [[root, null], [worktree, null], [submodule, "user"], [copy, "user"]]) {
    await checkPlugin({ ...box, cwd }, server, "Claude Code", scope, cwd);
  }
});

test("doctor knows a Claude Code project whose folder name has another Unicode form", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  // An e and an accent on disk, and one letter in the files of Claude Code.
  const cwd = join(realpathSync(box.root), "Cre\u0301ations");
  mkdirSync(cwd);
  const files = claudePlugin({ ...box, cwd }, { url: server.url, installs: ["project"], on: { user: true } });
  editJson(files.installed, (s) => (s.plugins[PLUGIN][0].projectPath = cwd.normalize("NFC")));
  await checkPlugin({ ...box, cwd }, server, "Claude Code", "project");
  const key = cwd.normalize("NFC").replaceAll("\\", "/");
  writeFileSync(join(box.home, ".claude.json"), JSON.stringify({ projects: { [key]: { disabledMcpServers: ["plugin:taskade:taskade"] } } }));
  await checkPlugin({ ...box, cwd }, server, "Claude Code", null);
});

test("doctor reads no local file of Claude Code in the home folder when that folder is a git repository", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  const cwd = join(box.home, "app");
  mkdirSync(join(box.home, ".git"));
  mkdirSync(cwd);
  claudePlugin(box, { url: server.url });
  writeFileSync(join(box.home, ".claude", "settings.local.json"), JSON.stringify({ enabledPlugins: { [PLUGIN]: false } }));
  await checkPlugin({ ...box, cwd }, server, "Claude Code", "user");
});

test("doctor names no server of a Claude Code plugin that the user turned off for the project", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  const { root, sub, worktree } = gitFolders(box);
  const files = claudePlugin(box, { url: server.url });
  const turnOff = (folder, name) =>
    writeFileSync(join(box.home, ".claude.json"), JSON.stringify({ projects: { [folder.replaceAll("\\", "/")]: { disabledMcpServers: [name] } } }));
  turnOff(root, "plugin:taskade:taskade");
  for (const cwd of [root, sub, worktree]) await checkPlugin({ ...box, cwd }, server, "Claude Code", null);
  await checkPlugin({ ...box, cwd: box.home }, server, "Claude Code", "user", "another project");
  turnOff(root, "taskade");
  await checkPlugin({ ...box, cwd: root }, server, "Claude Code", "user", "another server");
  // Claude Code takes the name of the plugin from its manifest.
  const manifest = join(dirname(files.servers), ".claude-plugin");
  mkdirSync(manifest);
  writeFileSync(join(manifest, "plugin.json"), '{ "name": "renamed" }');
  turnOff(root, "plugin:renamed:taskade");
  await checkPlugin({ ...box, cwd: root }, server, "Claude Code", null, "the name in the manifest");
  turnOff(root, "plugin:taskade:taskade");
  await checkPlugin({ ...box, cwd: root }, server, "Claude Code", "user", "the name in the id");
});

test("doctor reads the server file of a plugin with no mcpServers key where the client reads it", async (t) => {
  const server = await fakeMcpServer(t);
  for (const [name, command, writePlugin, scope] of [
    ["Claude Code", "claude", (box) => claudePlugin(box, { url: server.url }), "user"],
    ["Codex", "codex", (box) => codexPlugin(box, { url: server.url, agentPlugin: false }), "user"],
    // The file of the Agent Plugins format needs the key.
    ["Codex", "codex", (box) => codexPlugin(box, { url: server.url }), null],
  ]) {
    const box = sandbox(t);
    fakeCommand(box, command);
    const { servers } = writePlugin(box);
    writeFileSync(servers, JSON.stringify(JSON.parse(readFileSync(servers, "utf8")).mcpServers));
    await checkPlugin(box, server, name, scope);
    // An empty table is a table: the client loads no server.
    writeFileSync(servers, JSON.stringify({ mcpServers: {}, taskade: { type: "http", url: server.url } }));
    await checkPlugin(box, server, name, null, "an empty mcpServers key");
  }
});

test("doctor finds the plugins of a client in a folder that a variable moved", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  fakeCommand(box, "codex");
  const at = (name) => join(box.cwd, name);
  // Each folder also as a relative path. The CLI runs in this process, whose current folder is not the one of the sandbox.
  for (const [name, write, env] of [
    ["Claude Code", () => claudePlugin(box, { url: server.url, dir: at("config") }), { CLAUDE_CONFIG_DIR: at("config") }],
    ["Claude Code", () => claudePlugin(box, { url: server.url, dir: at("config") }), { CLAUDE_CONFIG_DIR: "config" }],
    ["Claude Code", () => claudePlugin(box, { url: server.url, root: at("plugins") }), { CLAUDE_CODE_PLUGIN_CACHE_DIR: at("plugins") }],
    ["Claude Code", () => claudePlugin(box, { url: server.url, root: at("plugins") }), { CLAUDE_CODE_PLUGIN_CACHE_DIR: "plugins" }],
    ["Claude Code", () => claudePlugin(box, { url: server.url, root: join(box.home, "plugins") }), { CLAUDE_CODE_PLUGIN_CACHE_DIR: "~/plugins" }],
    ["Codex", () => codexPlugin(box, { url: server.url, home: at("codex") }), { CODEX_HOME: at("codex") }],
    ["Codex", () => codexPlugin(box, { url: server.url, home: at("codex") }), { CODEX_HOME: "codex" }],
  ]) {
    write();
    const r = await runInTerminal(box, ["doctor"], { extraEnv: { TASKADE_MCP_URL: server.url, ...env } });
    assert.deepEqual(linesOf(r, name), [pluginLine(name, server, "user")], JSON.stringify(env));
    await checkPlugin(box, server, name, null, "without the variable");
  }
});

const TABLE = `[plugins."${PLUGIN}"]\n`;
const POLICY = `[plugins."${PLUGIN}".mcp_servers.taskade]\n`;

test("doctor sees the Taskade server of a Codex plugin", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "codex");
  for (const [name, options] of Object.entries({
    "as Codex writes it": { config: `[marketplaces.taskade-skills]\nsource_type = "git"\n\n${TABLE}enabled = true\n\n[plugins."other@x"]\nenabled = false\n` },
    "no enabled key": { config: TABLE },
    "a policy that keeps the server on": { config: `${TABLE}enabled = true\n\n${POLICY}enabled = true\n` },
    "an array of tables after it": { config: `${TABLE}\n[[skills.config]]\nenabled = false\n` },
    "a table inside one line": { config: `plugins = { "${PLUGIN}" = { version = 1.5, enabled = true } }\n` },
    "a list and a string of many lines before it": { config: `notify = [\n  ["a"], # [note]\n  { b = 1 },\n]\ntext = """\n[note]\n"""\n${TABLE}` },
    "an escape in the name": { config: '[plugins."taskade\\u0040taskade-skills"]\n' },
    "a comment and a string that look like a switch": { config: `${TABLE}# enabled = false\nnote = "enabled = false # {"\n` },
    "a byte order mark": { config: `\uFEFF${TABLE}` },
    "Windows line ends and a comment": { config: `${TABLE}enabled = true # on\n`.replaceAll("\n", "\r\n") },
    "the other Taskade plugin": { id: "taskade@taskade" },
    "a trailing slash": { url: `${server.url}/` },
  })) {
    codexPlugin(box, { url: server.url, ...options });
    assert.deepEqual(
      await clientLines(box, server, "Codex"),
      [pluginLine("Codex", { url: options.url || server.url }, "user", options.id)],
      name,
    );
  }
  assert.deepEqual(calls(box, "codex"), []);
});

test("doctor names no Codex plugin that is off, not installed, or for another server", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "codex");
  for (const [name, set] of Object.entries({
    "off": () => codexPlugin(box, { url: server.url, config: `${TABLE}enabled = false\n` }),
    "its server is off": () => codexPlugin(box, { url: server.url, config: `${TABLE}enabled = true\n\n${POLICY}enabled = false\n` }),
    "all plugins are off": () => codexPlugin(box, { url: server.url, config: `${TABLE}\n[features]\nplugins = false\n` }),
    "all plugins are off, with a dotted key": () => codexPlugin(box, { url: server.url, config: `features.plugins = false\n${TABLE}` }),
    "all plugins are off, with a table inside one line": () => codexPlugin(box, { url: server.url, config: `features = { plugins = false }\n${TABLE}` }),
    "its server is off, with a table inside one line": () =>
      codexPlugin(box, { url: server.url, config: `${TABLE}mcp_servers = { other = { enabled = true }, taskade = { enabled = false } }\n` }),
    "all plugins are off, after a string of many lines": () =>
      codexPlugin(box, { url: server.url, config: `instructions = """\n[note]\n"""\nfeatures.plugins = false\n${TABLE}` }),
    "all plugins are off, after a list of many lines": () =>
      codexPlugin(box, { url: server.url, config: `notify = [\n  ["a"], # [note]\n  { b = 1 },\n]\nfeatures.plugins = false\n${TABLE}` }),
    "another server URL": () => codexPlugin(box, { url: "https://example.com/mcp" }),
    "on, but not installed": () => rmSync(join(dirname(codexPlugin(box, { url: server.url }).config), "plugins"), { recursive: true }),
  })) {
    set();
    await checkPlugin(box, server, "Codex", null, name);
  }
});

test("doctor names the first of two Codex plugins that use one server name", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "codex");
  const first = '[plugins."taskade@taskade"]\n';
  for (const [config, plugin] of [
    [`${TABLE}\n${first}`, "taskade@taskade"],
    [`${TABLE}\n${first}enabled = false\n`, PLUGIN],
    // The first plugin holds the name, also when its own server is off.
    [`${TABLE}\n${first}\n[plugins."taskade@taskade".mcp_servers.taskade]\nenabled = false\n`, null],
    [`${TABLE}\n${first}\n${POLICY}enabled = false\n`, "taskade@taskade"],
  ]) {
    codexPlugin(box, { url: server.url, id: "taskade@taskade", config });
    codexPlugin(box, { url: server.url, config });
    assert.deepEqual(await clientLines(box, server, "Codex"), plugin ? [pluginLine("Codex", server, "user", plugin)] : NOT_FOUND.Codex, config);
  }
});

test("doctor finds the plugin that holds a server name for the user and for the project", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "codex");
  const { root } = gitFolders(box);
  const first = '[plugins."taskade@taskade"]\n';
  mkdirSync(join(root, ".codex"));
  // For the user, the first plugin holds the name and its server is off. Only this project turns the first plugin off.
  writeFileSync(join(root, ".codex", "config.toml"), `${first}enabled = false\n`);
  const config = `${TABLE}\n${first}\n[plugins."taskade@taskade".mcp_servers.taskade]\nenabled = false\n\n[projects.'${root}']\ntrust_level = "trusted"\n`;
  codexPlugin(box, { url: server.url, id: "taskade@taskade", config });
  codexPlugin(box, { url: server.url, config });
  await checkPlugin({ ...box, cwd: root }, server, "Codex", "project");
  await checkPlugin({ ...box, cwd: box.home }, server, "Codex", null, "another folder");
});

test("doctor follows the project file of a trusted Codex project with brackets in its name", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "codex");
  const cwd = join(realpathSync(box.root), "app [1]");
  mkdirSync(join(cwd, ".codex"), { recursive: true });
  writeFileSync(join(cwd, ".codex", "config.toml"), `${TABLE}enabled = false\n`);
  codexPlugin(box, { url: server.url, config: `${TABLE}\n[projects.'${cwd}']\ntrust_level = "trusted"\n` });
  await checkPlugin({ ...box, cwd }, server, "Codex", null);
});

test("versions sort in the order of Codex", () => {
  const semver = [
    ...["0.9.1", "0.10.4", "1.0.0-1", "1.0.0--a", "1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-alpha-x", "1.0.0-beta"],
    ...["1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0-rc-1", "1.0.0", "1.0.0+a", "1.0.0+b", "1.0.1"],
  ];
  assert.deepEqual([...semver].reverse().sort(compareVersions), semver);
  // Plain text, because one of the two is not a SemVer version.
  for (const pair of [["v1.10.0", "v1.9.0"], ["01.2.3", "1.0.0"], ["1.0", "1.0.0"], ["0.10.4", "nightly"]]) {
    assert.deepEqual([...pair].reverse().sort(compareVersions), pair);
  }
});

test("doctor reads the version and the server file that Codex loads", async (t) => {
  const server = await fakeMcpServer(t);
  // Codex loads the second version of each pair.
  for (const [low, high] of [["0.9.1", "0.10.4"], ["v9.0.0", "local"]]) {
    for (const version of [low, high]) {
      const box = sandbox(t);
      fakeCommand(box, "codex");
      for (const v of [low, high]) codexPlugin(box, { url: v === version ? server.url : "https://example.com/mcp", version: v });
      await checkPlugin(box, server, "Codex", version === high ? "user" : null, `the server is in ${version}`);
    }
  }
  // Only a plugin in the Agent Plugins format keeps its servers in mcp.json.
  for (const agentPlugin of [true, false]) {
    const box = sandbox(t);
    fakeCommand(box, "codex");
    const { servers } = codexPlugin(box, { url: server.url, agentPlugin });
    await checkPlugin(box, server, "Codex", "user");
    renameSync(servers, join(dirname(servers), agentPlugin ? ".mcp.json" : "mcp.json"));
    await checkPlugin(box, server, "Codex", null, "the file of the other format");
  }
});

test("doctor follows the project files of Codex, and only when the user trusts the project", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "codex");
  const { root, sub, worktree } = gitFolders(box);
  // On Windows, Codex writes the folder in lower case.
  const trust = (folder, level = "trusted") => `\n[projects.'${WINDOWS ? folder.toLowerCase() : folder}']\ntrust_level = "${level}"\n`;
  const on = `${TABLE}enabled = true\n`;
  const off = `${TABLE}enabled = false\n`;
  const entry = (name) => `[mcp_servers.${name}]\nurl = "https://old.example.com/mcp"\n`;
  // The user file, the project files, and the scope in the root, in the subfolder and in the worktree.
  for (const [config, files, scopes] of [
    [on, [[root, off]], ["user", "user", "user"]],
    [on + trust(root), [[root, off]], [null, null, "user"]],
    [on + trust(root), [[sub, off]], ["user", null, "user"]],
    [on + trust(root), [[root, off], [sub, on]], [null, "user", "user"]],
    [on + trust(root), [[worktree, off]], ["user", "user", null]],
    [on + trust(root) + trust(worktree, "untrusted"), [[worktree, off]], ["user", "user", "user"]],
    [on + trust(root), [[root, `${POLICY}enabled = false\n`]], [null, null, "user"]],
    [trust(root), [[root, on]], ["project", "project", null]],
    // The table of the project changes one key and keeps the others.
    [`${on}\n${POLICY}enabled = false\n${trust(root)}`, [[root, `plugins = { "${PLUGIN}" = { enabled = true } }\n`]], [null, null, null]],
    // An entry of the project with the same name hides the server of the plugin.
    [on + trust(root), [[root, entry("taskade")]], [null, null, "user"]],
    [on + trust(root), [[root, entry("other")]], ["user", "user", "user"]],
    [on, [[root, entry("taskade")]], ["user", "user", "user"]],
  ]) {
    for (const folder of [root, sub, worktree]) rmSync(join(folder, ".codex"), { recursive: true, force: true });
    codexPlugin(box, { url: server.url, config });
    for (const [folder, text] of files) {
      mkdirSync(join(folder, ".codex"), { recursive: true });
      writeFileSync(join(folder, ".codex", "config.toml"), text);
    }
    for (const [i, cwd] of [root, sub, worktree].entries()) {
      await checkPlugin({ ...box, cwd }, server, "Codex", scopes[i], JSON.stringify([config, files, i]));
    }
  }
});

test("doctor names the servers that a client loads when it has an entry and a plugin", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  fakeCommand(box, "claude");
  fakeCommand(box, "codex");
  claudePlugin(box, { url: server.url });
  const { config } = codexPlugin(box, { url: server.url });
  const table = readFileSync(config, "utf8");
  // Claude Code drops the plugin server only for an entry with the same URL. Codex drops it for each entry with the name taskade.
  for (const [url, dropped] of [[server.url, true], [`${server.url}/`, true], ["http://localhost:3000/mcp", false]]) {
    writeFileSync(join(box.home, ".claude.json"), JSON.stringify({ mcpServers: { taskade: { type: "http", url } } }));
    writeFileSync(config, `${table}\n[mcp_servers.taskade]\nurl = "${url}"\n`);
    const claude = await clientLines(box, server, "Claude Code");
    assert.match(claude[0], /in ~[\\/]\.claude\.json \(user, sign-in\)/);
    assert.deepEqual(claude.slice(1), dropped ? [] : [pluginLine("Claude Code", server, "user")]);
    const codex = await clientLines(box, server, "Codex");
    assert.equal(codex.length, 1);
    assert.match(codex[0], /in ~[\\/]\.codex[\\/]config\.toml \(user, sign-in\)/);
  }
});

// The layout of the text

test("doctor gives each sentence of a long check its own line, and the result object keeps one text", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "code");
  const server = await fakeMcpServer(t, "forbidden");
  const env = { TASKADE_MCP_URL: server.url };
  const text = await runCli(box, ["doctor"], env);
  for (const lines of [
    // A check that fits in 80 columns stays on one line.
    [`ok    Node.js ${process.version}. This CLI needs Node.js 18 or later.`],
    ["ok    The server answers.", "      Without sign-in it returns 401 and names its sign-in metadata."],
    ["--    TASKADE_TOKEN is not set, so the token check is skipped.", "      Clients that sign in need no token."],
    [
      "--    VS Code: installed, no taskade server found in .vscode/mcp.json of this folder.",
      "      The CLI cannot read the user profile.",
      "      Next: npx @taskade/cli plug vscode",
    ],
  ]) {
    assert.ok(text.stdout.includes(`\n${lines.join("\n")}\n`), `${lines[0]}\n${text.stdout}`);
  }
  const { checks } = JSON.parse((await runCli(box, ["doctor", "--json"], env)).stdout);
  const messages = checks.map((c) => c.message);
  assert.ok(messages.includes("The server answers. Without sign-in it returns 401 and names its sign-in metadata."));
  assert.ok(messages.includes("TASKADE_TOKEN is not set, so the token check is skipped. Clients that sign in need no token."));
  assert.ok(messages.includes("VS Code: installed, no taskade server found in .vscode/mcp.json of this folder. The CLI cannot read the user profile."));

  // A long Next line: each sentence starts under the first one.
  const refused = await runCli(box, ["doctor"], { ...env, TASKADE_TOKEN: GOOD });
  assert.ok(
    refused.stdout.includes(
      "\n      Next: Act on the reason above.\n" +
        "            On a Free workspace, verify your email address.\n" +
        "            If the reason names the plan, check the plan of the workspace in Taskade.\n",
    ),
    refused.stdout,
  );
  const json = JSON.parse((await runCli(box, ["doctor", "--json"], { ...env, TASKADE_TOKEN: GOOD })).stdout);
  assert.equal(
    json.checks.find((c) => c.group === "token").next,
    "Act on the reason above. On a Free workspace, verify your email address. If the reason names the plan, check the plan of the workspace in Taskade.",
  );
});

test("doctor: the next step for a file that JSON.parse refuses names the JSON that the CLI reads", async (t) => {
  const box = sandbox(t);
  const server = await fakeMcpServer(t);
  const env = { TASKADE_MCP_URL: server.url };
  const file = join(box.home, ".cursor", "mcp.json");
  mkdirSync(dirname(file));
  const next = async () => JSON.parse((await runCli(box, ["doctor", "--json"], env)).stdout).checks.find((c) => c.status === "fail").next;

  // Some clients read a file with comments, so the CLI does not say that the client cannot read the file.
  writeFileSync(file, '{\n  // my servers\n  "mcpServers": {}\n}\n');
  assert.equal(await next(), "Fix the file. The CLI reads only JSON with no comment and no trailing comma.");
  const text = await runCli(box, ["doctor"], env);
  assert.ok(text.stdout.includes("\n      Next: Fix the file.\n            The CLI reads only JSON with no comment and no trailing comma.\n"), text.stdout);

  writeFileSync(file, '{ "mcpServers": [] }');
  assert.equal(await next(), "Fix the file. The client cannot read it either.");
});
