# AGENTS.md

`@taskade/cli` connects an MCP client to the hosted Taskade MCP server (`https://www.taskade.com/mcp`) and checks the connection. The commands are `plug`, `doctor` and `help`. The CLI reads and writes no Taskade data, and it calls no REST API.

## Pick the path

| The user wants | Use |
| --- | --- |
| An agent that sets itself up | The prompt `Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md` |
| The Taskade skills in an agent | The plugin in [taskade/skills](https://github.com/taskade/skills), which includes the server, or `npx skills add taskade/skills`, which adds only the skills |
| One MCP client connected from a terminal | `npx -y @taskade/cli plug <client>` |
| The reason why a connection fails | `npx -y @taskade/cli doctor` |
| The state of each client on the machine | `npx -y @taskade/cli doctor --json` |
| The Taskade server removed from a client | The step in "Remove the server" below. The CLI removes nothing. |
| The commands, the options and the clients as data | `npx -y @taskade/cli help --json` |

The clients are `claude-code` (alias `claude`), `codex`, `cursor` (alias `grok-build`), `vscode` (alias `code`) and `claude-desktop`. Each output names a client by its id. The client `cursor` is Grok Build (formerly Cursor). The name of the argument and the config paths did not change.

## Rules for an agent that runs this CLI

- Write `npx -y @taskade/cli`. Without `-y`, `npx` can ask a question before it downloads the CLI, and wait for the answer.
- Run `plug <client> --json` first. It prints one JSON object, asks no question and changes nothing. Without `--json`, `--print` (or `--dry-run`) or `--yes`, `plug <client>` can ask a question in a terminal and wait. It asks no question when a variable of your agent is set, for example `CLAUDECODE` or `AI_AGENT`. `help --json` lists these variables in `agentVariables`.
- Tell the user what changes: `commands` or `block`, and `replaces`. Only after the user agrees, run the command in `apply`. It adds `--yes`, which asks no question.
- When `replaces` is true, the change removes a different `taskade` entry. The object does not show that entry, because it can hold a secret. Tell the user to look at it in `file` first.
- When `plug codex --yes` adds the server without `--token`, it also starts the browser sign-in and waits for the user.
- `plug` starts no sign-in for `claude-code`, `cursor` and `vscode`. After the change, give the `next` step to the user. Without `--token`, it tells the user how to sign in.
- `plug claude-desktop` cannot add the server. Give the `link` to the user. If it does not open the form, give the `steps`. In an organization, an owner adds the connector for the whole organization.
- The sign-in opens in the browser of the user and needs no token. For a machine with no browser, ask the user to set `TASKADE_TOKEN`, then add `--token`.
- Never put a token on the command line. The CLI refuses it.
- Never print, log or commit a config file that holds a token. Without `--json`, do not copy the output of `plug` to a log or an issue. It can show an old `taskade` entry, the lines near the change and the output of a client command, and these can hold secrets. With `--json`, the object shows none of them, and stderr holds the output of a client command. Only the `error` about invalid JSON can quote a few characters of the file.
- `plug` and `doctor` see a Taskade plugin that the user installed in Claude Code or Codex. They do not see a plugin of another client, a plugin from a claude.ai account, or a plugin that an organization turns on. When a client has such a plugin, do not run `plug` for that client.
- Read the result of `doctor --json`: `{ ok, version, server, checks }`. Each check has a `group`, an `id`, a `status` (`ok`, `fail` or `skip`) and a `message`. Act on `id` and `status`, not on `message`. It has a `next` when the CLI knows the next step.
- Exit code 0 means that the CLI ended with no error. It does not mean that the client is connected. For `plug --json`, read `action`.
- Exit code 1 means an error. Examples are a wrong argument, a failed client command, and a failed `doctor` check.
- The hosted server works on every Taskade plan, Free included. On a Free workspace, the account of the user needs a verified email address.
- Do not invent commands, options or clients. Run `npx -y @taskade/cli help --json` for the full list as one JSON object. Without `--json`, `help` prints text.
- The CLI has no command that removes a server. Do not try `unplug`, `remove` or `--remove`.

## Read the result of `plug --json`

The object is the only text on stdout. The output of a client command goes to stderr. Each object has `ok`, `client`, `action`, `changed` and `version`, the version of the CLI.

| `action` | What happened | What to do | Exit code |
| --- | --- | --- | --- |
| `listed` | You gave no client name. | Pick a client from `clients` where `found` is true. | 0 |
| `preview` | Nothing changed. `commands` or `block` is the change. | Tell the user the change. Ask the user, then run `apply`. | 0 |
| `applied` | The client has the server. | Tell the user the `next` step, then offer `firstPrompt`. `remove` tells how to remove the server. | 0 |
| `already_connected` | The client had an equal entry, or a plugin gives the server. | When the tools do not show, tell the user the `next` step. | 0 |
| `command_missing` | The command of the client is not on PATH. | Tell the user the `next` step. After that step, ask the user, then run `apply`. | 0 |
| `manual` | Only the user can add the server. | Give the `link`. If it does not open the form, give the `steps`. Then offer `firstPrompt`. | 0 |
| `failed` | `reason` names the cause, and `error` tells you why. | When `changed` is true, a part of the change is in place. Do the `next` step when there is one. | 1 |

With `failed`, `reason` names the cause. The exit code is 1.

| `reason` | Cause | What to do |
| --- | --- | --- |
| `usage` | The command line is wrong: a command, an option, the number of arguments, or `--print` with `--yes`. | Read `help --json`, then correct the command. |
| `token_in_command` | The command line holds a token. | Ask the user to set `TASKADE_TOKEN`. Then add `--token`, with no token in the command. |
| `unknown_client` | The CLI does not know the client. | Pick an `id` from `clients` of `plug --json`. |
| `not_supported` | The client does not take `--project` or `--token`. | Run the command without that option. |
| `server_url` | `TASKADE_MCP_URL` is not a URL that the CLI accepts. | Ask the user to unset it, or to set it to an `https://` URL. |
| `token_unusable` | `TASKADE_TOKEN` is not set, or it holds a space or a line break. | Ask the user to set it to the token only. Then run the same command again. |
| `config_unreadable` | The CLI cannot read the config file, or the file is not valid JSON. | Fix the `file` with the user, or add the `block` to it by hand. |
| `write_failed` | The CLI cannot write the config file. | Make sure that the user can write `file` and its folder. Then run the same command again. |
| `client_command_failed` | The command of the client did not start, or it ended with an error. | Read `error` and the output of the command on stderr. Correct the cause, then do the `next` step. |
| `sign_in_failed` | The client has the server, but the sign-in did not finish. | Tell the user to run the command in `next`. |
| `unexpected` | The CLI has an error that it does not expect. | Run the same command again. If it fails again, open an issue with `error` and `version`. |

- Use `action`, `reason`, `changed` and the keys in code. The text in `error`, `next`, `steps` and `warning` can change in a later version.
- `file` and `backup` are absolute paths. The mask can cut a path in the other texts, so take a path only from these two keys.
- `plugin` is the id of the plugin that gives the server. The object then has no `file`, because the config file holds no entry.
- With `--token`, `commands` and `block` show only the start of the token. Run `apply`, and do not copy them.
- Each `failed` result has `next`. When `--token` fails because `TASKADE_TOKEN` is not set, ask the user to set it.
- Before `plug <client> --token --yes`, run `doctor --json` with `TASKADE_TOKEN` set. The check of the group `token` tells you if the server accepts the token. `plug` does not test the token.
- The CLI cannot see if the user signed in. After `applied` and `already_connected`, the sign-in in `next` is still a step of the user.

## Read the result of `doctor --json`

The object is `{ ok, version, server, checks }`. `doctor` changes nothing, so run it without a question to the user.

- `ok` is true when no check has the status `fail`. It does not mean that a client is connected. Read the checks of the group `clients`.
- Each check of the group `clients` has `client`, the id of the client. Take the client from this key, not from `message`.
- `ok` for a client means that its `taskade` entry points at the server. The CLI cannot see if the user signed in. The check then has `signIn` with the value `"unknown"`. Tell the user that the client has the server, and that only the client shows the sign-in. Do not say that the client is connected.
- In `message`, the words `(user, sign-in)` give the scope of the entry and its kind of access. `sign-in` means that the client signs in with the browser. `token` means that the entry sends a token.
- `fail` for a client means a wrong address in the entry, or a config file that is not valid JSON.
- `skip` for a client means that the client is not on the machine, or that the CLI found no `taskade` entry. A `next` on a `skip` check is an offer. Act on it only when the user wants Taskade in that client.
- `preview` is the command for you: `npx -y @taskade/cli plug <client> --json`, with `--project` and `--token` when the entry needs them. It asks no question and changes nothing. Run it, then follow the table above.
- `next` holds a command or a sentence for a person. The command has no `-y` and no `--json`. When the check has a `preview`, run the `preview`.
- A failed check has no `preview` when `plug` alone cannot repair the state. Examples are an entry in the local scope of Claude Code, and a user file that is not valid JSON. Then do the `next` step first.
- For the sign-in step of a client that has the entry, run `plug <client> --json`. Add `--project` when `message` names the scope `project`, because `plug` reads the user scope by default.
- When that result is `already_connected`, `next` holds the sign-in step. With another result, do not apply it, because it adds a second entry. Tell the user to sign in in the client.
- For `vscode`, the CLI reads only `.vscode/mcp.json` of the current folder. It cannot read the user profile, also when the project file has an entry.
- For `claude-desktop`, the CLI cannot read the connectors. Ask the user to look in the app.
- With `--verbose` and a token that the server accepts, `tools` holds the names of the tools.
- With an option or an argument that `doctor` does not know, the object has no `checks`. It is the object of `plug --json` with the `action` `failed`, and the exit code is 1. Each other command gives the same object for a wrong argument with `--json`.

| `id` | `group` | `status` | Meaning |
| --- | --- | --- | --- |
| `node_version` | `machine` | `ok`, `fail` | The version of Node.js. |
| `server_url` | `server` | `fail` | `TASKADE_MCP_URL` is not a URL that the CLI accepts. |
| `server_unreachable` | `server`, `token` | `fail` | The CLI got no answer from the server. The network can be the cause. |
| `server_answer` | `server` | `ok`, `fail` | The answer of the server to a request with no sign-in. |
| `sign_in_metadata` | `server` | `ok`, `fail` | The sign-in metadata of the server. |
| `authorization_server` | `server` | `ok`, `fail` | The metadata of the authorization server. |
| `token_unusable` | `token` | `skip`, `fail` | `skip`: `TASKADE_TOKEN` is not set. `fail`: it holds a space or a line break. |
| `token_refused` | `token` | `fail` | The server does not accept the token. The user needs a new one. |
| `access_refused` | `token` | `fail` | The server accepts the token but gives no access or no tools. The email address or the plan can be the cause. |
| `token_check` | `token` | `ok`, `fail` | `ok`: the token works. `fail`: the server gave another error for a request with the token. |
| `client_not_found` | `clients` | `skip` | The client is not on this machine. |
| `entry_unknown` | `clients` | `skip` | The CLI cannot read the servers of this client. Ask the user to look in the client. |
| `config_unreadable` | `clients` | `fail` | The CLI cannot read a config file of the client, or the file is not valid JSON. |
| `wrong_address` | `clients` | `fail` | The `taskade` entry points at another address. |
| `entry_found` | `clients` | `ok` | The `taskade` entry points at the server, or the CLI does not judge it, for example a local server. The CLI cannot see if the user signed in. |
| `entry_missing` | `clients` | `skip` | The client is on this machine, and the CLI found no `taskade` entry. |

## Remove the server

The CLI removes nothing. Tell the user the step, or do it after the user agrees. `help --json` holds the same steps in `remove` and `removeProject` of each client, and the result of `applied` holds the step for its scope in `remove`.

| Client | Remove the server | After a change with `--project` |
| --- | --- | --- |
| `claude-code` | Run: `claude mcp remove --scope user taskade` | Run: `claude mcp remove --scope project taskade` |
| `codex` | Run: `codex mcp remove taskade` | No project file. |
| `cursor` | Delete the `taskade` entry from `~/.cursor/mcp.json`. | Delete the `taskade` entry from `.cursor/mcp.json` in the project folder. |
| `vscode` | Run `MCP: Open User Configuration`, then delete the `taskade` entry. | Delete the `taskade` entry from `.vscode/mcp.json` in the project folder. |
| `claude-desktop` | Open Customize, then Connectors. In the menu of the Taskade connector, select Remove. | No project file. |

- When you edit a JSON config file, delete only the `taskade` entry. Keep each other server and each other key.
- After `applied` for a JSON file that existed, `backup` names the copy of the file before the change. Restore it only when nothing else changed in the file after that.
- A client can have the server in more than one place. `doctor --json` shows each entry that the CLI can read.
- A removal does not end the sign-in that the client keeps. The user ends it in the client or in the Taskade account.

## Work on this repository

- `bin/cli.mjs` starts the CLI. `src/cli.mjs` parses the arguments. `src/plug.mjs` and `src/doctor.mjs` hold the two main commands.
- Seven lists hold the facts of the CLI: `COMMANDS` in `src/cli.mjs`, `CLIENTS` in `src/clients.mjs`, `ACTIONS` and `REASONS` in `src/plug.mjs`, `STATUSES` and `CHECK_IDS` in `src/doctor.mjs`, and `AGENT_VARIABLES` in `src/system.mjs`. The parser, the text help and `help --json` read them. Add a command, an option, an `action`, a `reason`, a `status`, an `id` of a check or a variable of an agent only there.
- Add a variable to `AGENT_VARIABLES` only with a public source that proves it, in a comment with its URL. The variable stops the question in a terminal and changes nothing else. Never switch the output to JSON for an agent, and never send the name of the agent to a server.
- `help --json` prints one object and changes nothing. Never rename a key of it. A new key needs a row in `README.md`.
- Add no dependency. Use only built-in modules that exist in Node.js 18.
- In `src/`, read the environment from `io.env` with `getEnv`, never from `process.env`. The tests put a temporary HOME and PATH there.
- When a client has its own command, use it: `claude mcp add`, `codex mcp add`, `code --add-mcp`. Edit a config file only when the client documents no command for that file.
- Write a JSON config file only through `src/config-file.mjs`. It keeps every other key and server, keeps the file mode, writes a backup first, and renames a temp file over the old file. Never overwrite a file that holds invalid JSON.
- In `src/plug.mjs`, two checks come before each change to a client config. Return `ctx.preview()` when `ctx.mode` is `"print"`. Then call `confirm`, which needs `--yes` or a "y" in the terminal. Without `--yes`, the mode is `"print"` when there is no terminal, when `agentVariable` finds an agent, and always with `--json`.
- In `src/plug.mjs`, write each line with `out`, `errorLine` or `fail`. They send the text through `redact`, which masks tokens. With `--json`, they write nothing, and `printResult` writes the object. It sends each string through `redact`, except the paths in `file` and `backup`. In these two, it masks only a complete token, because a program opens the path.
- With `--json`, each command prints one object on stdout, also for a wrong argument. `refuse` in `src/cli.mjs` prints that object.
- In `src/plug.mjs`, `end`, `ctx.applied`, `ctx.preview` and `fail` set the `action` of the result. Each path must end in one of them, except a declined question, because `--json` never asks. When a step changes something and a later step can fail, set `changed` with `note` directly after that step. Never rename an `action`, a `reason` or a key. `fail` takes the `reason` first. Give a new cause an old `reason` when the next step is the same. A new `action` or `reason` needs a row in `README.md` and in this file, and its name in `llms.txt` and `context7.json`.
- In `src/plug.mjs`, run a client command with `ctx.run`. With `--token`, it sends the output of the command through `redact`. With `--json`, it sends the output to stderr.
- In `src/doctor.mjs`, a check calls `add` with its group, its `id` and its status, and prints nothing. Never rename an `id`. A new `id` needs a row in `README.md` and in this file, and its name in `llms.txt` and `context7.json`. `doctor` changes nothing on the machine and starts no client command. Send each request with `request`, which adds the `User-Agent` header and the time limit.
- In `src/doctor.mjs`, a check of a client gets `client` from `checkClient`. Give it a `preview` only when a `plug` command can repair the state. The text output shows neither key.
- `pluginServers` in `src/clients.mjs` reads the plugins of a client from its files. Do not use `claude plugin list` for this, because it can write to the config of Claude Code.
- Set `redirect: "manual"` on each request that carries the token, so that the token goes only to the server URL.
- `isWrongAddress` in `src/doctor.mjs` compares the URL of each `taskade` entry with the server URL. Never send a request to the URL in a client config. That address can be wrong, and the entry can hold a token.
- Add a test for each new code path. Use `sandbox`, `fakeCommand` and `fakeMcpServer` from `test/helpers.mjs`. `npm test` runs only the files that the `test` script in `package.json` names.
- Do a manual run in a temporary folder. Set `HOME` (`USERPROFILE` on Windows) and `PATH` to temporary folders too, remove `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_PLUGIN_CACHE_DIR` and `CODEX_HOME` from the environment, and start Node.js with its full path. `plug --yes` changes the real config of a client, and `--project` writes into the current folder.
- The npm package holds `bin/`, `src/`, `package.json`, `README.md` and `LICENSE`. This file stays in the repository. `test/packages.test.mjs` names each packed file, so add a new source file there.
- To run a branch before its release, use `npx -y github:taskade/cli#<branch>` in the temporary folder.

To add a client:

1. In `src/clients.mjs`, add the client to `CLIENTS`, with a link to its public MCP documentation. The help and the client list come from this array. Set `project`, `token`, `remove` and, for a client with a project file, `removeProject`.
2. In the same file, add its entry format to `expectedEntry` and its config files to `clientEntries`. `plug` uses the entry, and `doctor` reads the files. Make sure that `checkClient` in `src/doctor.mjs` knows the URL key and the token key of the entry.
3. In `src/plug.mjs`, add a `case` to the `switch` in `connect`. Call `plugJsonFile` for a JSON file, or write a function like `plugCodex` for a client command.
4. Add tests, and name the client in `README.md`, `AGENTS.md`, `llms.txt`, `context7.json` and `package.json`. A test fails when one of them lacks the client. Add its row to the two tables that tell how to remove the server.
