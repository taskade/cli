// Parse the command line and run one command.
// `main` takes all input from `io`, so that the tests can run it in process.

import { readFileSync } from "node:fs";
import { CLIENTS, CURSOR_NOTE, DEFAULT_SERVER_URL, RUN, findClient } from "./clients.mjs";
import { doctor } from "./doctor.mjs";
import { plug, printResult, redact } from "./plug.mjs";

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const FLAGS = {
  "--yes": "yes",
  "-y": "yes",
  "--print": "print",
  "--project": "project",
  "--token": "token",
  "--json": "json",
  "--verbose": "verbose",
  "--help": "help",
  "-h": "help",
  "--version": "version",
  "-v": "version",
};

const COMMAND_FLAGS = {
  plug: ["yes", "print", "project", "token", "json"],
  doctor: ["json", "verbose"],
};

const TOKEN_REFUSAL =
  "Never pass a token on the command line. It stays in your shell history.\n" +
  "Set the environment variable TASKADE_TOKEN, then add --token.";

export function helpText() {
  const clients = CLIENTS.map((c) => c.id + (c.aliases.length ? ` (${c.aliases.join(", ")})` : "")).join(", ");
  return `taskade ${VERSION}: connect an MCP client to Taskade

USAGE
  ${RUN} <command> [options]

EXAMPLES
  ${RUN} plug               List the clients on this machine.
  ${RUN} plug claude-code   Connect Claude Code.
  ${RUN} doctor             Check why a connection fails.

COMMANDS
  plug [client]   Connect a client to ${DEFAULT_SERVER_URL}.
                  With no client, list the clients on this machine.
                  Alias: connect
  doctor          Check why a connection fails. Changes nothing.
                  Alias: whoami
  help            Show this help.

CLIENTS
  ${clients}
  ${CURSOR_NOTE}

PLUG OPTIONS
  --yes, -y   Apply the change with no question.
  --print     Show the command or the config block. Change nothing.
              This is the default when the CLI does not run in a terminal.
  --project   Write the project file of this folder, not the user file.
  --token     Send a personal access token from TASKADE_TOKEN in a header,
              for a machine that cannot sign in with a browser.
  --json      Print one JSON object, for an agent or a script. Ask no question.
              Change nothing without --yes. "action" names the result: listed,
              preview, applied, already_connected, command_missing, manual or
              failed.

DOCTOR OPTIONS
  --json      Print the result as JSON.
  --verbose   Print the names of the tools that the server lists.

OTHER OPTIONS
  --help, -h      Show this help.
  --version, -v   Show the version.

ENVIRONMENT
  TASKADE_TOKEN     A personal access token, for --token and for doctor.
                    Create one at https://www.taskade.com/settings/api
  TASKADE_MCP_URL   Another server URL, for tests. https:// only, except
                    for localhost and 127.0.0.1.

Most people need no CLI. Paste this into your agent:
  Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md
`;
}

/**
 * Split the arguments into options and words. `error` is about the first wrong argument.
 * The rest is still read, so that `main` knows the command and sees --json.
 */
export function parseArgs(argv) {
  const opts = {};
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
 */
export async function main(argv, io) {
  io = { version: VERSION, ...io };
  const { opts, positionals, error } = parseArgs(argv);
  const [command, ...rest] = positionals;
  const name = { connect: "plug", whoami: "doctor" }[command] || command;
  // `plug --json` gives one object on stdout for a wrong argument too.
  const refuse = (text) => {
    if (name === "plug" && opts.json) {
      const client = findClient(rest[0])?.id ?? null;
      printResult(io, { ok: false, client, action: "failed", changed: false, error: text });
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
    io.stdout.write(helpText());
    return 0;
  }

  if (!COMMAND_FLAGS[name]) {
    return refuse(`Unknown command: ${redact(command)}\nUse plug, doctor or help. Run "${RUN} help" to see the options.`);
  }
  const wrong = Object.keys(opts).find((flag) => !COMMAND_FLAGS[name].includes(flag));
  if (wrong) return refuse(`The option --${wrong} does not apply to ${command}.\n${optionHint}`);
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
