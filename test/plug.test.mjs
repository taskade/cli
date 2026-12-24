import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { VERSION } from "../src/cli.mjs";
import { REASONS } from "../src/plug.mjs";
import { AGENT_VARIABLES } from "../src/system.mjs";
import { HAS_PTY, calls, claudePlugin, codexPlugin, downUrl, fakeCommand, gitFolders, runCli, runInPty, runInTerminal, sandbox } from "./helpers.mjs";

const SERVER = "https://www.taskade.com/mcp";
const TOKEN = "tskdp_secret_value_0123456789";
const POSIX = process.platform !== "win32";
// The command of VS Code as `plug` prints it. test/printed-command.test.mjs runs this line in each shell.
const CODE_LINE = POSIX
  ? `code --add-mcp '{"name":"taskade","type":"http","url":"https://www.taskade.com/mcp"}'`
  : String.raw`code --add-mcp "{\""name\"":\""taskade\"",\""type\"":\""http\"",\""url\"":\""https://www.taskade.com/mcp\""}"`;
const CLAUDE_FORM = "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Taskade&connectorUrl=";
const CLAUDE_LINK = `${CLAUDE_FORM}https%3A%2F%2Fwww.taskade.com%2Fmcp`;
const CLIPBOARD = { darwin: "pbcopy", win32: "clip" }[process.platform] || "xclip";

function cursorFile(box) {
  return join(box.home, ".cursor", "mcp.json");
}

function writeJson(file, value, text) {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text ?? JSON.stringify(value, null, 2) + "\n");
}

function backups(file) {
  const dir = join(file, "..");
  const base = file.split(/[\\/]/).pop();
  return readdirSync(dir).filter((f) => f.startsWith(`${base}.bak-`));
}

function noTokenIn(r) {
  assert.ok(!r.stdout.includes(TOKEN), "stdout must not hold the full token");
  assert.ok(!r.stderr.includes(TOKEN), "stderr must not hold the full token");
}

// --print for each client

test("plug claude-code --print shows the command and runs nothing", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const r = await runCli(box, ["plug", "claude-code", "--print"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /claude mcp add --transport http --scope user taskade https:\/\/www\.taskade\.com\/mcp/);
  assert.match(r.stdout, /Nothing changed/);
  assert.deepEqual(calls(box, "claude"), []);
});

test("plug claude is an alias of claude-code", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "claude", "--print"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /claude mcp add --transport http --scope user taskade/);
});

test("plug codex --print shows both commands", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "codex", "--print"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /codex mcp add taskade --url https:\/\/www\.taskade\.com\/mcp/);
  assert.match(r.stdout, /codex mcp login taskade/);
});

test("plug cursor --print shows the block and writes nothing", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--print"]);
  assert.equal(r.code, 0);
  const block = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"), r.stdout.lastIndexOf("}") + 1));
  assert.deepEqual(block, { mcpServers: { taskade: { url: SERVER } } });
  assert.throws(() => statSync(cursorFile(box)));
});

test("plug vscode --print shows the code --add-mcp command", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "vscode", "--print"]);
  assert.equal(r.code, 0);
  assert.ok(r.stdout.includes(`  ${CODE_LINE}\n`), r.stdout);
});

test("plug vscode --project --print shows the .vscode/mcp.json block with servers", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "vscode", "--project", "--print"]);
  assert.equal(r.code, 0);
  const block = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"), r.stdout.lastIndexOf("}") + 1));
  assert.deepEqual(block, { servers: { taskade: { type: "http", url: SERVER } } });
});

test("plug claude-desktop --print gives the link, then the 3 steps, and copies nothing", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, CLIPBOARD);
  const r = await runCli(box, ["plug", "claude-desktop", "--print"]);
  assert.equal(r.code, 0);
  const link = r.stdout.indexOf(`\n  ${CLAUDE_LINK}\n`);
  assert.ok(link > 0 && link < r.stdout.indexOf("\n  1. "), r.stdout);
  assert.match(r.stdout, /with the Taskade URL filled in/);
  assert.match(r.stdout, /an owner adds the connector for the whole organization/);
  assert.match(r.stdout, /1\. .*Connectors/);
  // Each sentence of a step has its own line.
  assert.match(r.stdout, /2\. .*Add custom connector"\.\n     Type Taskade as the name and paste https:\/\/www\.taskade\.com\/mcp as the URL\.\n/);
  assert.match(r.stdout, /3\. .*sign in/);
  // The reason comes before the link, so that the user knows why the CLI gives steps.
  const reason = r.stdout.indexOf("This CLI cannot add one for you.");
  assert.ok(reason >= 0 && reason < link, r.stdout);
  // Only the line of the link is longer than 80 columns. The link must stay in one piece.
  assert.deepEqual(r.stdout.split("\n").filter((line) => line.length > 80 && !line.includes(CLAUDE_LINK)).map((line) => line.trim()), [
    'Keep the default sign-in settings and click "Continue" until you can click "Add".',
  ]);
  assert.doesNotMatch(r.stdout, /Copied/);
  assert.deepEqual(calls(box, CLIPBOARD), []);
});

test("plug claude-desktop puts another server URL in the link as one parameter", async (t) => {
  const box = sandbox(t);
  for (const url of ["http://127.0.0.1:8080/mcp", "https://example.com/mcp?team=a&x=1#top"]) {
    const r = await runCli(box, ["plug", "claude-desktop", "--print"], { TASKADE_MCP_URL: url });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes(`\n  ${CLAUDE_FORM}${encodeURIComponent(url)}\n`), r.stdout);
  }
});

test("plug cursor never shows the token of an old entry of the local package", async (t) => {
  const box = sandbox(t);
  const old = { command: "npx", args: ["-y", "@taskade/mcp-server"], env: { TASKADE_API_KEY: TOKEN } };
  writeJson(cursorFile(box), { mcpServers: { taskade: old } });
  const original = readFileSync(cursorFile(box), "utf8");
  const printed = await runCli(box, ["plug", "cursor", "--print"]);
  assert.equal(printed.code, 0);
  assert.match(printed.stdout, /"TASKADE_API_KEY": "tskdp_…"/);
  noTokenIn(printed);
  const applied = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(applied.code, 0);
  noTokenIn(applied);
  assert.deepEqual(JSON.parse(readFileSync(cursorFile(box), "utf8")).mcpServers.taskade, { url: SERVER });
  const [backup] = backups(cursorFile(box));
  assert.equal(readFileSync(join(box.home, ".cursor", backup), "utf8"), original, "the backup keeps the real token");
});

test("cursor: the diff masks a token that the file holds with a JSON escape", async (t) => {
  const box = sandbox(t);
  // An escape in the first letter, in the underscore, after the prefix, and in the middle of the token.
  for (const [plain, escape] of [["t", "\\u0074"], ["_", "\\u005F"], ["_s", "_\\u0073"], ["value", "v\\u0061lue"]]) {
    const escaped = TOKEN.replace(plain, escape);
    const text = `{\n  "mcpServers": {\n    "other": { "url": "https://ex\\u0061mple.com/mcp" },\n    "taskade": { "env": { "TASKADE_API_KEY": "${escaped}" } }\n  }\n}\n`;
    writeJson(cursorFile(box), null, text);
    const r = await runCli(box, ["plug", "cursor", "--yes"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^-.*"TASKADE_API_KEY": "tskdp_…"/m);
    assert.ok(!r.stdout.includes("0123456789"), "the diff must not hold the end of the token");
    assert.ok(r.stdout.includes("https://ex\\u0061mple.com/mcp"), "a line with no token keeps its escapes");
    const copies = backups(cursorFile(box)).map((name) => readFileSync(join(box.home, ".cursor", name), "utf8"));
    assert.ok(copies.includes(text), "the backup keeps the real bytes");
  }
});

test("on a pipe with no flag, plug only prints", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const a = await runCli(box, ["plug", "claude-code"]);
  const b = await runCli(box, ["plug", "cursor"]);
  assert.equal(a.code, 0);
  assert.equal(b.code, 0);
  assert.match(b.stdout, /--yes/);
  assert.deepEqual(calls(box, "claude"), []);
  assert.throws(() => statSync(cursorFile(box)));
});

// plug for an agent

/** The commands of all clients, and the folder of Grok Build. */
function allClients(box) {
  for (const name of ["claude", "codex", "code", CLIPBOARD]) fakeCommand(box, name);
  mkdirSync(join(box.home, ".cursor"), { recursive: true });
}

/** Each client that asks a question, with the start of that question. */
const QUESTIONS = { "claude-code": "Run this command?", codex: "Run these commands?", cursor: "Write ~", vscode: "Run this command?" };

test("in a terminal with a variable of an agent, plug shows the change, asks nothing and changes nothing", async (t) => {
  const box = sandbox(t);
  allClients(box);
  for (const { name } of AGENT_VARIABLES) {
    // Codex sets the id of its thread, and AI_AGENT holds a name.
    const extraEnv = { [name]: name === "CODEX_THREAD_ID" ? "0199-abcd" : name === "AI_AGENT" ? "some-agent_1-2-3" : "1" };
    for (const client of Object.keys(QUESTIONS)) {
      const r = await runInTerminal(box, ["plug", client], { answer: true, extraEnv });
      assert.equal(r.code, 0, `${name} ${client}`);
      assert.deepEqual(r.questions, []);
      assert.equal(r.stderr, "");
      const end = `${name} is set. The CLI asks an AI agent no question.\nNothing changed. After the user agrees, run: npx -y @taskade/cli plug ${client} --yes\n`;
      assert.ok(r.stdout.endsWith("\n" + end), r.stdout);
      // The change is the text of a pipe. Only the last lines differ.
      const pipe = await runCli(box, ["plug", client]);
      assert.equal(r.stdout.slice(0, -end.length), pipe.stdout.replace(/Nothing changed\. To apply it, run: .*\n$/, ""));
      assert.doesNotMatch(r.stdout, /some-agent|0199-abcd/, "the CLI prints the name of the variable and not its value");
    }
  }
  for (const name of ["claude", "codex", "code"]) assert.deepEqual(calls(box, name), []);
  assert.throws(() => statSync(cursorFile(box)));
});

test("for an agent in a terminal, the command keeps --project and --token, and plug claude-desktop copies nothing", async (t) => {
  const box = sandbox(t);
  allClients(box);
  const extraEnv = { CLAUDECODE: "1", TASKADE_TOKEN: TOKEN };
  const r = await runInTerminal(box, ["plug", "cursor", "--project", "--token"], { answer: true, extraEnv });
  assert.deepEqual(r.questions, []);
  assert.match(r.stdout, /\nNothing changed\. After the user agrees, run: npx -y @taskade\/cli plug cursor --project --token --yes\n$/);
  noTokenIn(r);
  const desktop = await runInTerminal(box, ["plug", "claude-desktop"], { extraEnv });
  assert.equal(desktop.stdout, (await runCli(box, ["plug", "claude-desktop"])).stdout);
  assert.deepEqual(calls(box, CLIPBOARD), []);
});

test("in a terminal with no variable of an agent, or with one that is off, plug asks the question", async (t) => {
  const box = sandbox(t);
  allClients(box);
  const off = ["", " ", "0", "false", "No", "OFF"].flatMap((value) => AGENT_VARIABLES.map(({ name }) => ({ [name]: value })));
  for (const extraEnv of [{}, ...off]) {
    for (const [client, question] of Object.entries(QUESTIONS)) {
      const r = await runInTerminal(box, ["plug", client], { extraEnv });
      assert.equal(r.questions.length, 1, JSON.stringify(extraEnv));
      assert.ok(r.questions[0].startsWith(question), r.questions[0]);
      assert.ok(r.stdout.endsWith("\nNothing changed.\n"), r.stdout);
    }
  }
});

test("a variable of an agent changes no output on a pipe, with --json or with --print, and --yes still applies", async (t) => {
  const box = sandbox(t);
  allClients(box);
  const extraEnv = { CLAUDECODE: "1", AI_AGENT: "some-agent" };
  for (const client of [...Object.keys(QUESTIONS), "claude-desktop"]) {
    for (const flags of [[], ["--print"], ["--json"]]) {
      const args = ["plug", client, ...flags];
      assert.deepEqual(await runCli(box, args, extraEnv), await runCli(box, args), args.join(" "));
      if (flags.length === 0) continue;
      assert.deepEqual(await runInTerminal(box, args, { extraEnv }), await runInTerminal(box, args), args.join(" "));
    }
  }
  const applied = await runInTerminal(box, ["plug", "cursor", "--yes"], { extraEnv });
  assert.deepEqual([applied.code, applied.questions], [0, []]);
  assert.deepEqual(JSON.parse(readFileSync(cursorFile(box), "utf8")), { mcpServers: { taskade: { url: SERVER } } });
});

test("in a real pseudo terminal, plug ends for an agent and waits for a person", { skip: !HAS_PTY && "no command script" }, async (t) => {
  const box = sandbox(t);
  const agent = await runInPty(box, ["plug", "cursor"], { extraEnv: { CLAUDECODE: "1" } });
  assert.deepEqual([agent.waited, agent.code], [false, 0], agent.output);
  assert.match(agent.output, /\nCLAUDECODE is set\. The CLI asks an AI agent no question\.\nNothing changed\. After the user agrees, run: /);
  assert.doesNotMatch(agent.output, /\[y\/N\]/);
  const person = await runInPty(box, ["plug", "cursor"], { limit: 1500 });
  assert.deepEqual([person.waited, person.code], [true, 0], person.output);
  assert.match(person.output, /Write ~\/\.cursor\/mcp\.json\? \[y\/N\] /);
  // The question goes to stderr. When stderr is not a terminal, nobody sees it, so the CLI asks nothing.
  const hidden = await runInPty(box, ["plug", "cursor"], { redirect: "2>/dev/null" });
  assert.deepEqual([hidden.waited, hidden.code], [false, 0], hidden.output);
  assert.match(hidden.output, /\nNothing changed\. To apply it, run: npx @taskade\/cli plug cursor --yes\n/);
  assert.throws(() => statSync(cursorFile(box)));
});

test("--dry-run is another name of --print", async (t) => {
  const box = sandbox(t);
  allClients(box);
  for (const client of [...Object.keys(QUESTIONS), "claude-desktop"]) {
    for (const flags of [[], ["--json"], ["--project"]]) {
      const run = (flag) => runInTerminal(box, ["plug", client, flag, ...flags], { answer: true });
      assert.deepEqual(await run("--dry-run"), await run("--print"), `${client} ${flags}`);
    }
  }
  const both = await runCli(box, ["plug", "cursor", "--dry-run", "--yes"]);
  assert.deepEqual([both.code, both.stderr], [1, "Use --print or --yes, not both.\n"]);
  assert.deepEqual([calls(box, "claude"), calls(box, "codex"), calls(box, "code")], [[], [], []]);
  assert.throws(() => statSync(cursorFile(box)));
});

test("grok-build is an alias of cursor, and the case of a client name does not matter", async (t) => {
  const box = sandbox(t);
  const cursor = await runCli(box, ["plug", "cursor", "--json"]);
  for (const name of ["grok-build", "Grok-Build", "Cursor", "CURSOR"]) {
    // The result, the command in `apply` included, names the client by its id.
    assert.deepEqual(await runCli(box, ["plug", name, "--json"]), cursor, name);
  }
  assert.equal((await plugJson(box, ["CLAUDE"])).client, "claude-code");
  assert.equal((await plugJson(box, ["VSCode"])).client, "vscode");
});

// plug with no client

test("plug with no client lists the clients on the machine and changes nothing", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  mkdirSync(join(box.home, ".cursor"));
  const r = await runCli(box, ["plug"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Claude Code\s+npx @taskade\/cli plug claude-code/);
  assert.match(r.stdout, /Grok Build \(formerly Cursor\)\s+npx @taskade\/cli plug cursor/);
  // A client that the CLI did not find has its command too, under "Not found:".
  const [found, missing] = r.stdout.split("\n\nNot found:\n");
  assert.match(found, /^MCP clients on this machine:\n {2}Claude Code .*\n {2}Grok Build .*$/);
  assert.match(missing, /^ {2}Claude Desktop\s+npx @taskade\/cli plug claude-desktop\n {2}Codex\s+npx @taskade\/cli plug codex\n {2}VS Code\s+npx @taskade\/cli plug vscode\n/);
  assert.match(missing, /\nTo connect a client that the CLI did not find, run its command\.\n/);
  assert.ok(r.stdout.split("\n").every((line) => line.length <= 80), r.stdout);
  assert.deepEqual(calls(box, "claude"), []);
  assert.deepEqual(readdirSync(join(box.home, ".cursor")), []);
});

test("connect is an alias of plug", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["connect"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /No supported MCP client found/);
  // With no client, the list still gives the command of each client, so the user has a next step.
  for (const id of ["claude-code", "claude-desktop", "cursor", "codex", "vscode"]) {
    assert.match(r.stdout, new RegExp(`^ {2}\\S.*  npx @taskade/cli plug ${id}$`, "m"), id);
  }
  assert.doesNotMatch(r.stdout, /Not found:/);
  assert.ok(r.stdout.endsWith("\nNothing changed.\n"));
});

// JSON merge

test("cursor: --yes creates a new file", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(cursorFile(box), "utf8")), { mcpServers: { taskade: { url: SERVER } } });
  assert.deepEqual(backups(cursorFile(box)), []);
  assert.match(r.stdout, /Wrote ~[\\/]\.cursor[\\/]mcp\.json/);
});

test("cursor: --yes keeps other servers and other keys, and writes a backup", async (t) => {
  const box = sandbox(t);
  const before = { theme: "dark", mcpServers: { github: { url: "https://example.com/mcp" }, local: { command: "x" } } };
  const original = JSON.stringify(before, null, 4) + "\n";
  writeJson(cursorFile(box), null, original);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  const text = readFileSync(cursorFile(box), "utf8");
  assert.deepEqual(JSON.parse(text), {
    theme: "dark",
    mcpServers: { github: { url: "https://example.com/mcp" }, local: { command: "x" }, taskade: { url: SERVER } },
  });
  assert.match(text, /^ {4}"theme"/m, "keeps the indent of the file");
  const [backup] = backups(cursorFile(box));
  assert.ok(backup, "a backup is written");
  assert.equal(readFileSync(join(box.home, ".cursor", backup), "utf8"), original);
  assert.match(r.stdout, /\+\s+"taskade"/);
});

test("cursor: the merge changes only the lines of the taskade entry", async (t) => {
  const box = sandbox(t);
  const cases = [
    [
      '{\n    "mcpServers": {\n        "github": { "url": "https://example.com/mcp" }\n    }\n}\n',
      '{\n    "mcpServers": {\n        "github": { "url": "https://example.com/mcp" },\n        "taskade": {\n            "url": "https://www.taskade.com/mcp"\n        }\n    }\n}\n',
    ],
    [
      '{\n  "theme": "dark"\n}\n',
      '{\n  "theme": "dark",\n  "mcpServers": {\n    "taskade": {\n      "url": "https://www.taskade.com/mcp"\n    }\n  }\n}\n',
    ],
    [
      '{\n  "mcpServers": {\n    "taskade": { "url": "https://old.example.com" },\n    "x": { "url": "https://x.example.com" }\n  }\n}',
      '{\n  "mcpServers": {\n    "taskade": {\n      "url": "https://www.taskade.com/mcp"\n    },\n    "x": { "url": "https://x.example.com" }\n  }\n}',
    ],
    ['{"mcpServers":{}}', '{"mcpServers":{\n  "taskade": {\n    "url": "https://www.taskade.com/mcp"\n  }\n}}'],
    [
      '{\r\n  "mcpServers": {\r\n    "a": { "url": "https://a.example.com" }\r\n  }\r\n}\r\n',
      '{\r\n  "mcpServers": {\r\n    "a": { "url": "https://a.example.com" },\r\n    "taskade": {\r\n      "url": "https://www.taskade.com/mcp"\r\n    }\r\n  }\r\n}\r\n',
    ],
  ];
  for (const [before, after] of cases) {
    writeJson(cursorFile(box), null, before);
    const r = await runCli(box, ["plug", "cursor", "--yes"]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(readFileSync(cursorFile(box), "utf8"), after);
  }
});

test("cursor: an equal entry says already connected and changes nothing", async (t) => {
  const box = sandbox(t);
  const text = JSON.stringify({ mcpServers: { taskade: { url: SERVER } } });
  writeJson(cursorFile(box), null, text);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Already connected/);
  assert.equal(readFileSync(cursorFile(box), "utf8"), text);
  assert.deepEqual(backups(cursorFile(box)), []);
});

test("cursor: an entry with type http is equal, with and without a token", async (t) => {
  const box = sandbox(t);
  const headers = { Authorization: `Bearer ${TOKEN}` };
  for (const [entry, args] of [
    [{ type: "http", url: SERVER }, []],
    [{ type: "http", url: SERVER, headers }, ["--token"]],
  ]) {
    const text = JSON.stringify({ mcpServers: { taskade: entry } });
    writeJson(cursorFile(box), null, text);
    const r = await runCli(box, ["plug", "cursor", "--yes", ...args], { TASKADE_TOKEN: TOKEN });
    assert.equal(r.code, 0, r.stderr);
    noTokenIn(r);
    assert.match(r.stdout, /Already connected/);
    assert.equal(readFileSync(cursorFile(box), "utf8"), text);
    assert.deepEqual(backups(cursorFile(box)), []);
  }
});

test("cursor: an entry with another type, with other headers, or with no token yet is different", async (t) => {
  const box = sandbox(t);
  for (const [entry, args] of [
    [{ type: "sse", url: SERVER }, []],
    [{ type: "http", url: SERVER, headers: { "X-Team": "a" } }, []],
    [{ type: "http", url: SERVER }, ["--token"]],
  ]) {
    writeJson(cursorFile(box), { mcpServers: { taskade: entry } });
    const r = await runCli(box, ["plug", "cursor", "--print", ...args], { TASKADE_TOKEN: TOKEN });
    assert.equal(r.code, 0, r.stderr);
    noTokenIn(r);
    assert.match(r.stdout, /The file has a different taskade entry:/);
  }
});

test("cursor: a different entry is shown and replaced only after a yes", async (t) => {
  const box = sandbox(t);
  const old = { mcpServers: { taskade: { url: "https://old.example.com/mcp" } } };
  writeJson(cursorFile(box), old);

  const no = await runInTerminal(box, ["plug", "cursor"], { answer: false });
  assert.equal(no.code, 0);
  assert.equal(no.questions.length, 1);
  assert.match(no.stdout, /-\s+"url": "https:\/\/old\.example\.com\/mcp"/);
  assert.match(no.stdout, /\+\s+"url": "https:\/\/www\.taskade\.com\/mcp"/);
  assert.deepEqual(JSON.parse(readFileSync(cursorFile(box), "utf8")), old);

  const yes = await runInTerminal(box, ["plug", "cursor"], { answer: true });
  assert.equal(yes.code, 0);
  assert.deepEqual(JSON.parse(readFileSync(cursorFile(box), "utf8")), { mcpServers: { taskade: { url: SERVER } } });
  assert.equal(backups(cursorFile(box)).length, 1);
});

test("cursor: invalid JSON is refused and left unchanged", async (t) => {
  const box = sandbox(t);
  const text = '{ "mcpServers": { // a comment\n } }\n';
  writeJson(cursorFile(box), null, text);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not valid JSON/);
  assert.match(r.stderr, /Nothing changed/);
  assert.equal(readFileSync(cursorFile(box), "utf8"), text);
  assert.deepEqual(backups(cursorFile(box)), []);
});

test("cursor: a file that starts with a byte order mark is merged and keeps it", async (t) => {
  const box = sandbox(t);
  const text = '\uFEFF{\n  "mcpServers": {\n    "other": { "url": "https://other.example.com/mcp" }\n  }\n}\n';
  writeJson(cursorFile(box), null, text);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  const written = readFileSync(cursorFile(box), "utf8");
  assert.ok(written.startsWith("\uFEFF{"), "the byte order mark stays at the start");
  assert.deepEqual(JSON.parse(written.slice(1)), {
    mcpServers: { other: { url: "https://other.example.com/mcp" }, taskade: { url: SERVER } },
  });
  assert.equal(backups(cursorFile(box)).length, 1);
});

test("cursor: a full rewrite of a file that starts with a byte order mark keeps the mark", async (t) => {
  const box = sandbox(t);
  // JSON.parse uses the last of two equal keys. The in-place edit changes the first one,
  // so its check fails and the CLI writes the whole file again.
  const text = '\uFEFF{\n    "mcpServers": {},\n    "mcpServers": { "other": { "url": "https://other.example.com/mcp" } }\n}\n';
  writeJson(cursorFile(box), null, text);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  const expected = { mcpServers: { other: { url: "https://other.example.com/mcp" }, taskade: { url: SERVER } } };
  assert.equal(readFileSync(cursorFile(box), "utf8"), "\uFEFF" + JSON.stringify(expected, null, 4) + "\n");
  const [backup] = backups(cursorFile(box));
  assert.equal(readFileSync(join(box.home, ".cursor", backup), "utf8"), text, "the backup equals the old file");
});

test("doctor reads a client config that starts with a byte order mark", async (t) => {
  const box = sandbox(t);
  writeJson(cursorFile(box), null, "\uFEFF" + JSON.stringify({ mcpServers: { taskade: { url: SERVER } } }));
  const r = await runCli(box, ["doctor", "--json"], { TASKADE_MCP_URL: await downUrl() });
  const cursor = JSON.parse(r.stdout).checks.filter((c) => c.message.startsWith("Grok Build (formerly Cursor): "));
  assert.deepEqual(cursor.map((c) => c.status), ["ok"]);
});

test("cursor: a non-object mcpServers is refused", async (t) => {
  const box = sandbox(t);
  writeJson(cursorFile(box), { mcpServers: [] });
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /"mcpServers" in the file is not a JSON object/);
});

test("cursor: the file mode is kept", { skip: !POSIX }, async (t) => {
  const box = sandbox(t);
  writeJson(cursorFile(box), { mcpServers: {} });
  chmodSync(cursorFile(box), 0o640);
  const r = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(statSync(cursorFile(box)).mode & 0o777, 0o640);
  const [backup] = backups(cursorFile(box));
  assert.equal(statSync(join(box.home, ".cursor", backup)).mode & 0o777, 0o640);
});

test("cursor --project writes .cursor/mcp.json in the current folder", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--project", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(box.cwd, ".cursor", "mcp.json"), "utf8")), {
    mcpServers: { taskade: { url: SERVER } },
  });
  assert.throws(() => statSync(cursorFile(box)));
});

test("vscode --project --yes writes .vscode/mcp.json with the servers key", async (t) => {
  const box = sandbox(t);
  writeJson(join(box.cwd, ".vscode", "mcp.json"), { servers: { other: { type: "stdio", command: "x" } }, inputs: [] });
  const r = await runCli(box, ["plug", "vscode", "--project", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(box.cwd, ".vscode", "mcp.json"), "utf8")), {
    servers: { other: { type: "stdio", command: "x" }, taskade: { type: "http", url: SERVER } },
    inputs: [],
  });
});

// --token

test("--token writes the token to the file but never prints it", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--token", "--yes"], { TASKADE_TOKEN: TOKEN });
  assert.equal(r.code, 0, r.stderr);
  noTokenIn(r);
  assert.match(r.stdout, /tskdp_…/);
  assert.match(r.stdout, /Warning: .* will hold your token/);
  const data = JSON.parse(readFileSync(cursorFile(box), "utf8"));
  assert.deepEqual(data.mcpServers.taskade, { url: SERVER, headers: { Authorization: `Bearer ${TOKEN}` } });
  if (POSIX) assert.equal(statSync(cursorFile(box)).mode & 0o777, 0o600);
});

test("--token --print masks the token in the block", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--token", "--print", "--project"], { TASKADE_TOKEN: TOKEN });
  assert.equal(r.code, 0);
  noTokenIn(r);
  assert.match(r.stdout, /"Authorization": "Bearer tskdp_…"/);
  assert.match(r.stdout, /Do not commit/);
});

test("--token with no TASKADE_TOKEN exits 1", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--token", "--yes"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /TASKADE_TOKEN is not set/);
});

test("a token passed as an argument is refused and never echoed", async (t) => {
  const box = sandbox(t);
  for (const args of [
    ["plug", "cursor", `--token=${TOKEN}`],
    ["plug", "cursor", TOKEN],
    ["plug", "--token", TOKEN],
    ["plug", "--token", "abc123notaclient"],
    ["plug", "cursor", "--token", "abc123notaclient"],
    ["doctor", TOKEN],
  ]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, /Never pass a token on the command line/, args.join(" "));
    assert.ok(!r.stderr.includes(TOKEN) && !r.stderr.includes("abc123notaclient"), args.join(" "));
    assert.ok(!r.stdout.includes(TOKEN), args.join(" "));
  }
  assert.throws(() => statSync(cursorFile(box)));
});

test("claude-desktop refuses --token", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "claude-desktop", "--token"], { TASKADE_TOKEN: TOKEN });
  assert.equal(r.code, 1);
  noTokenIn(r);
});

// Command clients, with fake commands on a temporary PATH

test("claude-code --yes runs claude mcp add with user scope", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const r = await runCli(box, ["plug", "claude-code", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    calls(box, "claude").map((c) => c.args),
    [["mcp", "add", "--transport", "http", "--scope", "user", "taskade", SERVER]],
  );
  assert.match(r.stdout, /type \/mcp/);
});

test("claude-code --project uses the project scope", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const r = await runCli(box, ["plug", "claude-code", "--project", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(calls(box, "claude")[0].args.slice(4, 6), ["--scope", "project"]);
});

test("claude-code asks in a terminal, and a no runs nothing", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const r = await runInTerminal(box, ["plug", "claude-code"], { answer: false });
  assert.equal(r.code, 0);
  assert.deepEqual(r.questions, ["Run this command? [y/N] "]);
  assert.deepEqual(calls(box, "claude"), []);
});

test("claude-code with an equal entry in ~/.claude.json runs nothing", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: SERVER } } });
  const r = await runCli(box, ["plug", "claude-code", "--yes"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Already connected/);
  assert.deepEqual(calls(box, "claude"), []);
});

test("claude-code with a plugin for all projects says already connected and runs nothing", async (t) => {
  const box = sandbox(t);
  claudePlugin(box, { url: SERVER });
  const missing = await runCli(box, ["plug", "claude-code", "--yes"]);
  fakeCommand(box, "claude");
  const yes = await runCli(box, ["plug", "claude-code", "--yes"]);
  const print = await runCli(box, ["plug", "claude-code", "--print"]);
  const terminal = await runInTerminal(box, ["plug", "claude-code"], { answer: true });
  assert.deepEqual(terminal.questions, []);
  for (const r of [missing, yes, print, terminal]) {
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /through the plugin taskade@taskade-skills\.\nAlready connected\. Nothing changed\.\nTo sign in again: /);
    assert.doesNotMatch(r.stdout, /To apply it, run/);
    assert.doesNotMatch(r.stdout, /claude mcp add/, "a client that has the server gets no command");
  }
  assert.deepEqual(calls(box, "claude"), []);
});

test("claude-code adds an entry with --token, with --project, and when the plugin does not work in all projects", async (t) => {
  for (const [args, plugin] of [
    [["--token"], {}],
    [["--project"], {}],
    // On in this project only.
    [[], { installs: ["project"], on: { project: true } }],
    [[], { installs: ["user"], on: { user: false, project: true } }],
    // On in all projects except this one.
    [[], { installs: ["user"], on: { user: true, project: false } }],
  ]) {
    const box = sandbox(t);
    fakeCommand(box, "claude");
    claudePlugin(box, { url: SERVER, ...plugin });
    const r = await runCli(box, ["plug", "claude-code", "--yes", ...args], { TASKADE_TOKEN: TOKEN });
    assert.equal(r.code, 0, r.stderr);
    noTokenIn(r);
    assert.deepEqual(calls(box, "claude").map((c) => c.args.slice(0, 2)), [["mcp", "add"]], JSON.stringify([args, plugin]));
  }
});

test("claude-code adds an entry in a folder where the repository or the user turned the plugin off", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const { root, sub } = gitFolders(box);
  claudePlugin(box, { url: SERVER, on: { user: true, local: false } });
  const inSub = { ...box, cwd: sub };
  // On Windows, a subfolder does not use the local file of the repository.
  assert.equal((await plugJson(inSub, ["claude-code"])).action, POSIX ? "preview" : "already_connected", "the local file of the repository");
  claudePlugin(box, { url: SERVER });
  assert.equal((await plugJson(inSub, ["claude-code"])).action, "already_connected");
  writeJson(join(box.home, ".claude.json"), { projects: { [root.replaceAll("\\", "/")]: { disabledMcpServers: ["plugin:taskade:taskade"] } } });
  assert.equal((await plugJson(inSub, ["claude-code"])).action, "preview", "the server is off for the project");
});

test("claude-code and codex replace a different entry when a plugin gives the server too", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  fakeCommand(box, "codex");
  claudePlugin(box, { url: SERVER });
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: "https://old.example.com" } } });
  codexPlugin(box, { url: SERVER, config: '[mcp_servers.taskade]\nurl = "https://old.example.com"\n\n[plugins."taskade@taskade-skills"]\nenabled = true\n' });
  for (const [client, command, expected] of [
    ["claude-code", "claude", [["mcp", "remove"], ["mcp", "add"]]],
    ["codex", "codex", [["mcp", "add"], ["mcp", "login"]]],
  ]) {
    const result = await plugJson(box, [client, "--yes"]);
    assert.equal(result.action, "applied", client);
    assert.equal(result.replaces, true);
    assert.deepEqual(calls(box, command).map((c) => c.args.slice(0, 2)), expected);
  }
});

test("claude-code with a different entry removes it, then adds", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  writeJson(join(box.home, ".claude.json"), {
    mcpServers: { taskade: { type: "http", url: SERVER, headers: { Authorization: `Bearer ${TOKEN}` } } },
  });
  const r = await runCli(box, ["plug", "claude-code", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  noTokenIn(r);
  assert.match(r.stdout, /Current entry/);
  assert.deepEqual(
    calls(box, "claude").map((c) => c.args.slice(0, 2)),
    [
      ["mcp", "remove"],
      ["mcp", "add"],
    ],
  );
});

test("claude-code --token passes the header to claude and masks it on screen", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const r = await runCli(box, ["plug", "claude-code", "--token", "--yes"], { TASKADE_TOKEN: TOKEN });
  assert.equal(r.code, 0, r.stderr);
  noTokenIn(r);
  assert.deepEqual(calls(box, "claude")[0].args.slice(-2), ["--header", `Authorization: Bearer ${TOKEN}`]);
});

test("claude-code not on PATH prints the command and the install step, exit 0", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "claude-code", "--yes"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /not on your PATH/);
  assert.match(r.stdout, /code\.claude\.com\/docs\/en\/setup/);
});

test("a failed client command exits 1", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const r = await runCli(box, ["plug", "claude-code", "--yes"], { FAKE_CLAUDE_EXIT: "3" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /claude mcp add failed \(exit code 3\)/);
});

test("codex --yes runs mcp add, then mcp login", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const r = await runCli(box, ["plug", "codex", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(
    calls(box, "codex").map((c) => c.args),
    [
      ["mcp", "add", "taskade", "--url", SERVER],
      ["mcp", "login", "taskade"],
    ],
  );
});

test("codex: no second sign-in when mcp add already signed in", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const r = await runCli(box, ["plug", "codex", "--yes"], { FAKE_CODEX_STDOUT: "Successfully logged in." });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(calls(box, "codex").length, 1);
});

test("codex --token uses --bearer-token-env-var and no sign-in", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const r = await runCli(box, ["plug", "codex", "--token", "--yes"], { TASKADE_TOKEN: TOKEN });
  assert.equal(r.code, 0, r.stderr);
  noTokenIn(r);
  assert.deepEqual(
    calls(box, "codex").map((c) => c.args),
    [["mcp", "add", "taskade", "--url", SERVER, "--bearer-token-env-var", "TASKADE_TOKEN"]],
  );
});

test("codex with an equal entry in config.toml runs nothing", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  mkdirSync(join(box.home, ".codex"));
  writeFileSync(join(box.home, ".codex", "config.toml"), `model = "x"\n\n[mcp_servers.taskade]\nurl = "${SERVER}"\n`);
  const r = await runCli(box, ["plug", "codex", "--yes"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Already connected/);
  assert.deepEqual(calls(box, "codex"), []);
});

test("codex adds an entry when the plugin does not give the server, or only in this project", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const { root } = gitFolders(box);
  const table = '[plugins."taskade@taskade-skills"]\n';
  const trust = `\n[projects.'${root}']\ntrust_level = "trusted"\n`;
  mkdirSync(join(root, ".codex"));
  // The user file and the project file.
  for (const [config, project] of [
    [`${table}enabled = false\n`, ""],
    [`${table}\n[plugins."taskade@taskade-skills".mcp_servers.taskade]\nenabled = false\n`, ""],
    [`${table}\n[features]\nplugins = false\n`, ""],
    // Another plugin holds the server name, and its server is off.
    [`${table}\n[plugins."taskade@taskade"]\n\n[plugins."taskade@taskade".mcp_servers.taskade]\nenabled = false\n`, ""],
    [trust, table],
    // The same state, but this project turns the other plugin off, so the server works in this project only.
    [
      `${table}\n[plugins."taskade@taskade"]\n\n[plugins."taskade@taskade".mcp_servers.taskade]\nenabled = false\n${trust}`,
      '[plugins."taskade@taskade"]\nenabled = false\n',
    ],
    [`features = { plugins = false }\n${table}`, ""],
    [table + trust, '[mcp_servers.taskade]\nurl = "https://old.example.com/mcp"\n'],
  ]) {
    codexPlugin(box, { url: SERVER, id: "taskade@taskade", config });
    codexPlugin(box, { url: SERVER, config });
    writeFileSync(join(root, ".codex", "config.toml"), project);
    assert.equal((await plugJson(box, ["codex"])).action, "preview", JSON.stringify([config, project]));
  }
  assert.deepEqual(calls(box, "codex"), []);
});

test("codex with a plugin says already connected, and --token adds an entry", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  codexPlugin(box, { url: SERVER });
  const r = await runCli(box, ["plug", "codex", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^Codex has the taskade server through the plugin taskade@taskade-skills\.\nAlready connected\. Nothing changed\.\nIf Codex asks you to sign in, run: codex mcp login taskade\n$/);
  assert.deepEqual(calls(box, "codex"), []);
  const token = await runCli(box, ["plug", "codex", "--yes", "--token"], { TASKADE_TOKEN: TOKEN });
  assert.equal(token.code, 0, token.stderr);
  assert.deepEqual(calls(box, "codex").map((c) => c.args.slice(0, 2)), [["mcp", "add"]]);
});

test("codex --project exits 1", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "codex", "--project", "--yes"]);
  assert.equal(r.code, 1);
});

test("vscode --yes runs code --add-mcp with the JSON entry", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "code");
  const r = await runCli(box, ["plug", "vscode", "--yes"]);
  assert.equal(r.code, 0, r.stderr);
  const [call] = calls(box, "code");
  assert.equal(call.args[0], "--add-mcp");
  assert.deepEqual(JSON.parse(call.args[1]), { name: "taskade", type: "http", url: SERVER });
});

test("claude-desktop copies the link when a clipboard command exists, and opens no browser", async (t) => {
  const box = sandbox(t);
  for (const name of [CLIPBOARD, "open", "xdg-open"]) fakeCommand(box, name);
  const extraEnv = { [`FAKE_${CLIPBOARD.toUpperCase()}_STDIN`]: "1" };
  const terminal = await runInTerminal(box, ["plug", "claude-desktop"], { extraEnv });
  const yes = await runCli(box, ["plug", "claude-desktop", "--yes"], extraEnv);
  for (const r of [terminal, yes]) {
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes(`\nCopied the link to the clipboard (${CLIPBOARD}).\nFor the 3 steps, copy the URL from step 2.\n`), r.stdout);
  }
  assert.deepEqual(calls(box, CLIPBOARD).map((c) => c.input), [CLAUDE_LINK, CLAUDE_LINK]);
  for (const name of ["open", "xdg-open"]) assert.deepEqual(calls(box, name), []);
});

test("claude-desktop masks a secret of the server URL in the link too, and copies the full link", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, CLIPBOARD);
  for (const [prefix, secret] of [["", TOKEN], ["Bearer ", "private_secret"]]) {
    const url = `${SERVER}?key=${prefix}${secret}`;
    const env = { TASKADE_MCP_URL: url, [`FAKE_${CLIPBOARD.toUpperCase()}_STDIN`]: "1" };
    for (const args of [["--yes"], ["--yes", "--json"]]) {
      const r = await runCli(box, ["plug", "claude-desktop", ...args], env);
      assert.equal(r.code, 0, r.stderr);
      assert.ok(!r.stdout.includes(secret), r.stdout);
      assert.equal(new URL(calls(box, CLIPBOARD).at(-1).input).searchParams.get("connectorUrl"), url);
    }
  }
});

test("claude-desktop says so when no clipboard command exists", async (t) => {
  const box = sandbox(t);
  const r = await runInTerminal(box, ["plug", "claude-desktop"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /No clipboard command found\. Copy the link above\./);
});

// The first prompt

const PROMPT = "Show me what is in my Taskade workspace and what you can do for me.";
const SKILLS = "npx skills add taskade/skills";

test("README.md gives the same first prompt as the CLI", () => {
  // Git on Windows can give the file CRLF line endings.
  const lines = readFileSync(new URL("../README.md", import.meta.url), "utf8").split(/\r?\n/);
  assert.ok(lines.includes(PROMPT), "the block to paste");
  assert.ok(lines.includes(`  "firstPrompt": "${PROMPT}"`), "the example object");
});

test("an applied change ends with a first prompt and the skills line", async (t) => {
  for (const [client, command] of [["claude-code", "claude"], ["codex", "codex"], ["vscode", "code"], ["cursor", null]]) {
    const box = sandbox(t);
    if (command) fakeCommand(box, command);
    const r = await runCli(box, ["plug", client, "--yes"]);
    assert.equal(r.code, 0, r.stderr);
    const end = `Then try this prompt in your agent:\n  ${PROMPT}\nTo add the Taskade skills too, run: ${SKILLS}\n`;
    assert.ok(r.stdout.endsWith(end), client);
  }
});

test("claude-desktop gives the first prompt after the steps, and no skills line", async (t) => {
  const box = sandbox(t);
  const r = await runInTerminal(box, ["plug", "claude-desktop"]);
  assert.equal(r.code, 0);
  assert.ok(r.stdout.endsWith(`Then try this prompt in your agent:\n  ${PROMPT}\n`));
  assert.ok(!r.stdout.includes(SKILLS), "the skills command has no target for Claude Desktop");
});

test("print mode, an equal entry, a no, and a failure give no first prompt", async (t) => {
  const print = sandbox(t);
  for (const name of ["claude", "codex", "code"]) fakeCommand(print, name);
  const runs = [];
  for (const client of ["claude-code", "codex", "cursor", "vscode", "claude-desktop"]) {
    runs.push(await runCli(print, ["plug", client, "--print"]));
  }
  runs.push(await runInTerminal(print, ["plug", "cursor"], { answer: false }));
  runs.push(await runCli(print, ["plug", "claude-code", "--yes"], { FAKE_CLAUDE_EXIT: "3" }));

  const equal = sandbox(t);
  writeJson(cursorFile(equal), { mcpServers: { taskade: { url: SERVER } } });
  runs.push(await runCli(equal, ["plug", "cursor", "--yes"]));

  for (const r of runs) assert.ok(!r.stdout.includes(PROMPT) && !r.stdout.includes(SKILLS), r.stdout);
});

// --json

const ACTIONS = ["listed", "preview", "applied", "already_connected", "command_missing", "manual", "failed"];

/** Check the rules of every result, and return the object without `version`. `r` is the run of `plug ... --json`. */
function resultOf(r) {
  const object = JSON.parse(r.stdout);
  assert.equal(r.stdout, JSON.stringify(object, null, 2) + "\n", "stdout holds one object and nothing else");
  assert.deepEqual(Object.keys(object).slice(0, 5), ["ok", "client", "action", "changed", "version"]);
  const { version, ...result } = object;
  assert.equal(version, VERSION);
  assert.ok(ACTIONS.includes(result.action), result.action);
  assert.equal(result.ok, result.action !== "failed");
  assert.equal(r.code, result.ok ? 0 : 1);
  assert.equal(typeof result.error, result.ok ? "undefined" : "string");
  // Each failure has a reason of the public list, and a next step.
  assert.equal(REASONS.some((x) => x.reason === result.reason), !result.ok, result.reason);
  if (!result.ok) assert.equal(typeof result.next, "string", result.reason);
  noTokenIn(r);
  return result;
}

async function plugJson(box, args, extraEnv) {
  return resultOf(await runCli(box, ["plug", ...args, "--json"], extraEnv));
}

test("--json with no client: listed", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const result = await plugJson(box, []);
  assert.equal(result.action, "listed");
  assert.equal(result.client, null);
  assert.equal(result.changed, false);
  assert.deepEqual(
    result.clients.map((c) => [c.id, c.found]),
    [
      ["claude-code", true],
      ["claude-desktop", false],
      ["cursor", false],
      ["codex", false],
      ["vscode", false],
    ],
  );
});

test("--json with no --yes: preview, for each client", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex", "code"]) fakeCommand(box, name);
  const add = `claude mcp add --transport http --scope user taskade ${SERVER}`;
  const cases = [
    ["claude", { client: "claude-code", file: join(box.home, ".claude.json"), commands: [add] }],
    [
      "codex",
      {
        client: "codex",
        file: join(box.home, ".codex", "config.toml"),
        commands: [`codex mcp add taskade --url ${SERVER}`, "codex mcp login taskade"],
      },
    ],
    ["vscode", { client: "vscode", commands: [CODE_LINE] }],
    ["cursor", { client: "cursor", file: cursorFile(box), block: { mcpServers: { taskade: { url: SERVER } } } }],
  ];
  for (const [client, expected] of cases) {
    const apply = `npx -y @taskade/cli plug ${expected.client} --yes --json`;
    const want = { ok: true, action: "preview", changed: false, ...expected, apply };
    assert.deepEqual(await plugJson(box, [client]), want);
    assert.deepEqual(await plugJson(box, [client, "--print"]), want, "--print changes nothing in the result");
  }
  const project = await plugJson(box, ["vscode", "--project"]);
  // The current folder can be a symbolic link, so compare only the end of the path.
  assert.ok(isAbsolute(project.file) && project.file.endsWith(join("work", ".vscode", "mcp.json")), project.file);
  assert.deepEqual(project.block, { servers: { taskade: { type: "http", url: SERVER } } });
  assert.equal(project.apply, "npx -y @taskade/cli plug vscode --project --yes --json");
  for (const name of ["claude", "codex", "code"]) assert.deepEqual(calls(box, name), []);
  assert.throws(() => statSync(cursorFile(box)));
});

test("--json asks no question in a terminal", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  for (const client of ["claude-code", "cursor", "claude-desktop"]) {
    const r = await runInTerminal(box, ["plug", client, "--json"], { answer: true });
    assert.deepEqual(r.questions, []);
    assert.equal(r.stderr, "");
    assert.equal(resultOf(r).changed, false);
  }
  assert.deepEqual(calls(box, "claude"), []);
  assert.throws(() => statSync(cursorFile(box)));
});

test("--json --yes: applied, for each client", async (t) => {
  for (const [client, command, next] of [
    ["claude-code", "claude", "Start Claude Code, type /mcp, select taskade, and sign in."],
    ["codex", "codex", "Start Codex and type /mcp to see the taskade server."],
    ["vscode", "code", "In VS Code, run MCP: List Servers, start taskade, and sign in when VS Code asks."],
    ["cursor", null, "Open the settings of Grok Build (formerly Cursor), then MCP. Find taskade and sign in when the editor asks."],
  ]) {
    const box = sandbox(t);
    if (command) fakeCommand(box, command);
    const result = await plugJson(box, [client, "--yes"]);
    assert.equal(result.action, "applied", client);
    assert.equal(result.changed, true);
    assert.equal(result.next, next);
    assert.equal(result.firstPrompt, PROMPT);
    assert.equal(result.backup, undefined, "a new file has no backup");
    if (command) assert.ok(calls(box, command).length > 0);
    else assert.deepEqual(JSON.parse(readFileSync(result.file, "utf8")), result.block);
  }
});

test("--json --yes: file and backup are absolute paths, and replaces tells that an entry goes", async (t) => {
  const box = sandbox(t);
  const old = JSON.stringify({ mcpServers: { taskade: { url: "https://old.example.com/mcp" } } });
  writeJson(cursorFile(box), null, old);
  // The object has no copy of the current entry, because an entry can hold a secret.
  assert.deepEqual(await plugJson(box, ["cursor"]), {
    ok: true,
    client: "cursor",
    action: "preview",
    changed: false,
    file: cursorFile(box),
    block: { mcpServers: { taskade: { url: SERVER } } },
    replaces: true,
    apply: "npx -y @taskade/cli plug cursor --yes --json",
  });
  assert.equal(readFileSync(cursorFile(box), "utf8"), old);
  const result = await plugJson(box, ["cursor", "--yes"]);
  assert.equal(result.replaces, true);
  assert.equal(result.file, cursorFile(box));
  assert.equal(readFileSync(result.backup, "utf8"), old);
  assert.equal((await plugJson(box, ["cursor", "--yes"])).action, "already_connected");
});

test("--json with a different entry of a client command: replaces is true, and commands holds each command", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex"]) fakeCommand(box, name);
  const old = "https://old.example.com/mcp";
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: old } } });
  writeJson(join(box.home, ".codex", "config.toml"), null, `[mcp_servers.taskade]\nurl = "${old}"\n`);
  const claude = await plugJson(box, ["claude-code"]);
  assert.equal(claude.replaces, true);
  assert.deepEqual(claude.commands, [
    "claude mcp remove --scope user taskade",
    `claude mcp add --transport http --scope user taskade ${SERVER}`,
  ]);
  const codex = await plugJson(box, ["codex"]);
  assert.equal(codex.replaces, true);
  assert.deepEqual(codex.commands, [`codex mcp add taskade --url ${SERVER}`, "codex mcp login taskade"]);
});

test("--json with an equal entry: already_connected, with the sign-in step", async (t) => {
  const box = sandbox(t);
  writeJson(cursorFile(box), { mcpServers: { taskade: { url: SERVER } } });
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: SERVER } } });
  writeJson(join(box.home, ".codex", "config.toml"), null, `[mcp_servers.taskade]\nurl = "${SERVER}"\n`);
  for (const [client, next] of [
    ["claude-code", /^To sign in again: start Claude Code/],
    ["codex", /codex mcp login taskade$/],
    ["cursor", /^To sign in again: open the settings of Grok Build \(formerly Cursor\), then MCP\. Find taskade and sign in when the editor asks\.$/],
  ]) {
    const result = await plugJson(box, [client, "--yes"]);
    assert.equal(result.action, "already_connected", client);
    assert.equal(result.changed, false);
    assert.match(result.next, next);
    assert.equal(result.commands, undefined);
    assert.equal(result.firstPrompt, undefined);
  }
  assert.deepEqual(backups(cursorFile(box)), []);
});

test("--json with a plugin that gives the server: already_connected, with the id of the plugin and no file", async (t) => {
  const box = sandbox(t);
  claudePlugin(box, { url: SERVER });
  codexPlugin(box, { url: SERVER, id: "taskade@taskade" });
  for (const [client, plugin, next] of [
    ["claude-code", "taskade@taskade-skills", "To sign in again: start Claude Code, type /mcp, select taskade, and sign in."],
    ["codex", "taskade@taskade", "If Codex asks you to sign in, run: codex mcp login taskade"],
  ]) {
    const result = await plugJson(box, [client, "--yes"]);
    assert.deepEqual(result, { ok: true, client, action: "already_connected", changed: false, plugin, next });
  }
});

test("--json with no client command on PATH: command_missing, exit 0", async (t) => {
  const box = sandbox(t);
  for (const [client, next] of [
    ["claude-code", /code\.claude\.com\/docs\/en\/setup/],
    ["codex", /npm install -g @openai\/codex/],
    ["vscode", /command-line\), or add --project/],
  ]) {
    const result = await plugJson(box, [client, "--yes"]);
    assert.equal(result.action, "command_missing", client);
    assert.equal(result.changed, false);
    assert.match(result.next, next);
    assert.ok(result.commands.length > 0);
    assert.equal(result.apply, `npx -y @taskade/cli plug ${client} --yes --json`);
  }
});

test("--json claude-desktop: manual, with the link and the steps", async (t) => {
  const box = sandbox(t);
  const result = await plugJson(box, ["claude-desktop"]);
  assert.equal(result.action, "manual");
  assert.equal(result.changed, false);
  assert.equal(result.link, CLAUDE_LINK);
  assert.equal(result.steps.length, 3);
  assert.equal(
    result.steps[1],
    `Click "+ Add", then "Add custom connector". Type Taskade as the name and paste ${SERVER} as the URL. ` +
      'Keep the default sign-in settings and click "Continue" until you can click "Add".',
  );
  assert.equal(result.firstPrompt, PROMPT);
  assert.equal(result.copied, undefined, "with no --yes, the clipboard does not change");
  assert.equal((await plugJson(box, ["claude-desktop", "--yes"])).copied, false, "no clipboard command");

  fakeCommand(box, CLIPBOARD);
  const copied = await plugJson(box, ["claude-desktop", "--yes"], { [`FAKE_${CLIPBOARD.toUpperCase()}_STDIN`]: "1" });
  assert.equal(copied.copied, true);
  assert.equal(copied.changed, false);
  assert.equal(calls(box, CLIPBOARD)[0].input, CLAUDE_LINK);
});

test("--json: failed, with the text of stderr and no output on stderr", async (t) => {
  const box = sandbox(t);
  writeJson(cursorFile(box), null, "{ // a comment\n}");
  for (const [args, error, client] of [
    [["notepad"], /^Unknown client: notepad\nKnown clients: claude-code/, null],
    [["codex", "--project"], /^Codex has no --project option/, "codex"],
    [["claude-desktop", "--project"], /no project file/, "claude-desktop"],
    [["cursor", "--token"], /TASKADE_TOKEN is not set/, "cursor"],
  ]) {
    const r = await runCli(box, ["plug", ...args, "--json"]);
    const result = resultOf(r);
    assert.match(result.error, error);
    assert.equal(result.client, client);
    assert.equal(result.changed, false);
    assert.equal(r.stderr, "");
    const text = await runCli(box, ["plug", ...args]);
    assert.equal(text.stderr, result.error + "\n");
  }
  const invalid = await plugJson(box, ["cursor", "--yes"]);
  assert.match(invalid.error, /not valid JSON .*\. Nothing changed\.$/);
  assert.deepEqual(invalid.block, { mcpServers: { taskade: { url: SERVER } } });
  assert.match(invalid.next, /by hand/);
  const url = await plugJson(box, ["cursor"], { TASKADE_MCP_URL: "http://example.com/mcp" });
  assert.match(url.error, /must use https/);
});

test("--json: the output of a client command goes to stderr", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex", "code"]) fakeCommand(box, name);
  for (const [client, name] of [["claude-code", "CLAUDE"], ["codex", "CODEX"], ["vscode", "CODE"]]) {
    const r = await runCli(box, ["plug", client, "--yes", "--json"], { [`FAKE_${name}_STDOUT`]: `line of ${name}` });
    assert.equal(resultOf(r).action, "applied");
    assert.match(r.stderr, new RegExp(`^line of ${name}\\r?\\n`), "the user can still read it");
  }
});

test("a failed add after a removed entry says so, and changed is true", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: "https://old.example.com" } } });
  const env = { FAKE_CLAUDE_EXIT: "3", FAKE_CLAUDE_EXIT_ON: "mcp add" };
  const text = await runCli(box, ["plug", "claude-code", "--yes"], env);
  assert.equal(text.code, 1);
  assert.match(text.stderr, /claude mcp add failed \(exit code 3\)\. The old taskade entry is already removed\./);
  // The terminal gets the next step too. The entry is gone, so the user needs the command that adds it.
  assert.ok(text.stderr.endsWith("\nTo add the new entry, run: npx @taskade/cli plug claude-code --yes\n"), text.stderr);
  const result = await plugJson(box, ["claude-code", "--yes"], env);
  assert.equal(result.action, "failed");
  assert.equal(result.changed, true);
  assert.equal(result.next, "To add the new entry, run: npx -y @taskade/cli plug claude-code --yes --json");

  const first = await plugJson(box, ["claude-code", "--yes"], { FAKE_CLAUDE_EXIT: "3" });
  assert.match(first.error, /claude mcp remove failed/);
  assert.equal(first.changed, false, "nothing changed when the first command fails");
});

test("changed is true when a client command changes its config and then fails", async (t) => {
  const box = sandbox(t);
  const claude = join(box.home, ".claude.json");
  const codex = join(box.home, ".codex", "config.toml");
  for (const name of ["claude", "codex"]) fakeCommand(box, name);
  writeJson(codex, null, "");
  const entry = JSON.stringify({ mcpServers: { taskade: { type: "http", url: SERVER } } });
  const old = JSON.stringify({ mcpServers: { taskade: { type: "http", url: "https://old.example.com" } } });
  const table = `[mcp_servers.taskade]\nurl = "${SERVER}"\nbearer_token_env_var = "TASKADE_TOKEN"\n`;
  const cases = [
    ["claude-code", null, { FAKE_CLAUDE_WRITE: claude, FAKE_CLAUDE_TEXT: entry, FAKE_CLAUDE_EXIT: "3" }, /^claude mcp add failed/],
    ["claude-code", old, { FAKE_CLAUDE_WRITE: claude, FAKE_CLAUDE_TEXT: "{}", FAKE_CLAUDE_EXIT: "3" }, /^claude mcp remove failed/],
    ["codex", null, { FAKE_CODEX_WRITE: codex, FAKE_CODEX_TEXT: table, FAKE_CODEX_EXIT: "3" }, /^codex mcp add failed/],
  ];
  for (const [client, before, env, error] of cases) {
    writeJson(claude, null, before ?? "{}");
    const result = await plugJson(box, [client, "--token", "--yes"], { TASKADE_TOKEN: TOKEN, ...env });
    assert.match(result.error, error);
    assert.equal(result.changed, true, result.error);
  }
});

test("codex: a failed sign-in keeps the added server, and changed is true", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  const file = join(box.home, ".codex", "config.toml");
  mkdirSync(join(box.home, ".codex"));
  const added = { FAKE_CODEX_WRITE: file, FAKE_CODEX_TEXT: `[mcp_servers.taskade]\nurl = "${SERVER}"\n`, FAKE_CODEX_EXIT: "1" };
  // An old Codex: `mcp add` succeeds and `mcp login` fails. A new one signs in inside `mcp add`, after it writes the config.
  // In the last run, `mcp add` succeeds and the CLI cannot find the entry. Exit code 0 is enough.
  const login = { FAKE_CODEX_EXIT: "1", FAKE_CODEX_EXIT_ON: "mcp login" };
  for (const env of [{ ...added, ...login }, added, login]) {
    writeFileSync(file, "");
    const result = await plugJson(box, ["codex", "--yes"], env);
    assert.equal(result.action, "failed");
    assert.equal(result.changed, true);
    assert.match(result.error, /The sign-in did not finish\. The server is added\./);
    assert.equal(result.next, "To sign in, run: codex mcp login taskade");
  }
  writeFileSync(file, "");
  const nothing = await plugJson(box, ["codex", "--yes"], { FAKE_CODEX_EXIT: "1" });
  assert.match(nothing.error, /codex mcp add failed \(exit code 1\)/);
  assert.equal(nothing.changed, false, "the config has no entry");
});

test("--json: an unexpected error gives an object too", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "code");
  // Node.js refuses a zero byte in the arguments and in the environment of a command, so the spawn throws.
  const extraEnv = { TASKADE_MCP_URL: "https://example.com/\0" };
  const result = resultOf(await runInTerminal(box, ["plug", "vscode", "--yes", "--json"], { extraEnv }));
  assert.equal(result.reason, "unexpected");
  assert.equal(result.changed, false);
});

// No full token in the output

test("--json --token: each string shows only the start of the token", async (t) => {
  for (const [client, command] of [["claude-code", "claude"], ["codex", "codex"], ["vscode", "code"], ["cursor", null]]) {
    const box = sandbox(t);
    if (command) fakeCommand(box, command);
    for (const args of [[client, "--token"], [client, "--token", "--yes"]]) {
      const result = await plugJson(box, args, { TASKADE_TOKEN: TOKEN });
      assert.equal(result.action, args.includes("--yes") ? "applied" : "preview");
      if (client === "codex") {
        assert.equal(result.warning, undefined, "the config of Codex holds only the variable name");
        if (args.includes("--yes")) assert.match(result.next, /^Set TASKADE_TOKEN in the environment where Codex runs\./);
      } else {
        assert.ok(JSON.stringify(result).includes("Bearer tskdp_…"), client);
        assert.match(result.warning, /will hold your token/);
      }
    }
  }
});

/** The same sandbox with its home and its current folder inside a folder named `name`. */
function insideFolder(box, name) {
  const inner = { ...box, home: join(box.root, name, "home"), cwd: join(box.root, name, "work") };
  for (const dir of [inner.home, inner.cwd]) mkdirSync(dir, { recursive: true });
  return { ...inner, env: { ...box.env, HOME: inner.home, USERPROFILE: inner.home } };
}

test("--json: a folder such as tskdp_demo stays in file and in backup, and apply works", async (t) => {
  const box = insideFolder(sandbox(t), "tskdp_demo");
  fakeCommand(box, "claude");
  fakeCommand(box, "codex");
  writeJson(cursorFile(box), { mcpServers: {} });
  assert.equal((await plugJson(box, ["claude-code"])).file, join(box.home, ".claude.json"));
  assert.equal((await plugJson(box, ["codex"])).file, join(box.home, ".codex", "config.toml"));
  const preview = await plugJson(box, ["cursor"]);
  assert.equal(preview.file, cursorFile(box));
  const applied = await plugJson(box, preview.apply.split(" ").slice(4, -1));
  assert.equal(applied.file, cursorFile(box));
  assert.deepEqual(JSON.parse(readFileSync(applied.file, "utf8")), applied.block);
  assert.equal(readFileSync(applied.backup, "utf8"), JSON.stringify({ mcpServers: {} }, null, 2) + "\n");
  for (const client of ["cursor", "vscode"]) {
    const { file, block } = await plugJson(box, [client, "--project", "--yes"]);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), block, "the path of the project file is correct too");
  }
});

test("--json: no key shows a complete token, wherever it comes from", async (t) => {
  // Letters and digits only, as in a real token.
  const token = "tskdp_FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE12";
  const url = `https://example.com/mcp?token=${token}`;
  const entry = { command: "npx", env: { TASKADE_API_KEY: token }, headers: { Authorization: `Bearer ${token}` } };
  const cases = [
    ["in the path of the home folder", token, {}, { mcpServers: {} }],
    ["in an old entry", "a", {}, { mcpServers: { taskade: entry } }],
    ["in the server URL", "a", { TASKADE_MCP_URL: url }, { mcpServers: {} }],
    ["in a server URL that is wrong", "a", { TASKADE_MCP_URL: url.replace("https", "http") }, { mcpServers: {} }],
    ["in TASKADE_TOKEN", "a", { TASKADE_TOKEN: token }, { mcpServers: {} }],
    ["near the error in a broken file", "a", {}, `{"mcpServers": ${token} }`],
  ];
  for (const [label, folder, env, content] of cases) {
    const box = insideFolder(sandbox(t), folder);
    for (const name of ["claude", "codex", "code"]) fakeCommand(box, name);
    const text = typeof content === "string" ? content : JSON.stringify(content);
    const files = [cursorFile(box), join(box.home, ".claude.json"), join(box.cwd, ".vscode", "mcp.json"), join(box.cwd, ".cursor", "mcp.json")];
    for (const client of ["claude-code", "codex", "cursor", "vscode", "claude-desktop"]) {
      for (const options of [[], ["--yes"], ["--project", "--yes"], ["--token", "--yes"]]) {
        for (const file of files) writeJson(file, null, text);
        const r = await runInTerminal(box, ["plug", client, ...options, "--json"], { extraEnv: env });
        resultOf(r);
        assert.ok(!(r.stdout + r.stderr).includes(token), `${label}: ${client} ${options.join(" ")}\n${r.stdout}`);
      }
    }
  }
});

test("a client command that prints the token shows only its start, on stdout and on stderr", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const env = {
    TASKADE_TOKEN: TOKEN,
    FAKE_CLAUDE_STDOUT: `Headers: {"Authorization": "Bearer ${TOKEN}"}`,
    FAKE_CLAUDE_STDERR: `debug: ${TOKEN}`,
  };
  const text = await runCli(box, ["plug", "claude-code", "--token", "--yes"], env);
  assert.equal(text.code, 0, text.stderr);
  noTokenIn(text);
  assert.ok(text.stdout.includes('\nHeaders: {"Authorization": "Bearer tskdp_…"}\n'));
  assert.equal(text.stderr, "debug: tskdp_…\n");

  const json = await runCli(box, ["plug", "claude-code", "--token", "--yes", "--json"], env);
  assert.equal(resultOf(json).action, "applied");
  assert.deepEqual(json.stderr.trim().split("\n").sort(), ['Headers: {"Authorization": "Bearer tskdp_…"}', "debug: tskdp_…"]);
});

// The config folder of Claude Code and of Codex

test("CLAUDE_CONFIG_DIR moves the user file of Claude Code, for plug and for doctor", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  const dir = join(box.root, "claude-config");
  const before = await runCli(box, ["plug", "claude-code"], { CLAUDE_CONFIG_DIR: dir });
  assert.ok(before.stdout.includes(`Claude Code keeps the server in ${join(dir, ".claude.json")}, for all of your projects.`));
  writeJson(join(dir, ".claude.json"), { mcpServers: { taskade: { type: "http", url: SERVER } } });
  const env = { CLAUDE_CONFIG_DIR: dir, TASKADE_MCP_URL: await downUrl() };
  const text = await runCli(box, ["plug", "claude-code"], { CLAUDE_CONFIG_DIR: dir });
  assert.ok(text.stdout.startsWith(`Claude Code already has this taskade server in ${join(dir, ".claude.json")}.\nAlready connected. Nothing changed.\n`));
  const doctor = await runCli(box, ["doctor", "--json"], env);
  const claude = JSON.parse(doctor.stdout).checks.filter((c) => c.message.startsWith("Claude Code: "));
  assert.deepEqual(claude.map((c) => c.status), ["ok"]);
});

test("a relative config folder starts at the current folder, and file is the absolute path", async (t) => {
  const box = sandbox(t);
  const claude = join(box.cwd, "claude-config", ".claude.json");
  const codex = join(box.cwd, "codex-home", "config.toml");
  writeJson(claude, { mcpServers: { taskade: { type: "http", url: SERVER } } });
  writeJson(codex, null, `[mcp_servers.taskade]\nurl = "${SERVER}"\n`);
  const extraEnv = { CLAUDE_CONFIG_DIR: "claude-config", CODEX_HOME: "codex-home" };
  // The process of the tests runs in another folder, so a read from there finds no entry.
  for (const [client, file] of [["claude-code", claude], ["codex", codex]]) {
    const result = resultOf(await runInTerminal(box, ["plug", client, "--json"], { extraEnv }));
    assert.equal(result.action, "already_connected", client);
    assert.equal(result.file, file);
  }
});

// The next step in the text output

test("a client command that is not on PATH: nothing changed, the step to get it, then the command to run", async (t) => {
  const box = sandbox(t);
  for (const [client, command, step, flags] of [
    ["claude-code", "claude", "Install Claude Code: https://code.claude.com/docs/en/setup", []],
    ["claude-code", "claude", "Install Claude Code: https://code.claude.com/docs/en/setup", ["--project"]],
    ["codex", "codex", "Install Codex: npm install -g @openai/codex (see https://github.com/openai/codex)", []],
    ["vscode", "code", "Add the code command to your PATH: https://code.visualstudio.com/docs/configure/command-line", []],
  ]) {
    const apply = ["npx @taskade/cli plug", client, ...flags, "--yes"].join(" ");
    for (const args of [[], ["--yes"]]) {
      const r = await runCli(box, ["plug", client, ...flags, ...args]);
      assert.equal(r.code, 0, r.stderr);
      assert.ok(r.stdout.includes(`\nThe ${command} command is not on your PATH. Nothing changed.\n${step}\nThen run: ${apply}\n`), r.stdout);
    }
  }
  const vscode = await runCli(box, ["plug", "vscode"]);
  assert.ok(vscode.stdout.endsWith("\nOr write .vscode/mcp.json in this folder: npx @taskade/cli plug vscode --project\n"));
});

test("an equal entry gives the place of the entry and the step to sign in again, and shows no command", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex"]) fakeCommand(box, name);
  writeJson(cursorFile(box), { mcpServers: { taskade: { url: SERVER } } });
  writeJson(join(box.cwd, ".vscode", "mcp.json"), { servers: { taskade: { type: "http", url: SERVER } } });
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: SERVER } } });
  writeJson(join(box.home, ".codex", "config.toml"), null, `[mcp_servers.taskade]\nurl = "${SERVER}"\n`);
  const same = "Already connected. Nothing changed.";
  for (const [args, lines] of [
    [
      ["cursor"],
      [
        `Grok Build (formerly Cursor) reads ${join("~", ".cursor", "mcp.json")}.`,
        `The file already has this taskade entry. ${same}`,
        "To sign in again: open the settings of Grok Build (formerly Cursor), then MCP.",
        "Find taskade and sign in when the editor asks.",
      ],
    ],
    [
      ["vscode", "--project"],
      [
        `VS Code reads ${join(realpathSync(box.cwd), ".vscode", "mcp.json")}.`,
        `The file already has this taskade entry. ${same}`,
        "To sign in again: open .vscode/mcp.json in VS Code.",
        "Click Start above taskade, and sign in when VS Code asks.",
      ],
    ],
    [
      ["claude-code"],
      [
        `Claude Code already has this taskade server in ${join("~", ".claude.json")}.`,
        same,
        "To sign in again: start Claude Code, type /mcp, select taskade, and sign in.",
      ],
    ],
    [
      ["codex"],
      [`Codex already has this taskade server in ${join("~", ".codex", "config.toml")}.`, same, "If Codex asks you to sign in, run: codex mcp login taskade"],
    ],
  ]) {
    for (const mode of [[], ["--yes"], ["--print"]]) {
      const r = await runCli(box, ["plug", ...args, ...mode]);
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.stdout, lines.join("\n") + "\n", args.join(" "));
    }
  }
  assert.deepEqual([...calls(box, "claude"), ...calls(box, "codex")], []);
});

test("an equal entry with a token gives no sign-in step, and Codex still names the variable to set", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  writeJson(cursorFile(box), { mcpServers: { taskade: { url: SERVER, headers: { Authorization: `Bearer ${TOKEN}` } } } });
  writeJson(join(box.home, ".codex", "config.toml"), null, `[mcp_servers.taskade]\nurl = "${SERVER}"\nbearer_token_env_var = "TASKADE_TOKEN"\n`);
  const cursor = await runCli(box, ["plug", "cursor", "--token"], { TASKADE_TOKEN: TOKEN });
  assert.ok(cursor.stdout.endsWith("\nThe file already has this taskade entry. Already connected. Nothing changed.\n"), cursor.stdout);
  const codex = await runCli(box, ["plug", "codex", "--token"], { TASKADE_TOKEN: TOKEN });
  assert.ok(codex.stdout.endsWith("\nAlready connected. Nothing changed.\nSet TASKADE_TOKEN in the environment where Codex runs.\n"), codex.stdout);
  for (const r of [cursor, codex]) {
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /sign in/);
    noTokenIn(r);
  }
});

test("print mode names the step after the change, and its last line gives the command that applies it", async (t) => {
  const box = sandbox(t);
  const step = "open the settings of Grok Build (formerly Cursor), then MCP.\nFind taskade and sign in when the editor asks.\n";
  const print = await runCli(box, ["plug", "cursor"]);
  assert.ok(print.stdout.endsWith(`}\nAfter the change: ${step}Nothing changed. To apply it, run: npx @taskade/cli plug cursor --yes\n`), print.stdout);
  assert.doesNotMatch(print.stdout, /Next: /);
  const yes = await runCli(box, ["plug", "cursor", "--yes"]);
  assert.ok(yes.stdout.includes(`\nWrote ${join("~", ".cursor", "mcp.json")}.\nNext: ${step}Then try this prompt`), yes.stdout);
});

test("a different entry: the two lines about the diff come before it", async (t) => {
  const box = sandbox(t);
  writeJson(cursorFile(box), { mcpServers: { taskade: { url: "https://example.com/mcp" } } });
  const r = await runInTerminal(box, ["plug", "cursor"], { answer: false });
  assert.ok(r.stdout.includes("\nThe file has a different taskade entry.\nThe - lines show it and the + lines show the new entry.\nThe change:\n"), r.stdout);
});

test("a file that JSON.parse refuses: the CLI names the JSON that it reads", async (t) => {
  const box = sandbox(t);
  const rule = "The CLI reads only JSON with no comment and no trailing comma.";
  writeJson(join(box.cwd, ".vscode", "mcp.json"), null, '{\n  // my servers\n  "servers": {}\n}\n');
  const comment = await runCli(box, ["plug", "vscode", "--project"]);
  assert.equal(comment.code, 1);
  assert.ok(comment.stderr.includes(`. Nothing changed.\n${rule}\nFix the file, or add this entry by hand:\n{\n`), comment.stderr);
  // The result object keeps its text, and the rule stays out of it.
  const result = await plugJson(box, ["vscode", "--project"]);
  assert.match(result.error, /not valid JSON .*\. Nothing changed\.$/);
  assert.ok(!JSON.stringify(result).includes("trailing comma"));
  // A file that is JSON, but not the JSON of a config, gets no rule about comments.
  writeJson(cursorFile(box), { mcpServers: [] });
  const shape = await runCli(box, ["plug", "cursor"]);
  assert.equal(shape.code, 1);
  assert.ok(shape.stderr.includes(". Nothing changed.\nFix the file, or add this entry by hand:\n"), shape.stderr);
});

test("the token warning has one sentence on each line, and names the profile of VS Code", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "code");
  const env = { TASKADE_TOKEN: TOKEN };
  const file = join("~", ".cursor", "mcp.json");
  const cursor = await runCli(box, ["plug", "cursor", "--token"], env);
  assert.ok(cursor.stdout.includes(`\nWarning: ${file} will hold your token.\nAnyone who can read the file can use your Taskade account.\n`), cursor.stdout);
  assert.ok(cursor.stdout.includes("\nThe block shows only the start of your token.\nWrite the file with --yes to put the full token in it.\n"));
  const vscode = await runCli(box, ["plug", "vscode", "--token"], env);
  assert.ok(
    vscode.stdout.includes("\nWarning: your VS Code user profile will hold your token.\nAnyone who can read the profile can use your Taskade account.\n"),
    vscode.stdout,
  );
  // The result object holds the same sentences as one text.
  assert.equal((await plugJson(box, ["cursor", "--token"], env)).warning, `${file} will hold your token. Anyone who can read the file can use your Taskade account.`);
  assert.equal(
    (await plugJson(box, ["vscode", "--token"], env)).warning,
    "Your VS Code user profile will hold your token. Anyone who can read the profile can use your Taskade account.",
  );
  for (const r of [cursor, vscode]) noTokenIn(r);
});

test("--token with no TASKADE_TOKEN gives the three steps", async (t) => {
  const box = sandbox(t);
  const r = await runCli(box, ["plug", "cursor", "--token"]);
  assert.equal(r.code, 1);
  assert.equal(
    r.stderr,
    "--token reads the token from TASKADE_TOKEN, and TASKADE_TOKEN is not set.\n" +
      "Create a token at https://www.taskade.com/settings/api\n" +
      "Then set TASKADE_TOKEN to it, and run the command again.\n",
  );
});

// --json: the keys for an agent that works alone

test("--json --yes: remove tells how to remove the server from the scope of the change", async (t) => {
  for (const [args, command, remove] of [
    [["claude-code"], "claude", "Run: claude mcp remove --scope user taskade"],
    [["claude-code", "--project"], "claude", "Run: claude mcp remove --scope project taskade"],
    [["codex"], "codex", "Run: codex mcp remove taskade"],
    [["cursor"], null, "Delete the taskade entry from ~/.cursor/mcp.json."],
    [["cursor", "--project"], null, "Delete the taskade entry from .cursor/mcp.json in the project folder."],
    [["vscode"], "code", "Run MCP: Open User Configuration, then delete the taskade entry."],
    [["vscode", "--project"], "code", "Delete the taskade entry from .vscode/mcp.json in the project folder."],
  ]) {
    const box = sandbox(t);
    if (command) fakeCommand(box, command);
    const preview = await plugJson(box, args);
    assert.equal(preview.action, "preview");
    assert.equal(preview.remove, undefined, "a preview added nothing, so it has nothing to remove");
    const result = await plugJson(box, [...args, "--yes"]);
    assert.equal(result.action, "applied", args.join(" "));
    assert.equal(result.remove, remove);
    // The CLI only tells the step. It runs no removal.
    if (command) assert.ok(!calls(box, command).some((call) => call.args.includes("remove")), args.join(" "));
  }
});

test("--json: only applied has remove", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "codex");
  writeJson(cursorFile(box), { mcpServers: { taskade: { url: SERVER } } });
  for (const [args, action, env] of [
    [[], "listed"],
    [["cursor"], "already_connected"],
    [["claude-code"], "command_missing"],
    [["claude-desktop", "--yes"], "manual"],
    [["codex", "--yes"], "failed", { FAKE_CODEX_EXIT: "1" }],
  ]) {
    const result = await plugJson(box, args, env);
    assert.equal(result.action, action);
    assert.equal(result.remove, undefined, action);
  }
});

test("--json: already_connected has a next step with --token too", async (t) => {
  const box = sandbox(t);
  fakeCommand(box, "claude");
  fakeCommand(box, "codex");
  fakeCommand(box, "code");
  const headers = { Authorization: `Bearer ${TOKEN}` };
  writeJson(join(box.home, ".claude.json"), { mcpServers: { taskade: { type: "http", url: SERVER, headers } } });
  writeJson(cursorFile(box), { mcpServers: { taskade: { url: SERVER, headers } } });
  writeJson(join(box.cwd, ".vscode", "mcp.json"), { servers: { taskade: { type: "http", url: SERVER, headers } } });
  writeJson(join(box.home, ".codex", "config.toml"), null, `[mcp_servers.taskade]\nurl = "${SERVER}"\nbearer_token_env_var = "TASKADE_TOKEN"\n`);
  for (const [args, next] of [
    [["claude-code"], "Claude Code sends your token, so no sign-in is needed."],
    [["codex"], "Set TASKADE_TOKEN in the environment where Codex runs."],
    [["cursor"], "Open the settings of Grok Build (formerly Cursor), then MCP. The editor sends your token, so no sign-in is needed."],
    [["vscode", "--project"], "Open .vscode/mcp.json in VS Code. Click Start above taskade. VS Code sends your token."],
  ]) {
    for (const yes of [[], ["--yes"]]) {
      const result = await plugJson(box, [...args, "--token", ...yes], { TASKADE_TOKEN: TOKEN });
      assert.equal(result.action, "already_connected", args.join(" "));
      assert.equal(result.changed, false);
      assert.equal(result.next, next);
    }
    // The text output of this state did not change: it has no line about a next step.
    const text = await runCli(box, ["plug", ...args, "--token"], { TASKADE_TOKEN: TOKEN });
    assert.ok(text.stdout.trimEnd().endsWith("Already connected. Nothing changed.") || args[0] === "codex", text.stdout);
  }
  for (const name of ["claude", "codex", "code"]) assert.deepEqual(calls(box, name), []);
});

test("--json: each cause of a failure gives its reason, and the text output does not change", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex", "code"]) fakeCommand(box, name);
  const reason = async (args, env = {}) => {
    const r = await runCli(box, ["plug", ...args, "--json"], env);
    const result = resultOf(r);
    // The terminal shows `error`. The new next steps are only in the object.
    const text = await runCli(box, ["plug", ...args], env);
    // A failed write names a temp file, and its name differs in each run.
    const stable = (value) => value.replace(/\.tmp-[\d-]+/g, ".tmp");
    assert.ok(stable(text.stderr).includes(stable(result.error)), text.stderr);
    assert.doesNotMatch(text.stdout + text.stderr, /Run the command without|run the same command again|Ask the user/);
    return result.reason;
  };
  assert.equal(await reason(["cursor", "--force"]), "usage");
  assert.equal(await reason(["cursor", `--token=${TOKEN}`]), "token_in_command");
  assert.equal(await reason(["notepad"]), "unknown_client");
  for (const args of [["codex", "--project"], ["claude-desktop", "--project"], ["claude-desktop", "--token"]]) assert.equal(await reason(args), "not_supported");
  assert.equal(await reason(["cursor"], { TASKADE_MCP_URL: "http://example.com/mcp" }), "server_url");
  assert.equal(await reason(["cursor", "--token"]), "token_unusable");
  assert.equal(await reason(["cursor", "--token"], { TASKADE_TOKEN: "tskdp_one two" }), "token_unusable");
  assert.equal(await reason(["claude-code", "--yes"], { FAKE_CLAUDE_EXIT: "1" }), "client_command_failed");
  assert.equal(await reason(["codex", "--yes"], { FAKE_CODEX_EXIT: "1", FAKE_CODEX_EXIT_ON: "add" }), "client_command_failed");
  assert.equal(await reason(["vscode", "--yes"], { FAKE_CODE_EXIT: "1" }), "client_command_failed");
  assert.equal(await reason(["codex", "--yes"], { FAKE_CODEX_EXIT: "1", FAKE_CODEX_EXIT_ON: "login" }), "sign_in_failed");
  if (POSIX) {
    // The CLI cannot write into a folder that is read-only.
    mkdirSync(join(box.home, ".cursor"));
    chmodSync(join(box.home, ".cursor"), 0o555);
    assert.equal(await reason(["cursor", "--yes"]), "write_failed");
    chmodSync(join(box.home, ".cursor"), 0o755);
  }
  writeJson(join(box.cwd, ".cursor", "mcp.json"), null, "{ // a comment\n}");
  assert.equal(await reason(["cursor", "--project"]), "config_unreadable");
});

test("--json: a failure that an agent can repair has a next step, and the text output has none", async (t) => {
  const box = sandbox(t);
  const ask = "Ask the user to create a token at https://www.taskade.com/settings/api and to set TASKADE_TOKEN. Then run the same command again.";
  for (const [args, env, next] of [
    [["notepad"], {}, "To list the clients, run: npx -y @taskade/cli plug --json"],
    [["cursor", "--token"], {}, ask],
    [["codex", "--token", "--yes"], { TASKADE_TOKEN: "  " }, ask],
    [["cursor", "--token"], { TASKADE_TOKEN: "tskdp_one two" }, "Ask the user to set TASKADE_TOKEN to the token only. Then run the same command again."],
  ]) {
    const result = await plugJson(box, args, env);
    assert.equal(result.action, "failed", args.join(" "));
    assert.equal(result.changed, false);
    assert.equal(result.next, next);
    const text = await runCli(box, ["plug", ...args], env);
    assert.equal(text.code, 1);
    assert.equal(text.stdout, "");
    assert.ok(!text.stderr.includes("Ask the user") && !text.stderr.includes("To list the clients"), text.stderr);
  }
  assert.throws(() => statSync(cursorFile(box)));
});
