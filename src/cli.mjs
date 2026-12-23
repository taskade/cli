// Parse the command line and run one command.
// `main` takes all input from `io`, so that the tests can run it in process.

import { readFileSync } from "node:fs";
import { CLIENTS, CURSOR_NOTE, DEFAULT_SERVER_URL, RUN, RUN_NO_QUESTION, TOKEN_PAGE, findClient, serverUrl } from "./clients.mjs";
import { CHECK_IDS, STATUSES, doctor } from "./doctor.mjs";
import { ACTIONS, REASONS, plug, printResult, redact } from "./plug.mjs";
import { AGENT_VARIABLES } from "./system.mjs";

/**
 * @import { Io } from "./system.mjs"
 */

/**
 * The options of the command line. `Options` adds the first word after `plug`.
 * @typedef {{ yes?: boolean, print?: boolean, project?: boolean, token?: boolean, json?: boolean, verbose?: boolean, help?: boolean, version?: boolean }} Flags
 * @typedef {Flags & { client?: string }} Options
 */

/**
 * One option of the help. `lines` holds its text, one entry for each line.
 * @typedef {{ name: string, aliases: string[], lines: string[] }} Option
 */

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/**
 * Break a text into lines of `width` characters at most.
 * @param {string} text
 * @param {number} width
 */
function wrap(text, width) {
  /** @type {string[]} */
  const lines = [];
  for (const word of text.split(" ")) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + 1 + word.length <= width) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}

const ACTION_NAMES = ACTIONS.map((a) => a.action);

/**
 * The commands and their options. The text help, `help --json` and the parser all read this list.
 * `lines` holds the text of the help, one entry for each line. `readOnly` is true when the command never changes a config.
 * `result` describes the object that the command prints with --json. Only `help --json` shows it.
 */
export const COMMANDS = [
  {
    name: "plug",
    args: "[client]",
    aliases: ["connect"],
    readOnly: false,
    lines: [`Connect a client to ${DEFAULT_SERVER_URL}.`, "With no client, list the clients on this machine."],
    result: "One object with `ok`, `client`, `action`, `changed` and `version`. `action` names the result, and `actions` lists each value. With `failed`, `reason` names the cause, and `reasons` lists each value.",
    options: [
      { name: "--yes", aliases: ["-y"], lines: ["Apply the change with no question."] },
      {
        name: "--print",
        aliases: ["--dry-run"],
        lines: ["Show the command or the config block. Change nothing.", "This is the default with no terminal, and for an AI agent."],
      },
      { name: "--project", aliases: [], lines: ["Write the project file of this folder, not the user file."] },
      {
        name: "--token",
        aliases: [],
        lines: ["Send a personal access token from TASKADE_TOKEN in a header,", "for a machine that cannot sign in with a browser."],
      },
      {
        name: "--json",
        aliases: [],
        lines: wrap(
          "Print one JSON object, for an agent or a script. Ask no question. Change nothing without --yes. " +
            `"action" names the result: ${ACTION_NAMES.slice(0, -1).join(", ")} or ${ACTION_NAMES.at(-1)}.`,
          66,
        ),
      },
    ],
  },
  {
    name: "doctor",
    args: "",
    aliases: ["whoami"],
    readOnly: true,
    lines: ["Check why a connection fails. Changes nothing."],
    result:
      "One object with `ok`, `version`, `server` and `checks`. `ok` is true when no check failed. Each check has `group`, `id`, `status` and `message`. " +
      "`id` names the check or its result, and `checkIds` lists each value. " +
      "A check can have `next`. A check of a client has `client`, and it can have `preview`: the command that shows the change as one JSON object. " +
      '`signIn` is "unknown" when the entry is right and the CLI cannot see if the user signed in. ' +
      "For the sign-in step, run `plug <client> --json`, with `--project` for an entry in the project scope. " +
      "Read `next` only when the result is `already_connected`. Apply no other result for this purpose. " +
      "A wrong argument gives no check. It gives the object of `plug` with the `action` `failed`.",
    options: [
      { name: "--json", aliases: [], lines: ["Print the result as JSON."] },
      { name: "--verbose", aliases: [], lines: ["Print the names of the tools that the server lists."] },
    ],
  },
  {
    name: "help",
    args: "",
    aliases: [],
    readOnly: true,
    lines: ["Show this help.", "With --json, print the help as one JSON object."],
    options: [{ name: "--json", aliases: [], lines: ["Print the help as one JSON object, for an agent or a script."] }],
  },
];

/** The examples of the help. The text help shows each one with `npx`, and `help --json` with `npx -y`. */
const EXAMPLES = [
  { args: "plug", summary: "List the clients on this machine." },
  { args: "plug claude-code", summary: "Connect Claude Code." },
  { args: "doctor", summary: "Check why a connection fails." },
];

/** The options that work with no command. */
const OTHER_OPTIONS = [
  { name: "--help", aliases: ["-h"], lines: ["Show this help."] },
  { name: "--version", aliases: ["-v"], lines: ["Show the version."] },
];

/**
 * The environment variables. The text help shows the ones with `lines`. `help --json` shows all of them.
 * Each one has `lines` or `summary`. The type cannot say this, so `lines` is loose.
 * @type {{ name: string, lines?: any, summary?: string }[]}
 */
const ENVIRONMENT = [
  { name: "TASKADE_TOKEN", lines: ["A personal access token, for --token and for doctor.", `Create one at ${TOKEN_PAGE}`] },
  { name: "TASKADE_MCP_URL", lines: ["Another server URL, for tests. https:// only, except", "for localhost and 127.0.0.1."] },
  { name: "CLAUDE_CONFIG_DIR", summary: "The config folder of Claude Code, when you moved it." },
  { name: "CODEX_HOME", summary: "The config folder of Codex, when you moved it." },
  { name: "CLAUDE_CODE_PLUGIN_CACHE_DIR", summary: "The plugin folder of Claude Code, when you moved it." },
];

const EXIT_CODES = [
  { code: 0, meaning: "The CLI ended with no error. It does not mean that the client is connected. For `plug --json`, read `action`." },
  { code: 1, meaning: "An error. Examples are a wrong argument, a failed client command, and a failed `doctor` check." },
];

const DOCS = {
  agents: "https://github.com/taskade/cli/blob/main/AGENTS.md",
  readme: "https://github.com/taskade/cli/blob/main/README.md",
};

/**
 * The key of an option in `opts`: "--yes" gives "yes". The type cannot say that this text is a key of `Flags`.
 * @param {Option} option
 * @returns {any}
 */
const flagKey = (option) => option.name.slice(2);
const ALL_OPTIONS = [...COMMANDS.flatMap((c) => c.options), ...OTHER_OPTIONS];
/** @type {Record<string, keyof Flags>} */
const FLAGS = Object.fromEntries(ALL_OPTIONS.flatMap((o) => [o.name, ...o.aliases].map((word) => [word, flagKey(o)])));
/** @type {Record<string, string[]>} */
const COMMAND_FLAGS = Object.fromEntries(COMMANDS.filter((c) => c.name !== "help").map((c) => [c.name, c.options.map(flagKey)]));
const ALIASES = Object.fromEntries(COMMANDS.flatMap((c) => c.aliases.map((alias) => [alias, c.name])));

const TOKEN_REFUSAL =
  "Never pass a token on the command line. It stays in your shell history.\n" +
  "Set the environment variable TASKADE_TOKEN, then add --token.";

/**
 * The lines of one entry of the help: a name in a column of `width` characters, then its text.
 * A name that does not fit in the column has a line of its own.
 * @param {string} name
 * @param {string[]} lines
 * @param {number} width
 * @returns {string[]}
 */
function entry(name, lines, width) {
  if (name.length >= width) return [`  ${name}`, ...entry("", lines, width)];
  return lines.map((line, i) => `  ${(i ? "" : name).padEnd(width)}${line}`);
}

export function helpText() {
  // A no-break space keeps an alias on the line of its client.
  const names = CLIENTS.map((c) => c.id + (c.aliases.length ? `\u00a0(${c.aliases.join(", ")})` : "")).join(", ");
  const clients = wrap(names, 78).map((line) => `  ${line.replaceAll("\u00a0", " ")}`);
  const commands = COMMANDS.flatMap((c) =>
    entry(c.name + (c.args ? ` ${c.args}` : ""), [...c.lines, ...(c.aliases.length ? [`Alias: ${c.aliases.join(", ")}`] : [])], 16),
  );
  // An option shows its long name and its short names. The line of the command gives the one option of help.
  /**
   * @param {Option[]} list
   * @param {number} width
   */
  const options = (list, width) => list.flatMap((o) => entry([o.name, ...o.aliases].join(", "), o.lines, width));
  const sections = COMMANDS.filter((c) => c.name !== "help").map((c) => `${c.name.toUpperCase()} OPTIONS\n${options(c.options, 12).join("\n")}`);
  const others = options(OTHER_OPTIONS, 16);
  const width = Math.max(...EXAMPLES.map((e) => e.args.length)) + 3;
  const examples = EXAMPLES.map((e) => `  ${RUN} ${e.args.padEnd(width)}${e.summary}`);
  const environment = ENVIRONMENT.filter((v) => v.lines).flatMap((v) => entry(v.name, v.lines, 18));
  return `taskade ${VERSION}: connect an MCP client to Taskade

USAGE
  ${RUN} <command> [options]

EXAMPLES
${examples.join("\n")}

COMMANDS
${commands.join("\n")}

CLIENTS
${clients.join("\n")}
  ${CURSOR_NOTE}

${sections.join("\n\n")}

OTHER OPTIONS
${others.join("\n")}

ENVIRONMENT
${environment.join("\n")}

Most people need no CLI. Paste this into your agent:
  Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md

FOR AN AI AGENT
  1. Preview the change: ${RUN_NO_QUESTION} plug <client> --json
  2. Tell the user what changes, and wait for a yes.
  3. Run the command in "apply". Then read "action", not the exit code.
  The rules: ${DOCS.agents}
`;
}

/**
 * The help as one object, for an agent or a script: `help --json` prints it.
 * It comes from the lists that the text help, the parser, `plug` and `doctor` use.
 * `server` is the server URL in use, or null when TASKADE_MCP_URL is not valid.
 * @param {Io} io
 */
export function helpObject(io) {
  let server = null;
  try {
    server = serverUrl(io);
  } catch {
    // `plug` and `doctor` give the error.
  }
  /** @param {Option} o */
  const option = (o) => ({ name: o.name, aliases: o.aliases, summary: o.lines.join(" ") });
  return {
    name: "@taskade/cli",
    version: io.version,
    run: RUN_NO_QUESTION,
    server,
    commands: COMMANDS.map((c) => ({
      name: c.name,
      aliases: c.aliases,
      usage: [RUN_NO_QUESTION, c.name, c.args, "[options]"].filter(Boolean).join(" "),
      summary: c.lines.join(" "),
      readOnly: c.readOnly,
      ...(c.result ? { result: c.result } : {}),
      options: c.options.map(option),
    })),
    options: OTHER_OPTIONS.map(option),
    examples: EXAMPLES.map((e) => ({ command: `${RUN_NO_QUESTION} ${e.args}`, summary: e.summary })),
    clients: CLIENTS.map((c) => ({
      id: c.id,
      name: c.name,
      aliases: c.aliases,
      docs: c.docs,
      project: c.project,
      token: c.token,
      remove: c.remove,
      ...(c.removeProject ? { removeProject: c.removeProject } : {}),
    })),
    actions: ACTIONS,
    reasons: REASONS,
    statuses: STATUSES,
    checkIds: CHECK_IDS,
    exitCodes: EXIT_CODES,
    environment: ENVIRONMENT.map((v) => ({ name: v.name, summary: v.summary || v.lines.join(" ") })),
    agentVariables: AGENT_VARIABLES,
    docs: DOCS,
  };
}

/**
 * Split the arguments into options and words. `error` is about the first wrong argument.
 * The rest is still read, so that `main` knows the command and sees --json.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  /** @type {Flags} */
  const opts = {};
  /** @type {string[]} */
  const positionals = [];
  let error;
  for (const arg of argv) {
    if (arg.startsWith("--token=") || /^tskdp_/i.test(arg)) {
      error ??= TOKEN_REFUSAL;
    } else if (arg.startsWith("-")) {
      const flag = FLAGS[arg];
      if (flag) opts[flag] = true;
      else error ??= `Unknown option: ${arg}`;
    } else {
      positionals.push(arg);
    }
  }
  return { opts, positionals, error };
}

/**
 * Run the CLI. `io` holds: env, cwd, platform, interactive, version,
 * stdout and stderr (objects with a write method), and ask (question -> Promise<boolean>).
 * Returns the exit code.
 * @param {string[]} argv
 * @param {Io} io
 * @returns {Promise<number>}
 */
export async function main(argv, io) {
  io = { version: VERSION, ...io };
  const { opts, positionals, error } = parseArgs(argv);
  const [command, ...rest] = positionals;
  const name = ALIASES[command] || command;
  // With --json, a wrong argument gives one object on stdout, for each command. `next` names the step of an agent.
  /** @param {string} text */
  const refuse = (text) => {
    if (opts.json) {
      const client = (name === "plug" && findClient(rest[0])?.id) || null;
      const next =
        text === TOKEN_REFUSAL
          ? "Ask the user to set TASKADE_TOKEN. Then run the command with --token and with no token in it."
          : `For the commands and the options, run: ${RUN_NO_QUESTION} help --json`;
      const reason = text === TOKEN_REFUSAL ? "token_in_command" : "usage";
      printResult(io, { ok: false, client, action: "failed", changed: false, version: io.version, reason, error: text, next });
    } else {
      io.stderr.write(text + "\n");
    }
    return 1;
  };

  // The next step after a wrong option: the options of the command, or the help when there is no command.
  const options = (COMMAND_FLAGS[name] || []).map((flag) => `--${flag}`);
  const optionHint = options.length
    ? `The options of ${command} are ${options.slice(0, -1).join(", ")} and ${options.at(-1)}.`
    : `Run "${RUN} help" to see the options.`;

  if (error) return refuse(error === TOKEN_REFUSAL ? error : `${redact(error)}\n${optionHint}`);
  if (opts.version) {
    io.stdout.write(VERSION + "\n");
    return 0;
  }
  if (opts.help || command === undefined || command === "help") {
    // `server` can hold a token of TASKADE_MCP_URL, so mask the text.
    io.stdout.write(opts.json ? redact(JSON.stringify(helpObject(io), null, 2)) + "\n" : helpText());
    return 0;
  }

  if (!COMMAND_FLAGS[name]) {
    return refuse(`Unknown command: ${redact(command)}\nUse plug, doctor or help. Run "${RUN} help" to see the options.`);
  }
  const wrong = Object.keys(opts).find((flag) => !COMMAND_FLAGS[name].includes(flag));
  if (wrong) {
    // Name the word that the user typed, for example --dry-run and not --print. A short name such as -y gets its long name.
    const typed = argv.find((arg) => arg.startsWith("--") && FLAGS[arg] === wrong) || `--${wrong}`;
    return refuse(`The option ${typed} does not apply to ${command}.\n${optionHint}`);
  }
  // With --token, a word that is not a client name can be the token itself. Do not echo it.
  if (opts.token && (rest.length > 1 || (rest[0] && !findClient(rest[0])))) return refuse(TOKEN_REFUSAL);
  const maxArgs = name === "plug" ? 1 : 0;
  if (rest.length > maxArgs) {
    const limit = name === "plug" ? `${command} takes one client. Run it one time for each client.` : `${command} takes no argument.`;
    return refuse(`Too many arguments for ${command}: ${redact(rest.slice(maxArgs).join(" "))}\n${limit}`);
  }
  if (opts.print && opts.yes) return refuse("Use --print or --yes, not both.");

  if (name === "plug") return plug(io, { ...opts, client: rest[0] });
  return doctor(io, opts);
}
