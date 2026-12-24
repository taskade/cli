// A person can copy the client command that `plug` prints. These tests put that line into each shell of the system,
// unchanged, and read the arguments that the client command gets.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { calls, fakeCommand, runCli, sandbox } from "./helpers.mjs";

const SERVER = "https://www.taskade.com/mcp";
// cmd.exe and a POSIX shell give "&" a meaning outside quotes.
const QUERY = "https://mcp.example.com/mcp?a=1&b=2";
// A POSIX shell and PowerShell read a variable here.
const DOLLAR = "https://mcp.example.com/mcp/$HOME";
// In the JSON entry, this backslash stands before a quote.
const BACKSLASH = "https://mcp.example.com/mcp\\";
const TOKEN = "tskdp_good_token_123";
const WINDOWS = process.platform === "win32";

/** Each shell: its name, its program, and the arguments that run one line. The sandbox has its own PATH, so each path is full. */
const SHELLS = WINDOWS
  ? [
      ["cmd.exe", join(process.env.SystemRoot, "System32", "cmd.exe"), (line) => ["/d", "/s", "/c", `"${line}"`]],
      ["Windows PowerShell 5.1", join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")],
      ["PowerShell 7", join(process.env.ProgramFiles, "PowerShell", "7", "pwsh.exe")],
    ]
  : [["sh", "/bin/sh", (line) => ["-c", line]]];

/** The arguments that the client command gets when a person runs `line` in the shell. */
function argumentsOf(t, command, [, program, args], line) {
  const box = sandbox(t);
  fakeCommand(box, command);
  // PowerShell reads the line from a file, as it reads a line that a person types.
  const script = join(box.root, "line.ps1");
  writeFileSync(script, `${line}\r\n`);
  const list = args ? args(line) : ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script];
  const r = spawnSync(program, list, { cwd: box.cwd, env: box.env, encoding: "utf8", windowsVerbatimArguments: Boolean(args) });
  const [call, ...more] = calls(box, command);
  assert.equal(more.length, 0);
  return call ? call.args : `no call: ${r.error?.message ?? r.stderr}`;
}

const add = (url) => ["mcp", "add", "--transport", "http", "--scope", "user", "taskade", url];
const entry = (url) => ["--add-mcp", JSON.stringify({ name: "taskade", type: "http", url })];
// The last value names the Windows shells where no line works. Only a TASKADE_MCP_URL with "&" or "$" meets this.
// PowerShell gives a .cmd file a URL without its quotes, so cmd.exe ends it at "&". cmd.exe does not read single quotes.
const CASES = [
  ["claude-code", "claude", {}, add(SERVER)],
  ["claude-code", "claude", { TASKADE_MCP_URL: QUERY }, add(QUERY), /PowerShell/],
  ["claude-code", "claude", { TASKADE_MCP_URL: DOLLAR }, add(DOLLAR), /cmd/],
  ["claude-code --token", "claude", { TASKADE_TOKEN: TOKEN }, [...add(SERVER), "--header", `Authorization: Bearer ${TOKEN}`]],
  ["codex", "codex", {}, ["mcp", "add", "taskade", "--url", SERVER]],
  ["codex", "codex", { TASKADE_MCP_URL: DOLLAR }, ["mcp", "add", "taskade", "--url", DOLLAR], /cmd/],
  ["vscode", "code", {}, entry(SERVER)],
  ["vscode", "code", { TASKADE_MCP_URL: QUERY }, entry(QUERY)],
  ["vscode", "code", { TASKADE_MCP_URL: DOLLAR }, entry(DOLLAR), /cmd/],
  ["vscode", "code", { TASKADE_MCP_URL: BACKSLASH }, entry(BACKSLASH)],
];

for (const shell of SHELLS) {
  test(`the command that plug prints works in ${shell[0]}`, { skip: !existsSync(shell[1]) && "not on this machine" }, async (t) => {
    for (const [args, command, extraEnv, expected, notIn] of CASES) {
      if (notIn?.test(shell[0])) continue;
      const label = `plug ${args} ${JSON.stringify(extraEnv)}`;
      await t.test(label, async () => {
        const words = args.split(" ");
        const box = sandbox(t);
        fakeCommand(box, command);
        const text = await runCli(box, ["plug", ...words, "--print"], extraEnv);
        const shown = text.stdout.split("\n").find((line) => line.startsWith(`  ${command} `)).trim();
        const { commands } = JSON.parse((await runCli(box, ["plug", ...words, "--json"], extraEnv)).stdout);
        assert.equal(shown, commands[0], "the text and --json give the same line");
        // The line shows only the start of the token. A person puts the full token there.
        const line = shown.replace("tskdp_…", TOKEN);
        assert.deepEqual(argumentsOf(t, command, shell, line), expected, line);
      });
    }
  });
}
