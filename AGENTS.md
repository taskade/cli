# AGENTS.md

`@taskade/cli` connects an MCP client to the hosted Taskade MCP server (`https://www.taskade.com/mcp`) and checks the connection. The commands are `plug`, `doctor` and `help`. The CLI reads and writes no Taskade data, and it calls no REST API.

## Pick the path

| The user wants | Use |
| --- | --- |
| An agent that sets itself up | The prompt `Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md` |
| The Taskade skills in an agent | The plugin in [taskade/skills](https://github.com/taskade/skills), which includes the server, or `npx skills add taskade/skills`, which adds only the skills |
| One MCP client connected from a terminal | `npx -y @taskade/cli plug <client>` |
| The reason why a connection fails | `npx -y @taskade/cli doctor` |

The clients are `claude-code` (alias `claude`), `codex`, `cursor`, `vscode` (alias `code`) and `claude-desktop`. The client `cursor` is Grok Build (formerly Cursor). The name of the argument and the config paths did not change.

## Rules for an agent that runs this CLI

- Write `npx -y @taskade/cli`. Without `-y`, `npx` can ask a question before it downloads the CLI, and wait for the answer.
- Run `plug <client> --json` first. It prints one JSON object, asks no question and changes nothing. Without `--json`, `--print` or `--yes`, `plug <client>` can ask a question in a terminal and wait.
- Tell the user what changes: `commands` or `block`, and `replaces`. Only after the user agrees, run the command in `apply`. It adds `--yes`, which asks no question.
- When `replaces` is true, the change removes a different `taskade` entry. The object does not show that entry, because it can hold a secret. Tell the user to look at it in `file` first.
- When `plug codex --yes` adds the server without `--token`, it also starts the browser sign-in and waits for the user.
- `plug` starts no sign-in for `claude-code`, `cursor` and `vscode`. After the change, give the `next` step to the user. Without `--token`, it tells the user how to sign in.
- `plug claude-desktop` cannot add the server. Give the `link` to the user. If it does not open the form, give the `steps`. In an organization, an owner adds the connector for the whole organization.
- The sign-in opens in the browser of the user and needs no token. For a machine with no browser, ask the user to set `TASKADE_TOKEN`, then add `--token`.
- Never put a token on the command line. The CLI refuses it.
- Never print, log or commit a config file that holds a token. Without `--json`, do not copy the output of `plug` to a log or an issue. It can show an old `taskade` entry, the lines near the change and the output of a client command, and these can hold secrets. With `--json`, the object shows none of them, and stderr holds the output of a client command. Only the `error` about invalid JSON can quote a few characters of the file.
- `plug` and `doctor` see a Taskade plugin that the user installed in Claude Code or Codex. They do not see a plugin of another client, a plugin from a claude.ai account, or a plugin that an organization turns on. When a client has such a plugin, do not run `plug` for that client.
- Read the result of `doctor --json`: `{ ok, server, checks }`. Each check has a `group`, a `status` (`ok`, `fail` or `skip`) and a `message`. It has a `next` when the CLI knows the next step.
- Exit code 0 means that the CLI ended with no error. It does not mean that the client is connected. For `plug --json`, read `action`.
- Exit code 1 means an error. Examples are a wrong argument, a failed client command, and a failed `doctor` check.
- The hosted server works on every Taskade plan, Free included. On a Free workspace, the account of the user needs a verified email address.
- Do not invent commands, options or clients. Run `npx -y @taskade/cli help` for the full list.

## Read the result of `plug --json`

The object is the only text on stdout. The output of a client command goes to stderr. Each object has `ok`, `client`, `action` and `changed`.

| `action` | What happened | What to do | Exit code |
| --- | --- | --- | --- |
| `listed` | You gave no client name. | Pick a client from `clients` where `found` is true. | 0 |
| `preview` | Nothing changed. | Ask the user, then run `apply`. | 0 |
| `applied` | The client has the server. | Tell the user the `next` step, then offer `firstPrompt`. | 0 |
| `already_connected` | The client had an equal entry, or a plugin gives the server. | When the tools do not show, tell the user the `next` step. | 0 |
| `command_missing` | The command of the client is not on PATH. | Tell the user the `next` step. After that step, ask the user, then run `apply`. | 0 |
| `manual` | Only the user can add the server. | Give the `link`. If it does not open the form, give the `steps`. Then offer `firstPrompt`. | 0 |
| `failed` | `error` tells you why. | When `changed` is true, a part of the change is in place. Do the `next` step when there is one. | 1 |

- Use `action`, `changed` and the keys in code. The text in `error`, `next`, `steps` and `warning` can change in a later version.
- `file` and `backup` are absolute paths. The mask can cut a path in the other texts, so take a path only from these two keys.
- `plugin` is the id of the plugin that gives the server. The object then has no `file`, because the config file holds no entry.
- With `--token`, `commands` and `block` show only the start of the token. Run `apply`, and do not copy them.

## Work on this repository

- `bin/cli.mjs` starts the CLI. `src/cli.mjs` parses the arguments. `src/plug.mjs` and `src/doctor.mjs` hold the two main commands.
- Add no dependency. Use only built-in modules that exist in Node.js 18.
- In `src/`, read the environment from `io.env` with `getEnv`, never from `process.env`. The tests put a temporary HOME and PATH there.
- When a client has its own command, use it: `claude mcp add`, `codex mcp add`, `code --add-mcp`. Edit a config file only when the client documents no command for that file.
- Write a JSON config file only through `src/config-file.mjs`. It keeps every other key and server, keeps the file mode, writes a backup first, and renames a temp file over the old file. Never overwrite a file that holds invalid JSON.
- In `src/plug.mjs`, two checks come before each change to a client config. Return `ctx.preview()` when `ctx.mode` is `"print"`. Then call `confirm`, which needs `--yes` or a "y" in the terminal. Without `--yes`, the mode is `"print"` when there is no terminal, and always with `--json`.
- In `src/plug.mjs`, write each line with `out`, `errorLine` or `fail`. They send the text through `redact`, which masks tokens. With `--json`, they write nothing, and `printResult` writes the object. It sends each string through `redact`, except the paths in `file` and `backup`. In these two, it masks only a complete token, because a program opens the path.
- In `src/plug.mjs`, `end`, `ctx.applied`, `ctx.preview` and `fail` set the `action` of the result. Each path must end in one of them, except a declined question, because `--json` never asks. When a step changes something and a later step can fail, set `changed` with `note` directly after that step. Never rename an `action` or a key. A new `action` needs a row in `README.md` and in this file.
- In `src/plug.mjs`, run a client command with `ctx.run`. With `--token`, it sends the output of the command through `redact`. With `--json`, it sends the output to stderr.
- In `src/doctor.mjs`, a check calls `add` and prints nothing. `doctor` changes nothing on the machine and starts no client command. Send each request with `request`, which adds the `User-Agent` header and the time limit.
- `pluginServers` in `src/clients.mjs` reads the plugins of a client from its files. Do not use `claude plugin list` for this, because it can write to the config of Claude Code.
- Set `redirect: "manual"` on each request that carries the token, so that the token goes only to the server URL.
- `isWrongAddress` in `src/doctor.mjs` compares the URL of each `taskade` entry with the server URL. Never send a request to the URL in a client config. That address can be wrong, and the entry can hold a token.
- Add a test for each new code path. Use `sandbox`, `fakeCommand` and `fakeMcpServer` from `test/helpers.mjs`. `npm test` runs only the files that the `test` script in `package.json` names.
- Do a manual run in a temporary folder. Set `HOME` (`USERPROFILE` on Windows) and `PATH` to temporary folders too, remove `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_PLUGIN_CACHE_DIR` and `CODEX_HOME` from the environment, and start Node.js with its full path. `plug --yes` changes the real config of a client, and `--project` writes into the current folder.
- The npm package holds `bin/`, `src/`, `package.json`, `README.md` and `LICENSE`. This file stays in the repository.

To add a client:

1. In `src/clients.mjs`, add the client to `CLIENTS`, with a link to its public MCP documentation. The help and the client list come from this array.
2. In the same file, add its entry format to `expectedEntry` and its config files to `clientEntries`. `plug` uses the entry, and `doctor` reads the files. Make sure that `checkClient` in `src/doctor.mjs` knows the URL key and the token key of the entry.
3. In `src/plug.mjs`, add a `case` to the `switch` in `connect`. Call `plugJsonFile` for a JSON file, or write a function like `plugCodex` for a client command.
4. Add tests, and name the client in `README.md`, `AGENTS.md`, `llms.txt`, `context7.json` and `package.json`.
