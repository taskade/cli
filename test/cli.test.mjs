import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { COMMANDS, helpObject, helpText, parseArgs } from "../src/cli.mjs";
import { CLIENTS } from "../src/clients.mjs";
import { CHECK_IDS, STATUSES } from "../src/doctor.mjs";
import { ACTIONS, REASONS } from "../src/plug.mjs";
import { AGENT_VARIABLES } from "../src/system.mjs";
import { calls, fakeCommand, runCli, sandbox } from "./helpers.mjs";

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
    [["plug", "cursor", "--force", "--json"], /^Unknown option: --force\nThe options of plug are --yes, --print, --project, --token and --json\.$/, "cursor"],
    [["plug", "--json", "cursor", "--verbose"], /^The option --verbose does not apply to plug\.\nThe options of plug are --yes, /, "cursor"],
    [["connect", "cursor", "codex", "--json"], /^Too many arguments for connect: codex\nconnect takes one client\. Run it one time for each client\.$/, "cursor"],
    [["plug", "vscode", "--remove", "--json"], /^Unknown option: --remove\nThe options of plug are /, "vscode"],
    [["plug", "cursor", "--print", "--yes", "--json"], /^Use --print or --yes, not both\.$/, "cursor"],
    [["plug", "--json", TOKEN], /^Never pass a token on the command line/, null],
    [["plug", `--token=${TOKEN}`, "--json"], /^Never pass a token on the command line/, null],
    [["plug", "--token", "abc123notaclient", "--json"], /^Never pass a token on the command line/, null],
    [["plug", `--header=Authorization: Bearer ${TOKEN}`, "--json"], /^Unknown option: --header=Authorization: Bearer tskdp_…\nThe options of plug are /, null],
    [["plug", "--header=Bearer\tabcdefghijkl", "--json"], /^Unknown option: --header=Bearer\tabcdef…\nThe options of plug are /, null],
  ]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.equal(r.stderr, "");
    const { error: text, next, reason, ...rest } = JSON.parse(r.stdout);
    assert.equal(reason, /^Never pass a token/.test(text) ? "token_in_command" : "usage");
    assert.deepEqual(rest, { ok: false, client, action: "failed", changed: false, version: pkg.version });
    assert.match(text, error);
    // The next step names the JSON help, or the variable for the token. It never repeats the wrong argument.
    assert.equal(
      next,
      /^Never pass a token/.test(text)
        ? "Ask the user to set TASKADE_TOKEN. Then run the command with --token and with no token in it."
        : "For the commands and the options, run: npx -y @taskade/cli help --json",
    );
    assert.ok(!r.stdout.includes(TOKEN) && !r.stdout.includes("abc123notaclient"));
  }
});

test("with --json, each command gives the object of plug for a wrong argument, and the text of the terminal in error", async (t) => {
  const box = sandbox(t);
  for (const args of [
    ["nonexistent"],
    ["unplug", "cursor"],
    ["doctor", "extra"],
    ["doctor", "--yes"],
    ["doctor", "--bogus"],
    ["whoami", "--bogus"],
    ["help", "--force"],
    ["--force"],
    ["doctor", `--token=${TOKEN}`],
    [`key=${TOKEN}`],
  ]) {
    const text = await runCli(box, args);
    assert.deepEqual([text.code, text.stdout], [1, ""], args.join(" "));
    const r = await runCli(box, [...args, "--json"]);
    assert.deepEqual([r.code, r.stderr], [1, ""], args.join(" "));
    assert.ok(!r.stdout.includes(TOKEN));
    const { next, reason, ...rest } = JSON.parse(r.stdout);
    assert.equal(reason, args.includes(`--token=${TOKEN}`) ? "token_in_command" : "usage");
    assert.deepEqual(rest, { ok: false, client: null, action: "failed", changed: false, version: pkg.version, error: text.stderr.trimEnd() });
    assert.match(next, /npx -y @taskade\/cli help --json$|^Ask the user to set TASKADE_TOKEN\. /);
  }
});

test("each file that describes the CLI names each client and each action", () => {
  const actions = ["listed", "preview", "applied", "already_connected", "command_missing", "manual", "failed"];
  // This list is the public contract. A rename or a removal in ACTIONS must fail here.
  assert.deepEqual(ACTIONS.map((a) => a.action).slice(0, actions.length), actions);
  const words = [...CLIENTS.map((c) => c.id), ...ACTIONS.map((a) => a.action)];
  for (const word of words) assert.ok(helpText().includes(word), `help: ${word}`);
  // Without the lists of the object, so that a sentence cannot hide a name that a list lacks.
  const help = helpObject({ env: {}, version: pkg.version });
  assert.deepEqual([...help.clients.map((c) => c.id), ...help.actions.map((a) => a.action)], words, "help --json");
  for (const name of ["README.md", "AGENTS.md", "llms.txt", "context7.json"]) {
    const text = read(name);
    for (const word of words) assert.ok(text.includes(`\`${word}\``), `${name}: ${word}`);
    if (name === "llms.txt" || name === "context7.json") continue;
    for (const client of CLIENTS) for (const alias of client.aliases) assert.ok(text.includes(`\`${alias}\``), `${name}: ${alias}`);
    for (const { action } of ACTIONS) assert.ok(text.includes(`| \`${action}\` |`), `${name}: the row of ${action}`);
  }
  // npm shows the keywords. A client is there by its id.
  for (const client of CLIENTS) assert.ok(pkg.keywords.includes(client.id), `package.json: ${client.id}`);
  // README.md lists the variables of an agent.
  for (const { name, agent } of AGENT_VARIABLES) assert.ok(read("README.md").includes(`| \`${name}\` | ${agent} |`), `README.md: ${name}`);
});

test("the help fits in 80 columns, gives examples before the commands, and names Grok Build", () => {
  const text = helpText();
  for (const line of text.split("\n")) assert.ok(line.length <= 80, line);
  assert.ok(text.indexOf("\nEXAMPLES\n") > 0 && text.indexOf("\nEXAMPLES\n") < text.indexOf("\nCOMMANDS\n"));
  assert.match(text, /^ {2}npx @taskade\/cli plug {2,}List the clients on this machine\.$/m);
  assert.match(text, /^ {2}--yes, -y {3}Apply the change with no question\.$/m);
  // A name that does not fit in its column has a line of its own.
  assert.match(text, /^ {2}--print, --dry-run\n {14}Show the command or the config block\. Change nothing\.$/m);
  // The rules of an agent are in the package only here. They stand last, so that a person reads them last.
  const agent = text.slice(text.indexOf("\nFOR AN AI AGENT\n"));
  for (const part of ["npx -y @taskade/cli plug <client> --json\n", '"apply"', '"action"', "/AGENTS.md\n"]) assert.ok(agent.includes(part), part);
  assert.ok(text.includes("\n  The client cursor is Grok Build (formerly Cursor).\n"));
});

test("a wrong argument gives the next step", async (t) => {
  const box = sandbox(t);
  for (const [args, lines] of [
    [["plgu"], ["Unknown command: plgu", 'Use plug, doctor or help. Run "npx @taskade/cli help" to see the options.']],
    [["--jsno"], ["Unknown option: --jsno", 'Run "npx @taskade/cli help" to see the options.']],
    [["plgu", "--jsno"], ["Unknown option: --jsno", 'Run "npx @taskade/cli help" to see the options.']],
    [["plug", "cursor", "--jsno"], ["Unknown option: --jsno", "The options of plug are --yes, --print, --project, --token and --json."]],
    [["whoami", "--jsno"], ["Unknown option: --jsno", "The options of whoami are --json and --verbose."]],
    [["doctor", "--yes"], ["The option --yes does not apply to doctor.", "The options of doctor are --json and --verbose."]],
    [["doctor", "-y"], ["The option --yes does not apply to doctor.", "The options of doctor are --json and --verbose."]],
    [["doctor", "--dry-run"], ["The option --dry-run does not apply to doctor.", "The options of doctor are --json and --verbose."]],
    [["plug", "cursor", "codex"], ["Too many arguments for plug: codex", "plug takes one client. Run it one time for each client."]],
    [["doctor", "extra"], ["Too many arguments for doctor: extra", "doctor takes no argument."]],
    [
      ["plug", "grok"],
      ["Unknown client: grok", "Known clients: claude-code, claude-desktop, cursor, codex, vscode", "The client cursor is Grok Build (formerly Cursor)."],
    ],
  ]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.equal(r.stdout, "");
    assert.equal(r.stderr, lines.join("\n") + "\n");
  }
  // The refusal of a token already holds its next step.
  const refused = await runCli(box, ["plug", "cursor", `--token=${TOKEN}`]);
  assert.match(refused.stderr, /then add --token\.\n$/);
  assert.doesNotMatch(refused.stderr, /The options of/);
});

// help --json

const HELP_KEYS = ["name", "version", "run", "server", "commands", "options", "examples", "clients", "actions", "reasons", "statuses", "checkIds", "exitCodes", "environment", "agentVariables", "docs"];

test("help --json prints the help as one object, for each form of the help command", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex", "code"]) fakeCommand(box, name);
  for (const args of [["help", "--json"], ["--help", "--json"], ["-h", "--json"], ["--json"], ["plug", "--help", "--json"], ["doctor", "--json", "-h"]]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 0, args.join(" "));
    assert.equal(r.stderr, "");
    const help = JSON.parse(r.stdout);
    assert.equal(r.stdout, JSON.stringify(help, null, 2) + "\n", "stdout holds one object and nothing else");
    assert.deepEqual(Object.keys(help), HELP_KEYS);
    assert.equal(help.name, pkg.name);
    assert.equal(help.version, pkg.version);
    assert.equal(help.run, "npx -y @taskade/cli");
    assert.equal(help.server, "https://www.taskade.com/mcp");
  }
  // The help is a read: it runs no client command and writes no file.
  for (const name of ["claude", "codex", "code"]) assert.deepEqual(calls(box, name), []);
  assert.deepEqual(readdirSync(box.home), []);
  assert.deepEqual(readdirSync(box.cwd), []);
});

test("help without --json stays text, and --version --json stays the version", async (t) => {
  const box = sandbox(t);
  for (const args of [["help"], ["--help"], ["plug", "--help"]]) {
    const r = await runCli(box, args);
    assert.equal(r.stdout, helpText(), args.join(" "));
  }
  assert.match(helpText(), /^ {2}help {12}Show this help\.\n {18}With --json, print the help as one JSON object\.$/m);
  const version = await runCli(box, ["--version", "--json"]);
  assert.equal(version.stdout, pkg.version + "\n");
});

test("help --json and the text help come from the same lists", () => {
  const io = { env: {}, version: pkg.version };
  const help = helpObject(io);
  const text = helpText();
  // The object is plain data: a copy through JSON is equal.
  assert.deepEqual(JSON.parse(JSON.stringify(help)), help);
  assert.deepEqual(help.commands.map((c) => c.name), ["plug", "doctor", "help"]);
  for (const command of help.commands) {
    assert.match(text, new RegExp(`^  ${command.name}\\b`, "m"), command.name);
    for (const alias of command.aliases) assert.ok(text.includes(`Alias: ${alias}`), alias);
    assert.equal(typeof command.readOnly, "boolean");
    assert.equal(command.usage.startsWith(`npx -y @taskade/cli ${command.name}`), true);
    for (const option of command.options) {
      // Each option and each alias is a word that the parser accepts.
      for (const word of [option.name, ...option.aliases]) assert.equal(parseArgs([word]).error, undefined, word);
      // The text help shows the option with its short names, as in "--yes, -y".
      if (command.name !== "help") assert.match(text, new RegExp(`^  ${[option.name, ...option.aliases].join(", ")}( |$)`, "m"), `${command.name}: ${option.name}`);
    }
  }
  // The summary of each entry is the text of the help, with its line breaks as spaces.
  const flat = text.replace(/\n +/g, " ");
  for (const { name, lines, options } of COMMANDS) {
    assert.ok(flat.includes(lines.join(" ")), name);
    // The text help has no section for the one option of help. The line of the command names it.
    if (name === "help") continue;
    for (const option of options) assert.ok(flat.includes(option.lines.join(" ")), `${name}: ${option.name}`);
  }
  for (const option of help.options) {
    for (const word of [option.name, ...option.aliases]) assert.equal(parseArgs([word]).error, undefined, word);
    assert.ok(text.includes(`${[option.name, ...option.aliases].join(", ")} `), option.name);
  }
  assert.equal(parseArgs(["--remove"]).error, "Unknown option: --remove");
  // Only plug changes a config, and only doctor and plug print a result.
  assert.deepEqual(help.commands.map((c) => [c.name, c.readOnly, typeof c.result]), [["plug", false, "string"], ["doctor", true, "string"], ["help", true, "undefined"]]);
  // The examples of the text help, with the command that asks no question.
  assert.equal(help.examples.length, 3);
  for (const example of help.examples) {
    assert.match(example.command, /^npx -y @taskade\/cli (plug|doctor)/);
    assert.match(text, new RegExp(`^  ${example.command.replace(" -y", "")} +${example.summary.replaceAll(".", "\\.")}$`, "m"), example.command);
  }
  // The names are the ones that the text output uses, for example "Grok Build (formerly Cursor)" for cursor.
  assert.deepEqual(help.clients.map((c) => [c.id, c.name]), CLIENTS.map((c) => [c.id, c.name]));
  assert.equal(help.clients.find((c) => c.id === "cursor").name, "Grok Build (formerly Cursor)");
  assert.deepEqual(help.clients.map((c) => c.id), CLIENTS.map((c) => c.id));
  for (const client of help.clients) {
    assert.deepEqual(Object.keys(client).slice(0, 7), ["id", "name", "aliases", "docs", "project", "token", "remove"]);
    assert.match(client.docs, /^https:\/\//);
    // A client with a project file has the text for that file too.
    assert.equal(typeof client.removeProject, client.project ? "string" : "undefined", client.id);
    for (const word of [client.id, ...client.aliases]) assert.ok(text.includes(word), word);
  }
  assert.deepEqual(help.actions, ACTIONS);
  for (const { action, exitCode, meaning, then } of help.actions) {
    assert.equal(exitCode, action === "failed" ? 1 : 0, action);
    assert.ok(meaning.length > 0 && then.length > 0, action);
    assert.ok(text.includes(action), action);
  }
  assert.deepEqual(help.reasons, REASONS);
  assert.deepEqual(help.checkIds, CHECK_IDS);
  assert.deepEqual(help.statuses, STATUSES);
  assert.deepEqual(help.statuses.map((s) => [s.status, s.mark]), [["ok", "ok"], ["fail", "fail"], ["skip", "--"]]);
  assert.deepEqual(help.exitCodes.map((e) => e.code), [0, 1]);
  for (const variable of help.environment.slice(0, 2)) assert.ok(text.includes(`  ${variable.name} `), variable.name);
  assert.deepEqual(help.environment.map((v) => v.name), ["TASKADE_TOKEN", "TASKADE_MCP_URL", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "CLAUDE_CODE_PLUGIN_CACHE_DIR"]);
  assert.deepEqual(help.agentVariables, AGENT_VARIABLES);
});

test("the facts of help --json agree with plug: --project and --token work only for a client that takes them", async (t) => {
  const box = sandbox(t);
  for (const name of ["claude", "codex", "code"]) fakeCommand(box, name);
  const help = JSON.parse((await runCli(box, ["help", "--json"])).stdout);
  for (const client of help.clients) {
    for (const [flag, works] of [["--project", client.project], ["--token", client.token]]) {
      const r = await runCli(box, ["plug", client.id, flag, "--json"], { TASKADE_TOKEN: TOKEN });
      assert.equal(JSON.parse(r.stdout).action !== "failed", works, `${client.id} ${flag}`);
    }
    // Each alias names the same client.
    for (const alias of client.aliases) assert.equal(JSON.parse((await runCli(box, ["plug", alias, "--json"])).stdout).client, client.id);
  }
  for (const command of help.commands) {
    for (const alias of command.aliases) assert.notEqual((await runCli(box, [alias, "--help"])).code, 1, alias);
  }
});

test("help --json gives the server URL in use, masks a token in it, and gives null for a URL that the CLI refuses", async (t) => {
  const box = sandbox(t);
  for (const [value, server] of [
    ["https://other.example.com/mcp", "https://other.example.com/mcp"],
    [`https://example.com/mcp?key=${TOKEN}`, "https://example.com/mcp?key=tskdp_…"],
    ["http://example.com/mcp", null],
    ["not a url", null],
  ]) {
    const r = await runCli(box, ["help", "--json"], { TASKADE_MCP_URL: value });
    assert.equal(r.code, 0, value);
    assert.equal(JSON.parse(r.stdout).server, server, value);
    assert.ok(!r.stdout.includes(TOKEN));
  }
});

test("a wrong argument with help --json is still an error", async (t) => {
  const box = sandbox(t);
  for (const args of [["help", "--json", "--force"], ["--json", `--token=${TOKEN}`]]) {
    const r = await runCli(box, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.equal(r.stderr, "");
    assert.equal(JSON.parse(r.stdout).action, "failed");
    assert.ok(!r.stdout.includes(TOKEN));
  }
});

test("each action and each status in the source is in the lists of help --json", () => {
  const plug = read("src/plug.mjs");
  const used = new Set(["failed", "applied", "preview", ...[...plug.matchAll(/\bend\("([a-z_]+)"/g)].map((m) => m[1])]);
  assert.deepEqual([...used].sort(), ACTIONS.map((a) => a.action).sort());
  const doctor = read("src/doctor.mjs");
  const checks = [...doctor.matchAll(/\badd\(\s*"([a-z]+)",\s*"([a-z_]+)",\s*"([a-z]+)"/g)].map(([, group, id, status]) => ({ group, id, status }));
  assert.equal(checks.length, [...doctor.matchAll(/\badd\(/g)].length, "each check has a group, an id and a status");
  assert.deepEqual([...new Set(checks.map((c) => c.status))].sort(), STATUSES.map((s) => s.status).sort());
  // CHECK_IDS holds exactly the groups and the statuses that the source uses for each id.
  const values = (id, key) => [...new Set(checks.filter((c) => c.id === id).map((c) => c[key]))].sort();
  assert.deepEqual([...new Set(checks.map((c) => c.id))].sort(), CHECK_IDS.map((c) => c.id).sort());
  for (const { id, groups, statuses } of CHECK_IDS) {
    assert.deepEqual([values(id, "group"), values(id, "status")], [[...groups].sort(), [...statuses].sort()], id);
  }
  const reasons = [...plug.matchAll(/\bfail\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set([...reasons, "usage", "token_in_command"])].sort(), REASONS.map((r) => r.reason).sort());
});

test("the names of each reason and of each id are a contract, and each file that describes the CLI names them", () => {
  // A rename or a removal must fail here. A new name goes at the end of the list or in its group.
  const reasons = ["usage", "token_in_command", "unknown_client", "not_supported", "server_url", "token_unusable", "config_unreadable", "write_failed", "client_command_failed", "sign_in_failed", "unexpected"];
  const ids = [
    ...["node_version", "server_url", "server_unreachable", "server_answer", "sign_in_metadata", "authorization_server"],
    ...["token_unusable", "token_refused", "access_refused", "token_check"],
    ...["client_not_found", "entry_unknown", "config_unreadable", "wrong_address", "entry_found", "entry_missing"],
  ];
  for (const reason of reasons) assert.ok(REASONS.some((r) => r.reason === reason), reason);
  for (const id of ids) assert.ok(CHECK_IDS.some((c) => c.id === id), id);
  for (const name of ["README.md", "AGENTS.md", "llms.txt", "context7.json"]) {
    const text = read(name);
    for (const word of [...REASONS.map((r) => r.reason), ...CHECK_IDS.map((c) => c.id)]) assert.ok(text.includes(`\`${word}\``), `${name}: ${word}`);
    if (name === "llms.txt" || name === "context7.json") continue;
    for (const { reason, meaning, then } of REASONS) assert.ok(text.includes(`| \`${reason}\` | ${meaning} | ${then} |`), `${name}: the row of ${reason}`);
    const code = (words) => words.map((word) => `\`${word}\``).join(", ");
    for (const { id, groups, statuses, meaning } of CHECK_IDS) {
      assert.ok(text.includes(`| \`${id}\` | ${code(groups)} | ${code(statuses)} | ${meaning} |`), `${name}: the row of ${id}`);
    }
  }
});

test("AGENTS.md holds the row of each action, README.md holds its exit code, and each file names help --json and the removal", () => {
  const agents = read("AGENTS.md");
  const readme = read("README.md");
  for (const { action, exitCode, meaning, then } of ACTIONS) {
    assert.ok(agents.includes(`| \`${action}\` | ${meaning} | ${then} | ${exitCode} |`), `AGENTS.md: the row of ${action}`);
    assert.match(readme, new RegExp(`^\\| \`${action}\` \\|.*\\| ${exitCode} \\|$`, "m"), `README.md: the row of ${action}`);
  }
  for (const name of ["README.md", "AGENTS.md", "llms.txt", "context7.json"]) {
    const text = read(name);
    assert.ok(text.includes("help --json"), `${name}: help --json`);
    assert.ok(text.includes("doctor --json"), `${name}: doctor --json`);
    if (name === "llms.txt" || name === "context7.json") continue;
    const plain = text.replaceAll("`", "");
    // The text of each removal is the same in the file and in the result, without the marks of Markdown.
    for (const client of CLIENTS) {
      assert.ok(plain.includes(client.remove), `${name}: ${client.remove}`);
      if (client.removeProject) assert.ok(plain.includes(client.removeProject), `${name}: ${client.removeProject}`);
    }
    for (const key of ["`remove`", "`preview`", "`client`", "`signIn`"]) assert.ok(text.includes(key), `${name}: ${key}`);
    for (const { status } of STATUSES) assert.ok(text.includes(`\`${status}\``), `${name}: ${status}`);
    for (const command of COMMANDS) for (const option of command.options) {
      for (const word of [option.name, ...option.aliases.filter((alias) => alias.startsWith("--"))]) assert.ok(text.includes(`\`${word}\``), `${name}: ${word}`);
    }
  }
});
