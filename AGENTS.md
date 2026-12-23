# AGENTS.md

`@taskade/cli` connects an MCP client to the hosted Taskade MCP server (`https://www.taskade.com/mcp`) and checks the connection. The commands are `plug`, `doctor` and `help`. The CLI reads and writes no Taskade data, and it calls no REST API.

## Pick the path

| The user wants | Use |
| --- | --- |
| An agent that sets itself up | The prompt `Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md` |
| The Taskade skills in an agent | `npx skills add taskade/skills`, or the plugin in [taskade/skills](https://github.com/taskade/skills) |
| One MCP client connected from a terminal | `npx -y @taskade/cli plug <client>` |
| The reason why a connection fails | `npx -y @taskade/cli doctor` |

The clients are `claude-code` (alias `claude`), `codex`, `cursor`, `vscode` (alias `code`) and `claude-desktop`. The client `cursor` is Grok Build (formerly Cursor). The name of the argument and the config paths did not change.

## Rules for an agent that runs this CLI

- Write `npx -y @taskade/cli`. Without `-y`, `npx` can ask a question before it downloads the CLI, and wait for the answer.
- Run `plug <client> --print` first. It shows the change and changes nothing. With no option, `plug` can also ask a question in a terminal and wait.
- Add `--yes` only after the user agrees to the change. `--yes` asks no question.
- `plug codex --yes` also starts the browser sign-in and waits for the user.
- `plug claude-desktop` cannot add the server. It prints 3 steps. Give them to the user.
- The sign-in opens in the browser of the user and needs no token. For a machine with no browser, ask the user to set `TASKADE_TOKEN`, then add `--token`.
- Never put a token on the command line. The CLI refuses it.
- Never print, log or commit a config file that holds a token. The output of `--yes` shows the lines near the change in a JSON file. They can hold secrets of other servers, so do not copy them to a log or an issue.
- The CLI does not see a server that a plugin gives. When the Taskade plugin is installed in a client, do not run `plug` for that client.
- Read the result of `doctor --json`: `{ ok, server, checks }`. Each check has a `group`, a `status` (`ok`, `fail` or `skip`) and a `message`. It has a `next` when the CLI knows the next step.
- Exit code 0 means that the CLI ended with no error. It does not mean that the client is connected. Print mode, a declined question and a client command that is not on PATH also give 0.
- Exit code 1 means an error. Examples are a wrong argument, a failed client command, and a failed `doctor` check.
- The hosted server works on every Taskade plan, Free included. On a Free workspace, the account of the user needs a verified email address.
- Do not invent commands, options or clients. Run `npx -y @taskade/cli help` for the full list.

## Work on this repository

- `bin/cli.mjs` starts the CLI. `src/cli.mjs` parses the arguments. `src/plug.mjs` and `src/doctor.mjs` hold the two main commands.
- Add no dependency. Use only built-in modules that exist in Node.js 18.
- In `src/`, read the environment from `io.env` with `getEnv`, never from `process.env`. The tests put a temporary HOME and PATH there.
- When a client has its own command, use it: `claude mcp add`, `codex mcp add`, `code --add-mcp`. Edit a config file only when the client documents no command for that file.
- Write a JSON config file only through `src/config-file.mjs`. It keeps every other key and server, keeps the file mode, writes a backup first, and renames a temp file over the old file. Never overwrite a file with invalid JSON.
- In `src/plug.mjs`, call `confirm` before each change to a client config. It needs `--yes` or a "y" in the terminal. With no terminal and no `--yes`, `plug` only prints.
- In `src/plug.mjs`, write each line with `out` or `fail`, because they mask tokens.
- In `src/doctor.mjs`, a check calls `add` and prints nothing. `doctor` changes nothing on the machine.
- Set `redirect: "manual"` on each request that carries the token, so that the token goes only to the server URL.
- Add a test for each new code path. Use `sandbox`, `fakeCommand` and `fakeMcpServer` from `test/helpers.mjs`. `npm test` runs only the files that the `test` script in `package.json` names.
- For a manual run, first set `HOME` (`USERPROFILE` on Windows) and `PATH` to temporary folders. Start Node.js with its full path. `plug --yes` changes the real config of a client.
- The npm package holds `bin/`, `src/`, `package.json`, `README.md` and `LICENSE`. This file stays in the repository.

To add a client:

1. In `src/clients.mjs`, add the client to `CLIENTS`, with a link to its public MCP documentation. The help and the client list come from this array.
2. In the same file, add its entry format to `expectedEntry` and its config files to `clientEntries`. `plug` uses the entry, and `doctor` reads the files.
3. In `src/plug.mjs`, add a `case` to the `switch` in `plug`. Call `plugJsonFile` for a JSON file, or write a function like `plugCodex` for a client command.
4. Add tests, and name the client in `README.md`, `AGENTS.md` and `llms.txt`.
