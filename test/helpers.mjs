// Test helpers. Every test runs in a temporary folder with its own HOME,
// USERPROFILE, APPDATA, and PATH, so no test reads or writes a real client config.

import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.mjs";
import { AGENT_VARIABLES } from "../src/system.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const CLI = join(here, "..", "bin", "cli.mjs");
const FAKE = join(here, "fixtures", "fake-client.mjs");
const IS_WINDOWS = process.platform === "win32";

const SCRUB =
  /^(path|home|userprofile|appdata|localappdata|xdg_config_home|codex_home|claude_config_dir|claude_code_plugin_cache_dir|taskade_token|taskade_mcp_url|wayland_display|display)$/i;

/** A temporary folder with home/, work/ (the current folder) and bin/ (the only PATH entry). */
export function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), "taskade-cli-test-"));
  const home = join(root, "home");
  const cwd = join(root, "work");
  const bin = join(root, "bin");
  const logs = join(root, "logs");
  for (const dir of [home, cwd, bin, logs]) mkdirSync(dir, { recursive: true });
  // An agent can run these tests, so its variables go too.
  const agents = AGENT_VARIABLES.map((v) => v.name);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !SCRUB.test(k) && !agents.includes(k.toUpperCase())));
  Object.assign(env, {
    PATH: bin,
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, "AppData", "Roaming"),
    LOCALAPPDATA: join(home, "AppData", "Local"),
    FAKE_LOG_DIR: logs,
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, home, cwd, bin, logs, env };
}

/** Put a fake command on the PATH of the sandbox. */
export function fakeCommand(box, name) {
  if (IS_WINDOWS) {
    writeFileSync(join(box.bin, `${name}.cmd`), `@"${process.execPath}" "${FAKE}" ${name} %*\r\n`);
  } else {
    const file = join(box.bin, name);
    writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" ${name} "$@"\n`);
    chmodSync(file, 0o755);
  }
}

/** The calls that a fake command recorded. */
export function calls(box, name) {
  const file = join(box.logs, `${name}.log`);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/**
 * Write the files that `claude plugin install` writes (Claude Code 2.1.355), with the keys that the CLI reads.
 * `installs` holds the scope of each install record. `on` holds the value of the plugin in each settings file.
 * Returns the path of each file.
 */
export function claudePlugin(
  box,
  { url, id = "taskade@taskade-skills", installs = ["user"], on = { user: true }, dir = join(box.home, ".claude"), root = join(dir, "plugins") },
) {
  const [name, marketplace] = id.split("@");
  const installPath = join(root, "cache", marketplace, name, "0.10.4");
  const settings = {
    user: join(dir, "settings.json"),
    project: join(box.cwd, ".claude", "settings.json"),
    local: join(box.cwd, ".claude", "settings.local.json"),
  };
  for (const [scope, file] of Object.entries(settings)) {
    if (scope in on) write(file, JSON.stringify({ enabledPlugins: { [id]: on[scope] } }));
    else rmSync(file, { force: true });
  }
  const record = (scope) => ({ scope, installPath, version: "0.10.4", ...(scope === "user" ? {} : { projectPath: realpathSync(box.cwd) }) });
  const files = { ...settings, installed: join(root, "installed_plugins.json"), servers: join(installPath, ".mcp.json") };
  write(files.installed, JSON.stringify({ version: 2, plugins: { [id]: installs.map(record) } }));
  write(files.servers, JSON.stringify({ mcpServers: { taskade: { type: "http", url } } }));
  return files;
}

/**
 * Write the files that `codex plugin add` writes (Codex 0.179.0): config.toml and the plugin with its server.
 * With `agentPlugin`, the plugin has the Agent Plugins format, and mcp.json holds the server. Else .mcp.json holds it.
 */
export function codexPlugin(
  box,
  { url, id = "taskade@taskade-skills", config = `[plugins."${id}"]\nenabled = true\n`, version = "0.10.4", agentPlugin = true, home = join(box.home, ".codex") },
) {
  const [name, marketplace] = id.split("@");
  const root = join(home, "plugins", "cache", marketplace, name, version);
  const files = { config: join(home, "config.toml"), servers: join(root, agentPlugin ? "mcp.json" : ".mcp.json") };
  write(files.config, config);
  write(join(root, "plugin.json"), JSON.stringify({ name, ...(agentPlugin ? { $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json" } : {}) }));
  write(files.servers, JSON.stringify({ mcpServers: { taskade: { type: "streamable-http", url } } }));
  return files;
}

/** Make the work folder of the sandbox a git repository with a subfolder and a worktree. Returns the real path of each folder. */
export function gitFolders(box) {
  const root = realpathSync(box.cwd);
  const folders = { root, sub: join(root, "packages", "app"), worktree: join(realpathSync(box.root), "worktree") };
  mkdirSync(folders.sub, { recursive: true });
  // Git links a worktree and its main checkout with these two files, with forward slashes on each system.
  const link = join(root, ".git", "worktrees", "worktree");
  write(join(folders.worktree, ".git"), `gitdir: ${link.replaceAll("\\", "/")}\n`);
  write(join(link, "gitdir"), `${join(folders.worktree, ".git").replaceAll("\\", "/")}\n`);
  return folders;
}

/** Run the CLI as a child process. Its stdin is a pipe, so it is not interactive. */
export function runCli(box, args, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: box.cwd,
      env: { ...box.env, ...extraEnv },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.stdin.end();
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

/** Run the CLI in this process as if in a terminal. `answer` is the reply to each question. */
export async function runInTerminal(box, args, { answer = false, extraEnv = {} } = {}) {
  let stdout = "";
  let stderr = "";
  const questions = [];
  const code = await main(args, {
    env: { ...box.env, ...extraEnv },
    cwd: box.cwd,
    platform: process.platform,
    interactive: true,
    stdout: { write: (s) => (stdout += s) },
    stderr: { write: (s) => (stderr += s) },
    ask: async (q) => {
      questions.push(q);
      return answer;
    },
  });
  return { code, stdout, stderr, questions };
}

/** The command `script` of macOS and Linux gives a real pseudo terminal, with no dependency. */
export const HAS_PTY = !IS_WINDOWS && existsSync("/usr/bin/script");

/**
 * Run bin/cli.mjs in a real pseudo terminal, where nobody answers. `redirect` is a redirection of the shell, such as "2>/dev/null".
 * `waited` is true when the CLI did not end in `limit` milliseconds. The answer "n" then ends it.
 */
export function runInPty(box, args, { extraEnv = {}, redirect = "", limit = 10000 } = {}) {
  const quote = (word) => `'${word.replace(/'/g, "'\\''")}'`;
  const inner = `${[process.execPath, CLI, ...args].map(quote).join(" ")} ${redirect}; echo "exit:$?"`;
  const terminal = process.platform === "darwin" ? `-q /dev/null /bin/sh -c ${quote(inner)}` : `-q -c ${quote(inner)} /dev/null`;
  return new Promise((resolve) => {
    // `script` of macOS refuses the socket that Node.js gives as stdin, so `cat` puts a pipe between the two.
    const child = spawn("/bin/sh", ["-c", `/bin/cat | /usr/bin/script ${terminal}`], {
      cwd: box.cwd,
      env: { ...box.env, SHELL: "/bin/sh", TERM: "xterm-256color", ...extraEnv },
      stdio: ["pipe", "pipe", "inherit"],
    });
    let output = "";
    let waited = false;
    const timer = setTimeout(() => {
      waited = true;
      child.stdin.write("n\n");
    }, limit);
    child.stdout.on("data", (d) => {
      output += d;
      if (/exit:\d+/.test(output)) child.stdin.end();
    });
    child.on("close", () => {
      clearTimeout(timer);
      const [, text, code] = /^([^]*)exit:(\d+)/.exec(output.replaceAll("\r\n", "\n")) ?? [null, output, NaN];
      resolve({ code: Number(code), output: text, waited });
    });
  });
}

/**
 * A fake MCP server on 127.0.0.1. `mode` sets the answer for the good token:
 * "json", "sse", "forbidden", or "empty" (no tools). The good token is "tskdp_good_token_123".
 * Every request is recorded in `requests`.
 */
export async function fakeMcpServer(t, mode = "json") {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, headers: req.headers, body });
    const base = `http://127.0.0.1:${server.address().port}`;
    const json = (status, value, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(value));
    };

    if (req.method === "GET" && req.url === "/mcp/.well-known/oauth-protected-resource") {
      return json(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ["mcp"] });
    }
    if (req.method === "GET" && req.url === "/.well-known/oauth-authorization-server") {
      return json(200, {
        issuer: base,
        authorization_endpoint: `${base}/oauth2/authorize`,
        token_endpoint: `${base}/oauth2/token`,
        registration_endpoint: `${base}/oauth2/register`,
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (req.url !== "/mcp") return json(404, { error: "Not found" });

    const auth = req.headers.authorization;
    const challenge = { "www-authenticate": `Bearer realm="mcp", resource_metadata="${base}/mcp/.well-known/oauth-protected-resource"` };
    if (!auth) return json(401, { error: "Unauthorized" }, challenge);
    if (auth !== "Bearer tskdp_good_token_123") return json(401, { error: "Invalid or expired token" }, challenge);
    if (mode === "forbidden") return json(403, { error: "MCP access is not available on this workspace's current plan." });
    if (req.method === "DELETE") {
      res.writeHead(204);
      return res.end();
    }

    const message = JSON.parse(body);
    if (message.id === undefined) {
      res.writeHead(202);
      return res.end();
    }
    if (message.method !== "initialize" && req.headers["mcp-session-id"] !== "session-1") {
      return json(400, { jsonrpc: "2.0", id: message.id, error: { code: -32000, message: "No valid session" } });
    }
    const result =
      message.method === "initialize"
        ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } }
        : { tools: mode === "empty" ? [] : [{ name: "list_spaces" }, { name: "create_task" }] };
    const answer = { jsonrpc: "2.0", id: message.id, result };
    const headers = message.method === "initialize" ? { "mcp-session-id": "session-1" } : {};
    if (mode === "sse") {
      res.writeHead(200, { "content-type": "text/event-stream", ...headers });
      res.write(": comment\n\n");
      res.write(`event: message\ndata: ${JSON.stringify(answer)}\n\n`);
      return res.end();
    }
    return json(200, answer, headers);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, requests };
}

/** A URL on 127.0.0.1 where nothing listens. */
export async function downUrl() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return `http://127.0.0.1:${port}/mcp`;
}
