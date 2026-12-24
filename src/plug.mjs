// `taskade plug <client>`: connect one MCP client to the Taskade server.
// Sign-in (OAuth) is the default, and no token goes anywhere.
// `--token` puts a personal access token from TASKADE_TOKEN in a header.
// `--json` prints one result object in place of the text. README.md describes it.

import { join, resolve } from "node:path";
import {
  CLIENTS,
  CURSOR_NOTE,
  ISSUES_PAGE,
  RUN,
  RUN_NO_QUESTION,
  SERVER_NAME,
  TOKEN_PAGE,
  claudeUserFile,
  codexConfigFile,
  expectedEntry,
  findClient,
  pluginServers,
  readCodexEntry,
  serverUrl,
} from "./clients.mjs";
import { JSON_RULE, deepEqual, lineDiff, mergedText, readConfig, writeConfig } from "./config-file.mjs";
import { agentVariable, copyToClipboard, getEnv, homeDir, mask, runCommand, tildify, which } from "./system.mjs";

/**
 * @import { Options } from "./cli.mjs"
 * @import { Client } from "./clients.mjs"
 * @import { Io, RunResult } from "./system.mjs"
 */

/**
 * Why a run failed. `REASONS` describes each one.
 * @typedef {"usage" | "token_in_command" | "unknown_client" | "not_supported" | "server_url" | "token_unusable" | "config_unreadable"
 *   | "write_failed" | "client_command_failed" | "sign_in_failed" | "unexpected"} Reason
 */

/**
 * The object that `plug --json` prints. README.md describes each key. `action` is null only before the result is known.
 * @typedef {{
 *   ok: boolean,
 *   client: string | null,
 *   action: "listed" | "preview" | "applied" | "already_connected" | "command_missing" | "manual" | "failed" | null,
 *   changed: boolean,
 *   version?: string,
 *   reason?: Reason,
 *   error?: string,
 *   clients?: { id: string, name: string, found: boolean }[],
 *   file?: string,
 *   backup?: string,
 *   plugin?: string,
 *   commands?: string[],
 *   block?: object,
 *   replaces?: boolean,
 *   warning?: string,
 *   apply?: string,
 *   next?: string,
 *   link?: string,
 *   steps?: string[],
 *   copied?: boolean,
 *   firstPrompt?: string,
 *   remove?: string,
 * }} PlugResult
 */

/**
 * What `plug` gives to each step: the input, and the functions that write a line or set the result.
 * @typedef {{
 *   io: Io,
 *   opts: Options,
 *   out: (text?: string) => void,
 *   errorLine: (text: string) => void,
 *   note: (fields: Partial<PlugResult>) => void,
 *   end: (action: NonNullable<PlugResult["action"]>, fields?: Partial<PlugResult>) => number,
 *   fail: (reason: Reason, text: string, fields?: Partial<PlugResult>) => number,
 * }} Base
 */

/**
 * What `connect` adds for one client.
 * @typedef {Base & {
 *   client: Client,
 *   url: string,
 *   token: string | null,
 *   mode: "print" | "yes" | "ask",
 *   apply: string,
 *   preview: () => number,
 *   applied: (fields: Partial<PlugResult>) => number,
 *   run: (bin: string, args: string[], options?: { capture?: boolean }) => Promise<RunResult>,
 * }} Context
 */

const FIRST_PROMPT = "Show me what is in my Taskade workspace and what you can do for me.";

/**
 * Each `action` of a result of `plug --json`: what happened, what an agent does next, and the exit code.
 * `help --json` prints this list, the text help names each action, and AGENTS.md holds the same rows.
 */
export const ACTIONS = [
  { action: "listed", exitCode: 0, meaning: "You gave no client name.", then: "Pick a client from `clients` where `found` is true." },
  {
    action: "preview",
    exitCode: 0,
    meaning: "Nothing changed. `commands` or `block` is the change.",
    then: "Tell the user the change. Ask the user, then run `apply`.",
  },
  {
    action: "applied",
    exitCode: 0,
    meaning: "The client has the server.",
    then: "Tell the user the `next` step, then offer `firstPrompt`. `remove` tells how to remove the server.",
  },
  {
    action: "already_connected",
    exitCode: 0,
    meaning: "The client had an equal entry, or a plugin gives the server.",
    then: "When the tools do not show, tell the user the `next` step.",
  },
  {
    action: "command_missing",
    exitCode: 0,
    meaning: "The command of the client is not on PATH.",
    then: "Tell the user the `next` step. After that step, ask the user, then run `apply`.",
  },
  {
    action: "manual",
    exitCode: 0,
    meaning: "Only the user can add the server.",
    then: "Give the `link`. If it does not open the form, give the `steps`. Then offer `firstPrompt`.",
  },
  {
    action: "failed",
    exitCode: 1,
    meaning: "`reason` names the cause, and `error` tells you why.",
    then: "When `changed` is true, a part of the change is in place. Do the `next` step when there is one.",
  },
];

/**
 * Each `reason` of a result with the `action` `failed`: the cause, and what an agent does next. The exit code is always 1.
 * Causes with the same next step have one reason. `help --json` prints this list, and AGENTS.md holds the same rows.
 * @type {{ reason: Reason, meaning: string, then: string }[]}
 */
export const REASONS = [
  {
    reason: "usage",
    meaning: "The command line is wrong: a command, an option, the number of arguments, or `--print` with `--yes`.",
    then: "Read `help --json`, then correct the command.",
  },
  {
    reason: "token_in_command",
    meaning: "The command line holds a token.",
    then: "Ask the user to set `TASKADE_TOKEN`. Then add `--token`, with no token in the command.",
  },
  { reason: "unknown_client", meaning: "The CLI does not know the client.", then: "Pick an `id` from `clients` of `plug --json`." },
  {
    reason: "not_supported",
    meaning: "The client does not take `--project` or `--token`.",
    then: "Run the command without that option.",
  },
  {
    reason: "server_url",
    meaning: "`TASKADE_MCP_URL` is not a URL that the CLI accepts.",
    then: "Ask the user to unset it, or to set it to an `https://` URL.",
  },
  {
    reason: "token_unusable",
    meaning: "`TASKADE_TOKEN` is not set, or it holds a space or a line break.",
    then: "Ask the user to set it to the token only. Then run the same command again.",
  },
  {
    reason: "config_unreadable",
    meaning: "The CLI cannot read the config file, or the file is not valid JSON.",
    then: "Fix the `file` with the user, or add the `block` to it by hand.",
  },
  {
    reason: "write_failed",
    meaning: "The CLI cannot write the config file.",
    then: "Make sure that the user can write `file` and its folder. Then run the same command again.",
  },
  {
    reason: "client_command_failed",
    meaning: "The command of the client did not start, or it ended with an error.",
    then: "Read `error` and the output of the command on stderr. Correct the cause, then do the `next` step.",
  },
  {
    reason: "sign_in_failed",
    meaning: "The client has the server, but the sign-in did not finish.",
    then: "Tell the user to run the command in `next`.",
  },
  {
    reason: "unexpected",
    meaning: "The CLI has an error that it does not expect.",
    then: "Run the same command again. If it fails again, open an issue with `error` and `version`.",
  },
];

/**
 * Replace every Bearer value and every Taskade token in a text with its first 6 characters.
 * An entry of the local package keeps the token in "env", with no Bearer word.
 * @param {unknown} text
 */
export function redact(text) {
  return String(text)
    .replace(/(Bearer\s+)([^\s"'\\]+)/g, (_, prefix, secret) => prefix + mask(secret))
    .replace(/tskdp_[^\s"'\\…]+/gi, (secret) => mask(secret));
}

/**
 * A file can hold a letter of a token as a \u escape. Decode such a line, so that redact finds the token.
 * @param {string} line
 */
function decodeToken(line) {
  const decoded = line.replace(/\\u00[3-7][\da-fA-F]/g, (escape) => JSON.parse(`"${escape}"`));
  return /tskdp_/i.test(decoded) ? decoded : line;
}

/**
 * Print the one object of `plug --json`. No string in it holds a full token. Each string goes through
 * `redact`, except the paths in `file` and `backup`. A program opens them, and `redact` cuts a path at a
 * folder such as "tskdp_demo". So in a path, only a complete token is masked: 20 or more letters or digits.
 * @param {Io} io
 * @param {PlugResult} result
 */
export function printResult(io, result) {
  /**
   * @param {string} key
   * @param {unknown} value
   */
  const masked = (key, value) => {
    if (typeof value !== "string") return value;
    if (key !== "file" && key !== "backup") return redact(value);
    return value.replace(/tskdp_[a-z0-9]{20,}/gi, (token) => mask(token));
  };
  io.stdout.write(JSON.stringify(result, masked, 2) + "\n");
}

/** @param {unknown} value */
function show(value) {
  return JSON.stringify(value, null, 2)
    .split("\n")
    .map((line) => "  " + line)
    .join("\n");
}

/**
 * Quote an argument for a line that a person copies on Windows. The same line works in cmd.exe and in PowerShell.
 * `\""` gives one quote: PowerShell reads `""` as a quote, and the client command reads `\"` as a quote.
 * The client command also reads two backslashes before a quote as one, as in quoteForCmd of src/system.mjs.
 * In cmd.exe, a text in such quotes can hold no space. Only the entry with a token has one, and the line hides that token.
 * PowerShell changes "$" and "`" in double quotes. Only a TASKADE_MCP_URL can hold one, and no line for it works in both shells.
 * Such an argument has the single quotes of PowerShell, so that a copied line never adds another URL there.
 * @param {string} arg
 */
function quoteForWindows(arg) {
  /** @param {string} quote */
  const escape = (quote) => arg.replace(/\\+"?|"/g, (run) => (run.endsWith('"') ? run.slice(0, -1).repeat(2) + quote : run));
  return /[$`]/.test(arg) ? `'${escape('\\"').replace(/'/g, "''")}'` : `"${escape('\\""')}"`;
}

/**
 * One line that a person can copy into a shell.
 * @param {Io} io
 * @param {string} file
 * @param {string[]} args
 */
function commandLine(io, file, args) {
  /** @param {string} a */
  const quote = (a) => (io.platform === "win32" ? quoteForWindows(a) : `'${a.replace(/'/g, "'\\''")}'`);
  return [file, ...args].map((a) => (/^[\w\-.:/=@]+$/.test(a) ? a : quote(a))).join(" ");
}

/**
 * A text without "Next: " and with a capital letter, for the result object.
 * A list of sentences becomes one text. On the terminal, each sentence of such a list has its own line.
 * @param {string | string[]} text
 */
function sentence(text) {
  // @ts-expect-error For the compiler, the empty list has the type never[], which takes no text.
  return [].concat(text).join(" ").replace(/^(?:Next: )?(.)/, (_, first) => first.toUpperCase());
}

/**
 * The next step of a client that already has the server. The CLI cannot see if the user signed in.
 * @param {string} next
 */
function signInAgain(next) {
  return next.replace("Next: ", "To sign in again: ");
}

/**
 * Connect one client, or list the clients when `opts.client` is not set. Returns the exit code.
 * With --json, the text goes nowhere and stdout gets one object. `end` and `fail` set its `action`.
 * Only a declined question sets no `action`, and --json never asks.
 * @param {Io} io
 * @param {Options} opts
 * @returns {Promise<number>}
 */
export async function plug(io, opts) {
  /** @type {PlugResult} */
  const result = { ok: true, client: null, action: null, changed: false, version: io.version };
  /** @type {Base["note"]} */
  const note = (fields) => Object.assign(result, fields);
  const out = (text = "") => {
    if (!opts.json) io.stdout.write(redact(text) + "\n");
  };
  /** @type {Base["errorLine"]} */
  const errorLine = (text) => {
    if (!opts.json) io.stderr.write(redact(text) + "\n");
  };
  /** @type {Base["end"]} */
  const end = (action, fields) => {
    note({ action, ...fields });
    return 0;
  };
  /** @type {Base["fail"]} */
  const fail = (reason, text, fields) => {
    errorLine(text);
    note({ ok: false, action: "failed", reason, ...fields, error: text });
    return 1;
  };

  let code;
  try {
    code = await connect({ io, opts, out, errorLine, note, end, fail });
  } catch (err) {
    if (!opts.json) throw err;
    code = fail("unexpected", err.message, { next: `Run the same command again. If it fails again, open an issue: ${ISSUES_PAGE}` });
  }
  if (opts.json) printResult(io, result);
  return code;
}

/**
 * @param {Base} base
 * @returns {Promise<number>}
 */
async function connect(base) {
  const { io, opts, out, note, end, fail } = base;
  if (!opts.client) return listClients(base);

  const client = findClient(opts.client);
  if (!client) {
    return fail("unknown_client", `Unknown client: ${opts.client}\nKnown clients: ${CLIENTS.map((c) => c.id).join(", ")}\n${CURSOR_NOTE}`, {
      next: `To list the clients, run: ${RUN_NO_QUESTION} plug --json`,
    });
  }
  note({ client: client.id });

  let url;
  try {
    url = serverUrl(io);
  } catch (err) {
    return fail("server_url", err.message, { next: "Ask the user to unset TASKADE_MCP_URL, or to set it to an https:// URL." });
  }

  let token = null;
  if (opts.token) {
    if (client.id === "claude-desktop") {
      return fail("not_supported", "Claude Desktop signs in through your browser. It takes no token from this CLI.", {
        next: "Run the command without --token.",
      });
    }
    token = (getEnv(io.env, "TASKADE_TOKEN") || "").trim();
    if (!token) {
      return fail(
        "token_unusable",
        "--token reads the token from TASKADE_TOKEN, and TASKADE_TOKEN is not set.\n" +
          `Create a token at ${TOKEN_PAGE}\n` +
          "Then set TASKADE_TOKEN to it, and run the command again.",
        { next: `Ask the user to create a token at ${TOKEN_PAGE} and to set TASKADE_TOKEN. Then run the same command again.` },
      );
    }
    if (/\s/.test(token)) {
      return fail("token_unusable", "TASKADE_TOKEN holds a space or a line break. Set it to the token only.", {
        next: "Ask the user to set TASKADE_TOKEN to the token only. Then run the same command again.",
      });
    }
  }

  // --json never asks. An agent can run in a terminal where nobody answers, so a variable of an agent stops the question too.
  // `agent` is set only when the variable makes this difference. On a pipe, nothing changes for an agent.
  const canAsk = io.interactive && !opts.json && !opts.print && !opts.yes;
  const agent = canAsk ? agentVariable(io) : null;
  const mode = opts.yes ? "yes" : canAsk && !agent ? "ask" : "print";
  const flags = [opts.project && "--project", opts.token && "--token", "--yes", opts.json && "--json"].filter(Boolean);
  const apply = [opts.json || agent ? RUN_NO_QUESTION : RUN, "plug", client.id, ...flags].join(" ");
  const preview = () => {
    if (agent) out(`${agent} is set. The CLI asks an AI agent no question.`);
    out(`Nothing changed. ${agent ? "After the user agrees" : "To apply it"}, run: ${apply}`);
    return end("preview", { apply });
  };
  /** @type {Context["applied"]} */
  const applied = (fields) => {
    firstSteps(out, client);
    // The CLI removes nothing. `remove` tells how to remove the server from the scope of this change.
    const remove = (opts.project && client.removeProject) || client.remove;
    return end("applied", { changed: true, ...fields, remove, firstPrompt: FIRST_PROMPT });
  };
  // Some versions of a client print the header that they store, so hide the token in their output.
  /** @type {Context["run"]} */
  const run = (bin, args, options) =>
    runCommand(io, bin, args, { ...options, toStderr: opts.json, filter: token ? redact : null });
  /** @type {Context} */
  const ctx = { ...base, url, token, mode, apply, preview, applied, run, client };

  switch (client.id) {
    case "claude-code":
      return plugClaudeCode(ctx);
    case "codex":
      return plugCodex(ctx);
    case "cursor":
      return plugJsonFile(ctx, {
        file: join(opts.project ? io.cwd : homeDir(io), ".cursor", "mcp.json"),
        key: "mcpServers",
        next: [
          "Next: open the settings of Grok Build (formerly Cursor), then MCP.",
          token ? "The editor sends your token, so no sign-in is needed." : "Find taskade and sign in when the editor asks.",
        ],
      });
    case "vscode":
      if (opts.project) {
        return plugJsonFile(ctx, {
          file: join(io.cwd, ".vscode", "mcp.json"),
          key: "servers",
          next: [
            "Next: open .vscode/mcp.json in VS Code.",
            ...(token ? ["Click Start above taskade.", "VS Code sends your token."] : ["Click Start above taskade, and sign in when VS Code asks."]),
          ],
        });
      }
      return plugVsCodeUser(ctx);
    case "claude-desktop":
      return plugClaudeDesktop(ctx);
    default:
      return fail("unknown_client", `Unknown client: ${opts.client}`);
  }
}

/** @param {Base} base */
function listClients({ io, out, end }) {
  const found = CLIENTS.filter((c) => c.detect(io));
  const missing = CLIENTS.filter((c) => !found.includes(c));
  // One client and its command on each line, so that a long name does not make a long line.
  const width = Math.max(...CLIENTS.map((c) => c.name.length));
  /** @param {Client[]} clients */
  const list = (clients) => clients.forEach((c) => out(`  ${c.name.padEnd(width)}  ${RUN} plug ${c.id}`));
  if (found.length === 0) {
    out("No supported MCP client found on this machine. The CLI looked for:");
  } else {
    out("MCP clients on this machine:");
    list(found);
  }
  if (missing.length) {
    if (found.length) {
      out();
      out("Not found:");
    }
    list(missing);
    out("To connect a client that the CLI did not find, run its command.");
  }
  out();
  out("Each command shows the change first and asks before it changes anything.");
  out("Nothing changed.");
  return end("listed", { clients: CLIENTS.map((c) => ({ id: c.id, name: c.name, found: found.includes(c) })) });
}

/**
 * Print who can read the token. `place` is a file or the user profile of VS Code. Returns the same text for the result object.
 * @param {Context} ctx
 * @param {string} place
 * @param {boolean | undefined} isProject
 * @param {string} [noun]
 */
function tokenWarning(ctx, place, isProject, noun = "the file") {
  const lines = [`${place} will hold your token.`, `Anyone who can read ${noun} can use your Taskade account.`];
  if (isProject) lines.push(`Do not commit ${place}. Add it to .gitignore.`);
  ctx.out(`Warning: ${lines.join("\n")}`);
  return sentence(lines);
}

/**
 * The last lines after a change, or after the steps of Claude Desktop: one prompt to try, and the Taskade skills.
 * @param {Base["out"]} out
 * @param {Client} client
 */
function firstSteps(out, client) {
  out("Then try this prompt in your agent:");
  out(`  ${FIRST_PROMPT}`);
  // The skills command has no target for Claude Desktop.
  if (client.id !== "claude-desktop") out("To add the Taskade skills too, run: npx skills add taskade/skills");
}

/**
 * The command of a client is not on PATH. Say that nothing changed, how to get the command, and what to run after that.
 * `next` goes to the result object. `step` is the line for the terminal when it differs from `next`.
 * @param {Context} ctx
 * @param {string} command
 * @param {string} next
 * @param {string} [step]
 */
function commandMissing(ctx, command, next, step = next) {
  ctx.out(`The ${command} command is not on your PATH. Nothing changed.`);
  ctx.out(step);
  ctx.out(`Then run: ${ctx.apply}`);
  return ctx.end("command_missing", { apply: ctx.apply, next });
}

/** The next step after a failed client command, for the result object. The terminal already shows the output of the command. */
const commandFailed = { next: "Read the output of the command on stderr and correct the cause. Then run the same command again." };

/**
 * @param {Context} ctx
 * @param {string} question
 */
async function confirm(ctx, question) {
  if (ctx.mode === "yes") return true;
  const ok = await ctx.io.ask(`${question} [y/N] `);
  if (!ok) ctx.out("Nothing changed.");
  return ok;
}

// Claude Code: its own command. The default scope is "user", so the server
// works in every project. --project uses the "project" scope (.mcp.json).
/** @param {Context} ctx */
async function plugClaudeCode(ctx) {
  const { io, opts, out, errorLine, note, end, fail, run, url, token } = ctx;
  const scope = opts.project ? "project" : "user";
  const args = ["mcp", "add", "--transport", "http", "--scope", scope, SERVER_NAME, url];
  if (token) args.push("--header", `Authorization: Bearer ${token}`);
  const remove = ["mcp", "remove", "--scope", scope, SERVER_NAME];
  const file = opts.project ? join(io.cwd, ".mcp.json") : claudeUserFile(io);
  const readEntry = () => readConfig(file, "mcpServers").data?.mcpServers?.[SERVER_NAME];
  const existing = readEntry();
  const expected = expectedEntry("claude-code", url, token);
  const signIn = token
    ? "Claude Code sends your token, so no sign-in is needed."
    : "Next: start Claude Code, type /mcp, select taskade, and sign in.";
  note({ file });

  // A client that has the server gets no command, so these two paths show none.
  if (existing && deepEqual(existing, expected)) {
    out(`Claude Code already has this taskade server in ${tildify(io, file)}.`);
    out("Already connected. Nothing changed.");
    if (token) return end("already_connected", { next: signIn });
    out(signInAgain(signIn));
    return end("already_connected", { next: signInAgain(signIn) });
  }
  // A plugin gives the same server in all projects. --token and --project ask for an entry of their own.
  const plugin = existing || token || opts.project ? null : pluginServers(io, "claude-code", url).find((p) => p.label === "user");
  if (plugin) {
    out(`Claude Code has the taskade server through the plugin ${plugin.plugin}.`);
    out("Already connected. Nothing changed.");
    out(signInAgain(signIn));
    // The config file holds no entry, so the result names the plugin and not the file.
    return end("already_connected", { file: undefined, plugin: plugin.plugin, next: signInAgain(signIn) });
  }

  out("Claude Code adds the server with its own command:");
  out(`  ${commandLine(io, "claude", args)}`);
  const userFile = getEnv(io.env, "CLAUDE_CONFIG_DIR") ? tildify(io, file) : "~/.claude.json";
  out(
    opts.project
      ? "Claude Code writes the server to .mcp.json in this folder, to share with your team."
      : `Claude Code keeps the server in ${userFile}, for all of your projects.`,
  );
  const warning = token ? tokenWarning(ctx, tildify(io, file), opts.project) : undefined;
  note({ commands: (existing ? [remove, args] : [args]).map((a) => commandLine(io, "claude", a)), warning });
  if (existing) {
    note({ replaces: true });
    out(`Claude Code already has a different server named taskade in ${tildify(io, file)}.`);
    out("Current entry:");
    out(show(existing));
    out("New entry:");
    out(show(expected));
    out(`The CLI removes the current entry first: ${commandLine(io, "claude", remove)}`);
  }

  const bin = which(io, "claude");
  if (!bin) return commandMissing(ctx, "claude", "Install Claude Code: https://code.claude.com/docs/en/setup");
  if (ctx.mode === "print") return ctx.preview();
  if (!(await confirm(ctx, existing ? "Replace the entry and run this command?" : "Run this command?"))) return 0;

  // A command can change the file and then fail, so compare the entry with the one before the run.
  /** @param {number} code */
  const noteChange = (code) => {
    if (code === 0 || !deepEqual(readEntry(), existing)) note({ changed: true });
  };
  if (existing) {
    const removed = await run(bin, remove);
    noteChange(removed.code);
    if (removed.code !== 0) return fail("client_command_failed", `claude mcp remove failed (${removed.error || `exit code ${removed.code}`}).`, commandFailed);
  }
  const added = await run(bin, args);
  noteChange(added.code);
  if (added.code !== 0) {
    const text = `claude mcp add failed (${added.error || `exit code ${added.code}`}).`;
    if (!existing) return fail("client_command_failed", text, commandFailed);
    const next = `To add the new entry, run: ${ctx.apply}`;
    const code = fail("client_command_failed", `${text} The old taskade entry is already removed.`, { next });
    errorLine(next);
    return code;
  }
  out(`Done. ${signIn}`);
  return ctx.applied({ next: sentence(signIn) });
}

// Codex: `codex mcp add` then `codex mcp login`. A new Codex starts the
// sign-in inside `mcp add`. Then the CLI does not run `mcp login` again.
/** @param {Context} ctx */
async function plugCodex(ctx) {
  const { io, opts, out, note, end, fail, run, url, token } = ctx;
  if (opts.project) {
    return fail("not_supported", "Codex has no --project option here. Codex keeps MCP servers in ~/.codex/config.toml.", {
      next: "Run the command without --project.",
    });
  }
  const args = ["mcp", "add", SERVER_NAME, "--url", url];
  if (token) args.push("--bearer-token-env-var", "TASKADE_TOKEN");
  const login = ["mcp", "login", SERVER_NAME];
  const file = codexConfigFile(io);
  // CODEX_HOME can be a relative folder. Read the same file that the result names.
  const path = resolve(io.cwd, file);
  const existing = readCodexEntry(path);
  const expected = expectedEntry("codex", url, token);
  note({ file: path });

  // A client that has the server gets no command, so these two paths show none.
  if (existing && deepEqual(existing, expected)) {
    out(`Codex already has this taskade server in ${tildify(io, file)}.`);
    out("Already connected. Nothing changed.");
    if (token) {
      const next = "Set TASKADE_TOKEN in the environment where Codex runs.";
      out(next);
      return end("already_connected", { next });
    }
    const next = `If Codex asks you to sign in, run: ${commandLine(io, "codex", login)}`;
    out(next);
    return end("already_connected", { next });
  }
  const plugin = token ? null : pluginServers(io, "codex", url).find((p) => p.label === "user");
  if (plugin) {
    out(`Codex has the taskade server through the plugin ${plugin.plugin}.`);
    out("Already connected. Nothing changed.");
    const next = `If Codex asks you to sign in, run: ${commandLine(io, "codex", login)}`;
    out(next);
    return end("already_connected", { file: undefined, plugin: plugin.plugin, next });
  }

  out("Codex adds the server with its own commands:");
  out(`  ${commandLine(io, "codex", args)}`);
  if (!token) out(`  ${commandLine(io, "codex", login)}`);
  if (token) {
    out("Codex reads the token from TASKADE_TOKEN each time it starts.");
    out("The config file holds only the variable name.");
    out("Set TASKADE_TOKEN in the environment where Codex runs.");
  }
  note({ commands: (token ? [args] : [args, login]).map((a) => commandLine(io, "codex", a)) });
  if (existing) {
    note({ replaces: true });
    out(`Codex already has a different server named taskade in ${tildify(io, file)}.`);
    out("Current entry:");
    out(show(existing));
    out("New entry:");
    out(show(expected));
    out("codex mcp add replaces the current entry.");
  }

  const bin = which(io, "codex");
  if (!bin) return commandMissing(ctx, "codex", "Install Codex: npm install -g @openai/codex (see https://github.com/openai/codex)");
  if (ctx.mode === "print") return ctx.preview();
  if (!(await confirm(ctx, existing ? "Replace the entry and run these commands?" : "Run these commands?"))) return 0;

  const signInFailed = () =>
    fail("sign_in_failed", `The sign-in did not finish. The server is added. Run this to sign in: ${commandLine(io, "codex", login)}`, {
      next: `To sign in, run: ${commandLine(io, "codex", login)}`,
    });
  const added = await run(bin, args, { capture: true });
  // A new Codex writes its config before it starts the sign-in, so a failed add can leave the server added.
  const now = readCodexEntry(path);
  if (added.code === 0 || !deepEqual(now, existing)) note({ changed: true });
  if (added.code !== 0) {
    if (!token && deepEqual(now, expected)) return signInFailed();
    return fail("client_command_failed", `codex mcp add failed (${added.error || `exit code ${added.code}`}).`, commandFailed);
  }
  if (!token && !/logged in/i.test(added.out)) {
    const signedIn = await run(bin, login);
    if (signedIn.code !== 0) return signInFailed();
  }
  const next = "Start Codex and type /mcp to see the taskade server.";
  out(`Done. ${next}`);
  return ctx.applied({ next: token ? `Set TASKADE_TOKEN in the environment where Codex runs. ${next}` : next });
}

// VS Code without --project: its own command adds the server to the user profile.
/** @param {Context} ctx */
async function plugVsCodeUser(ctx) {
  const { io, out, note, fail, run, url, token } = ctx;
  const entry = { name: SERVER_NAME, ...expectedEntry("vscode", url, token) };
  const args = ["--add-mcp", JSON.stringify(entry)];

  out("VS Code adds the server to your user profile with its own command:");
  out(`  ${commandLine(io, "code", args)}`);
  const warning = token ? tokenWarning(ctx, "your VS Code user profile", false, "the profile") : undefined;
  note({ commands: [commandLine(io, "code", args)], warning });

  const bin = which(io, "code");
  if (!bin) {
    const code = commandMissing(
      ctx,
      "code",
      "Add the code command to your PATH (https://code.visualstudio.com/docs/configure/command-line), " +
        "or add --project to write .vscode/mcp.json in this folder.",
      "Add the code command to your PATH: https://code.visualstudio.com/docs/configure/command-line",
    );
    out(`Or write .vscode/mcp.json in this folder: ${RUN} plug vscode --project`);
    return code;
  }
  if (ctx.mode === "print") return ctx.preview();
  if (!(await confirm(ctx, "Run this command?"))) return 0;
  const added = await run(bin, args);
  if (added.code !== 0) return fail("client_command_failed", `code --add-mcp failed (${added.error || `exit code ${added.code}`}).`, commandFailed);
  const next = token
    ? "Open VS Code and use the Taskade tools in Copilot Chat agent mode."
    : "In VS Code, run MCP: List Servers, start taskade, and sign in when VS Code asks.";
  out(`Done. ${next}`);
  return ctx.applied({ next });
}

// The link that opens the "Add custom connector" form of Claude with the server URL filled in:
// https://claude.com/docs/connectors/building/directory-vs-custom#custom-connector-install-link
// For an owner of an organization, Claude redirects this link to the same form in the organization settings.
/** @param {string} url */
function claudeConnectorLink(url) {
  const query = new URLSearchParams({ modal: "add-custom-connector", connectorName: "Taskade", connectorUrl: url });
  return `https://claude.ai/customize/connectors?${query}`;
}

// Claude Desktop keeps a remote server as a connector in the Claude account.
// No supported file entry adds a remote server with sign-in, so the CLI gives
// a link to the form and the steps for the app, and copies the link.
/** @param {Context} ctx */
async function plugClaudeDesktop(ctx) {
  const { io, opts, out, note, end, fail, url, mode, client } = ctx;
  if (opts.project) {
    return fail("not_supported", "Claude Desktop has no project file.", { next: "Run the command without --project." });
  }
  // redact does not find "Bearer <secret>" after the encoding, so mask the URL first. The clipboard gets the full link.
  const link = claudeConnectorLink(redact(url));
  // Each step is a list of sentences. On the terminal, each sentence has its own line.
  const steps = [
    ["In Claude Desktop, open Customize, then Connectors.", "Older versions: Settings, then Connectors."],
    [
      'Click "+ Add", then "Add custom connector".',
      `Type Taskade as the name and paste ${url} as the URL.`,
      'Keep the default sign-in settings and click "Continue" until you can click "Add".',
    ],
    ["Click Connect, sign in to Taskade, and allow access."],
  ];
  // The reason comes first, so that the user knows why the CLI gives steps and changes nothing.
  out("Claude keeps connectors in your Claude account, not in a file on this machine.");
  out("This CLI cannot add one for you.");
  out("Open this link in a browser:");
  out(`  ${link}`);
  out("Use the Claude account that you use in Claude Desktop.");
  out('The link opens the "Add custom connector" form with the Taskade URL filled in.');
  out("The link adds nothing by itself.");
  out('Check the form and click "Continue" until you can click "Add".');
  out("Then click Connect, sign in to Taskade, and allow access.");
  out("In an organization, an owner adds the connector for the whole organization.");
  out("If Claude says that a connector with this URL already exists, use that one.");
  out("If the link does not open the form, do these 3 steps:");
  steps.forEach((lines, i) => out(`  ${i + 1}. ${lines.join("\n     ")}`));
  note({ link, steps: steps.map((lines) => lines.join(" ")) });
  if (mode === "print") return end("manual", { firstPrompt: FIRST_PROMPT });
  const tool = await copyToClipboard(io, claudeConnectorLink(url));
  if (tool) {
    out(`Copied the link to the clipboard (${tool}).`);
    out("For the 3 steps, copy the URL from step 2.");
  } else {
    out("No clipboard command found. Copy the link above.");
  }
  firstSteps(out, client);
  return end("manual", { copied: Boolean(tool), firstPrompt: FIRST_PROMPT });
}

// A client that reads a JSON file: merge one entry and keep everything else.
/**
 * @param {Context} ctx
 * @param {{ file: string, key: string, next: string[] }} place
 */
async function plugJsonFile(ctx, { file, key, next }) {
  const { io, opts, out, errorLine, note, end, fail, url, token, client, mode } = ctx;
  const entry = expectedEntry(client.id, url, token);
  const shown = tildify(io, file);
  const block = { [key]: { [SERVER_NAME]: entry } };
  const blockText = JSON.stringify(block, null, 2);
  const config = readConfig(file, key);

  out(`${client.name} reads ${shown}.`);
  note({ file: resolve(io.cwd, file) });
  if (config.error) {
    const code = fail("config_unreadable", `${shown}: ${config.error}. Nothing changed.`, {
      block,
      next: token ? "Fix the file, then run plug again." : "Fix the file, or add the block to it by hand.",
    });
    if (config.syntax) errorLine(JSON_RULE);
    errorLine("Fix the file, or add this entry by hand:");
    errorLine(blockText);
    return code;
  }
  const existing = config.data[key]?.[SERVER_NAME];
  // Grok Build (formerly Cursor) reads a remote entry with or without "type": "http".
  const equal = deepEqual(existing, entry) || (client.id === "cursor" && deepEqual(existing, { type: "http", ...entry }));
  if (existing && equal) {
    out("The file already has this taskade entry. Already connected. Nothing changed.");
    if (token) return end("already_connected", { next: sentence(next.join(" ")) });
    out(signInAgain(next.join("\n")));
    return end("already_connected", { next: signInAgain(next.join(" ")) });
  }
  const warning = token ? tokenWarning(ctx, shown, opts.project) : undefined;
  note({ block, warning });
  if (existing) note({ replaces: true });

  if (mode === "print") {
    if (existing) {
      out("The file has a different taskade entry:");
      out(show(existing));
      out("Replace it with this entry:");
    } else {
      out(config.exists ? "Add this entry to the file:" : "Create the file with this content:");
    }
    out(blockText);
    if (token) {
      out("The block shows only the start of your token.");
      out("Write the file with --yes to put the full token in it.");
    }
    // The step comes after the change, and the last line gives the command that makes the change.
    out(next.join("\n").replace("Next: ", "After the change: "));
    return ctx.preview();
  }

  const text = mergedText(config, key, SERVER_NAME, entry);
  if (existing) {
    out("The file has a different taskade entry.");
    out("The - lines show it and the + lines show the new entry.");
  }
  out(config.exists ? "The change:" : "The new file:");
  const diff = lineDiff(config.exists ? config.text : "", text);
  out(diff.split("\n").map(decodeToken).join("\n"));
  if (!(await confirm(ctx, `Write ${shown}?`))) return 0;

  let backup;
  try {
    backup = writeConfig(file, text, { newMode: token ? 0o600 : 0o644 });
  } catch (err) {
    return fail("write_failed", `Cannot write ${shown}: ${err.message}. Nothing changed.`, {
      next: "Make sure that you can write the file and its folder. Then run the same command again.",
    });
  }
  out(`Wrote ${shown}.`);
  if (backup) out(`Backup: ${tildify(io, backup)}`);
  out(next.join("\n"));
  return ctx.applied({ backup: backup ? resolve(io.cwd, backup) : undefined, next: sentence(next) });
}
