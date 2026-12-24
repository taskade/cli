<p align="center">
  <img src="https://raw.githubusercontent.com/taskade/cli/main/assets/social-preview.png" alt="Banner for taskade/cli with the line Connect your AI client to Taskade with one command. A terminal card shows npx @taskade/cli plug and npx @taskade/cli doctor. Chips name Claude Code, Codex, VS Code and Claude Desktop." width="640">
</p>

# Taskade CLI

The Taskade CLI connects Claude Code, Codex, Grok Build (formerly Cursor) or VS Code to Taskade. Run this command to start:

```bash
npx @taskade/cli plug
```

The command lists the MCP clients on your machine and the command to run for each. It changes nothing. For Claude Desktop, the CLI gives you a link and the steps.

Your client then uses the hosted Taskade MCP server, `https://www.taskade.com/mcp`. The server works on every Taskade plan, Free included. You sign in with your Taskade account in the browser (OAuth), so you need no API key.

<p align="center">
  <a href="https://www.taskade.com/docs/mcp/hosted-mcp"><img src="https://www.taskade.com/static_images/newsletter-gifs/2026-04-19-taskade-speaks-mcp-lite.gif" width="520" alt="The Taskade logo at the center. App icons such as Gmail, GitHub, Slack and Discord appear around it one by one."></a>
</p>

## Most people need no CLI

Paste this line into your agent. The agent reads the steps and connects itself:

```text
Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md
```

- The Taskade skills: [taskade/skills](https://github.com/taskade/skills)
- The Taskade MCP server and plugin: [taskade/mcp](https://github.com/taskade/mcp)
- The app kit template, a starter kit for a Taskade Genesis app as JSON files: [taskade/app-kit-template](https://github.com/taskade/app-kit-template)
- The CLI docs: [Taskade CLI](https://docs.taskade.com/developers/cli)
- The hosted server guide: [Hosted Taskade MCP](https://www.taskade.com/docs/mcp/hosted-mcp)
- The Taskade documentation: [docs.taskade.com](https://docs.taskade.com) (open source at [taskade/docs](https://github.com/taskade/docs))

### Try this first

After you connect, paste this prompt into your agent:

```text
Show me what is in my Taskade workspace and what you can do for me.
```

## Connect a client: `plug`

```bash
npx @taskade/cli plug claude-code
npx @taskade/cli plug codex
npx @taskade/cli plug cursor
npx @taskade/cli plug vscode
npx @taskade/cli plug claude-desktop
```

Each command shows the change first. In a terminal, it asks for a "y" before it changes anything. With no terminal, for example on a pipe, it only prints. For an AI agent, it only prints too. After a change, it prints one prompt to try.

`connect` is an alias of `plug`. The aliases of the clients are `claude` for `claude-code`, `grok-build` for `cursor` and `code` for `vscode`. The case of the letters in a client name does not matter.

| Client | What the CLI does | What changes on your machine |
| --- | --- | --- |
| `claude-code` | Runs `claude mcp add --transport http --scope user taskade https://www.taskade.com/mcp`. | Claude Code adds the server to `~/.claude.json`. With `--project`, it writes `.mcp.json` in the current folder. |
| `codex` | Runs `codex mcp add taskade --url https://www.taskade.com/mcp`, then `codex mcp login taskade` if the add step did not sign you in. | Codex adds the server to `~/.codex/config.toml` and keeps the sign-in. |
| `cursor` | Merges one `taskade` entry into the config file of Grok Build (formerly Cursor). | `~/.cursor/mcp.json`, or `.cursor/mcp.json` in the current folder with `--project`. |
| `vscode` | Runs `code --add-mcp` with the `taskade` entry. With `--project`, merges one entry into the file. | Your VS Code user profile, or `.vscode/mcp.json` in the current folder with `--project`. |
| `claude-desktop` | Prints a link that opens the connector form of Claude with the Taskade URL filled in, then the 3 steps for the Connectors screen. Copies the link to the clipboard. | Only the clipboard. Claude keeps connectors in your Claude account, not in a file, so the CLI cannot add one for you. |

When a client command (`claude`, `codex`, `code`) is not on your PATH, the CLI prints the command, the install step and the command to run after it. It changes nothing, and it exits 0.

The link for Claude Desktop adds nothing by itself. You check the form and add the connector in Claude. In an organization, an owner adds the connector for the whole organization.

When a plugin already gives Claude Code or Codex the Taskade server in all of your projects, and the config has no `taskade` entry, the CLI says "Already connected" and changes nothing. `--token` still adds an entry, and so does `--project` for Claude Code.

When the CLI changes a JSON file, it:

- Shows the file and the exact change as a diff.
- Keeps every other key and every other server, and the format of the rest of the file.
- Writes a backup copy beside the file first (`<file>.bak-<timestamp>`).
- Writes a temp file, then renames it over the file. The file keeps its mode.
- Refuses a file that is not valid JSON and leaves it unchanged. (JSON with comments counts as not valid.)
- Says "Already connected" and changes nothing when an equal `taskade` entry exists. When a different entry exists, it shows both and asks.

Run `plug` with no client name to see which clients are on your machine.

### Options for `plug`

| Option | Effect |
| --- | --- |
| `--yes`, `-y` | Apply the change with no question. |
| `--print`, `--dry-run` | Show the command or the config block. Change nothing. This is the default with no terminal, and for an AI agent. |
| `--project` | Write the project file of the current folder, not the user file (Claude Code, Grok Build, VS Code). |
| `--token` | Use a personal access token in place of the browser sign-in. See below. |
| `--json` | Print one JSON object in place of the text, for an agent or a script. Ask no question. Change nothing without `--yes`. See below. |

### An AI agent in a terminal

Some agents run a command in a terminal where nobody can answer. When one of these variables is set, `plug` with a client name asks no question. It shows the change, changes nothing, and gives the command to run after you agree:

```text
CLAUDECODE is set. The CLI asks an AI agent no question.
Nothing changed. After the user agrees, run: npx -y @taskade/cli plug cursor --yes
```

| Variable | Agent |
| --- | --- |
| `CLAUDECODE` | Claude Code |
| `CODEX_THREAD_ID` | Codex |
| `CURSOR_AGENT` | Grok Build (formerly Cursor) |
| `GEMINI_CLI` | Gemini CLI |
| `OPENCODE` | OpenCode |
| `COPILOT_CLI` | GitHub Copilot CLI |
| `AI_AGENT` | Each agent that sets this common variable |

- An empty value, `0`, `false`, `no` and `off` mean that the variable is not set.
- The variable has no other effect. The output stays text, and `--yes` applies the change.
- An extension of an editor can set `CLAUDECODE` in the terminal of that editor. When you type the command there yourself, add `--yes` to apply the change.
- The CLI sends the name of the agent to no server.

### Read the result: `plug --json`

`--json` prints one JSON object on stdout and nothing else. The output of a client command goes to stderr.

```bash
npx -y @taskade/cli plug cursor --yes --json
```

```json
{
  "ok": true,
  "client": "cursor",
  "action": "applied",
  "changed": true,
  "version": "0.3.6",
  "file": "/home/you/.cursor/mcp.json",
  "block": {
    "mcpServers": {
      "taskade": {
        "url": "https://www.taskade.com/mcp"
      }
    }
  },
  "backup": "/home/you/.cursor/mcp.json.bak-20261222T101500Z",
  "next": "Open the settings of Grok Build (formerly Cursor), then MCP. Find taskade and sign in when the editor asks.",
  "remove": "Delete the taskade entry from ~/.cursor/mcp.json.",
  "firstPrompt": "Show me what is in my Taskade workspace and what you can do for me."
}
```

`action` tells you what happened:

| `action` | What happened | Exit code |
| --- | --- | --- |
| `listed` | You gave no client name. `clients` holds each client with its `id`, its `name` and `found`. | 0 |
| `preview` | Nothing changed. `commands` or `block` is the change. Run `apply` to make it. | 0 |
| `applied` | The CLI wrote the file, or the client command ended with no error. `next` is the next step of the user. `remove` tells how to remove the server. | 0 |
| `already_connected` | The client already has an equal `taskade` entry, or a plugin gives the server. The CLI cannot see if the user signed in. | 0 |
| `command_missing` | The command of the client is not on your PATH. Do the `next` step, then run `apply`. | 0 |
| `manual` | The CLI cannot add the server to Claude Desktop. Open the `link`, or do the `steps` in the app. | 0 |
| `failed` | `reason` names the cause, and `error` tells you why. A wrong argument gives `failed` too. `next` gives the step. | 1 |

With `failed`, `reason` is one of these names:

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

- Only `applied` and `already_connected` mean that the client has the server. Exit code 0 alone does not.
- `changed` is true when a config changed. With `failed`, it means that a part of the change is in place, for example a server with no sign-in.
- `replaces` is true when the change replaces a different `taskade` entry.
- `version` is the version of the CLI.
- `file` and `backup` are absolute paths.
- `plugin` is the id of the plugin that gives the server, for example `taskade@taskade-skills`. The object then has no `file`, because the config file holds no entry.
- For `vscode` without `--project`, the CLI cannot read the user profile. Thus the object has no `file`, a repeated run gives `applied` again, and `changed` stays false when the `code` command fails.
- `copied` tells you if the `link` is in the clipboard. Only `claude-desktop` with `--yes` has it.
- `warning` tells you which file or profile will hold your token. `commands` and `block` show only the start of the token, so run `apply` and do not copy them.
- `remove` tells you how to remove the server from the scope of the change. Only `applied` has it. The CLI removes nothing itself.
- `next` is the next step. Each `failed` result has it.
- A later version can add keys, `action` values and `reason` values. It does not rename the ones on this page. The text in `error`, `next`, `remove`, `steps` and `warning` can change.

### A machine with no browser: `--token`

A headless machine cannot sign in with a browser. Create a personal access token at [https://www.taskade.com/settings/api](https://www.taskade.com/settings/api), put it in the environment variable `TASKADE_TOKEN`, and add `--token`:

```bash
export TASKADE_TOKEN=...   # your token
npx @taskade/cli plug cursor --token
```

- The CLI reads the token only from `TASKADE_TOKEN`. It refuses a token on the command line, because your shell history keeps it.
- The CLI never prints the full token. It shows the first 6 characters and "…".
- The config file then holds your token, and anyone who can read the file can use your Taskade account. A new file gets mode 600. Do not commit a project file that holds a token.
- Codex keeps only the name `TASKADE_TOKEN` in its config and reads the token from the environment each time it starts.
- Claude Desktop takes no token from the CLI.

## Check a connection: `doctor`

```bash
npx @taskade/cli doctor
```

`doctor` answers "why does my connection fail?" in plain lines. Each check line starts with `ok`, `fail`, or `--` (skipped). A check that does not fit in 80 columns has one sentence on each line. When the CLI knows the next step, it prints a `Next:` line under the check. Under a skipped check, that line is an offer and not an error. `doctor` changes nothing on your machine. `whoami` is an alias of `doctor`.

It checks:

1. The Node.js version.
2. The server: a request with no sign-in must return 401 with a `www-authenticate` header that names the sign-in metadata. It then reads that metadata and the metadata of the authorization server.
3. With `TASKADE_TOKEN` set: an MCP `initialize` request and a `tools/list` request with your token. It reports that the token works and the server lists its tools, or the exact refusal of the server.
4. The clients on your machine, and whether each one has a `taskade` server entry. It also sees a Taskade server that an installed plugin of Claude Code or Codex gives. It only reads the files.

When a `taskade` entry points at another address, the line of the client starts with `fail`, and `Next:` gives the command that replaces the entry:

```text
fail  Grok Build (formerly Cursor): taskade server in ~/.cursor/mcp.json (user, sign-in) points at https://taskade.com/mcp and not at https://www.taskade.com/mcp.
      Next: npx @taskade/cli plug cursor
```

`doctor` only compares the addresses. It sends no request to the address in a config file. It does not judge an address on `localhost` or an address with a variable. When you use another server on purpose, set `TASKADE_MCP_URL` to its address.

This capture shows `plug` and then `doctor` on a machine that has no Taskade server yet:

<p align="center">
  <img src="https://raw.githubusercontent.com/taskade/cli/main/assets/terminal.png" alt="Terminal capture of two commands. npx @taskade/cli plug lists Claude Code, Grok Build (formerly Cursor) and VS Code with the command for each one. Under Not found, it lists Claude Desktop and Codex with their commands. It says: Nothing changed. npx @taskade/cli doctor shows ok for Node.js, the server and its sign-in metadata. It gives the next command for each installed client that has no Taskade server, and says: Every check passed." width="820">
</p>

Example, with a token that the server does not accept:

```text
ok    The server answers.
      Without sign-in it returns 401 and names its sign-in metadata.
ok    Sign-in metadata: https://www.taskade.com/mcp/.well-known/oauth-protected-resource
ok    Authorization server: https://www.taskade.com/.well-known/oauth-authorization-server

fail  The server refused the token (401: Invalid or expired token).
      Next: Create a new token at https://www.taskade.com/settings/api and set TASKADE_TOKEN to it.
```

| Option | Effect |
| --- | --- |
| `--json` | Print the result as one JSON object, for an agent or a script. See below. |
| `--verbose` | Print the names of the tools that the server lists. |

The exit code is 0 when every check passes and 1 when a check fails. `doctor` sends your token only to the server URL, and it does not follow a redirect with the token.

### Read the result: `doctor --json`

```bash
npx -y @taskade/cli doctor --json
```

```json
{
  "ok": false,
  "version": "0.3.6",
  "server": "https://www.taskade.com/mcp",
  "checks": [
    {
      "group": "clients",
      "id": "wrong_address",
      "status": "fail",
      "message": "Grok Build (formerly Cursor): taskade server in ~/.cursor/mcp.json (user, sign-in) points at https://taskade.com/mcp and not at https://www.taskade.com/mcp.",
      "next": "npx @taskade/cli plug cursor",
      "client": "cursor",
      "preview": "npx -y @taskade/cli plug cursor --json"
    },
    {
      "group": "clients",
      "id": "entry_found",
      "status": "ok",
      "message": "Claude Code: taskade server in ~/.claude.json (user, sign-in) points at https://www.taskade.com/mcp.",
      "client": "claude-code",
      "signIn": "unknown"
    }
  ]
}
```

- `ok` is true when no check has the status `fail`. It does not tell you that a client is connected, because the CLI cannot see if you signed in.
- `version` is the version of the CLI.
- `server` is the server URL in use. It is `null` when `TASKADE_MCP_URL` is not valid.
- Each check has a `group` (`machine`, `server`, `token` or `clients`), an `id`, a `status` and a `message`. It has a `next` when the CLI knows the next step.
- `status` is `ok`, `fail` or `skip`. With `skip`, the CLI did not do the check, or it found no client or no entry. A `next` is then an offer and not an error.
- A check of the group `clients` has `client`, the id of the client.
- `preview` is the `plug` command that shows the change for that client as one JSON object. It asks no question and changes nothing. `next` holds the command for a person.
- A check has no `preview` when `plug` alone cannot repair the state. Examples are an entry in the local scope of Claude Code, and a user file that is not valid JSON.
- `signIn` is `"unknown"` on a check with the status `ok` for an entry that signs in with the browser. The entry is right, but only the client knows if you signed in.
- With `--verbose` and a token that works, `tools` holds the names of the tools.
- Read `id` and `status` in a script, because the text in `message` and `next` can change. A later version can add an `id`. It does not rename the ones in this table.
- A wrong argument gives no checks. It gives the object of `plug --json` with the `action` `failed`, and the exit code 1.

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

## Environment

| Variable | Use |
| --- | --- |
| `TASKADE_TOKEN` | A personal access token. `plug` reads it only with `--token`. `doctor` uses it for the token check. |
| `TASKADE_MCP_URL` | Another server URL, for tests. It must use `https://`, except for `localhost` and `127.0.0.1`. |
| `CLAUDE_CONFIG_DIR`, `CODEX_HOME` | The config folder of Claude Code and of Codex, when you moved it. |
| `CLAUDE_CODE_PLUGIN_CACHE_DIR` | The plugin folder of Claude Code, when you moved it. |

## Other commands

| Command | Effect |
| --- | --- |
| `help`, `--help`, `-h` | Show the help. |
| `help --json` | Print the help as one JSON object, for an agent or a script. See below. |
| `--version`, `-v` | Show the version. |

An unknown command prints a short message and exits 1. With `--json`, each wrong argument gives one JSON object on stdout, for each command: `ok` is false, `action` is `failed`, and `error` and `next` tell you why and what to do.

### The help as data: `help --json`

```bash
npx -y @taskade/cli help --json
```

The command prints one JSON object and changes nothing. The object comes from the lists that the CLI itself reads, so it always agrees with the installed version.

| Key | Content |
| --- | --- |
| `name`, `version` | The npm package and its version. |
| `run` | The command that runs the CLI with no question from `npx`: `npx -y @taskade/cli`. |
| `server` | The server URL in use, or `null` when `TASKADE_MCP_URL` is not valid. |
| `commands` | Each command with its `name`, `aliases`, `usage`, `summary` and `options`. `readOnly` is true when the command never changes a config. `result` describes the object that `--json` prints. |
| `options` | The options that work with no command. |
| `examples` | The examples of the text help, each with its `command` and its `summary`. |
| `clients` | Each client with its `id`, `name`, `aliases` and `docs`. `project` and `token` tell you if `plug` takes `--project` and `--token` for it. `remove` and `removeProject` tell you how to remove the server. |
| `actions` | Each `action` of `plug --json` with its `exitCode`, its `meaning`, and what to do `then`. |
| `reasons` | Each `reason` of a `failed` result of `plug --json`, with its `meaning`, and what to do `then`. |
| `statuses` | Each `status` of a check of `doctor --json`, with its `mark` in the text output and its `meaning`. |
| `checkIds` | Each `id` of a check of `doctor --json`, with its `groups`, its `statuses` and its `meaning`. |
| `exitCodes` | The exit codes 0 and 1 and their `meaning`. |
| `environment` | The environment variables that you can set for the CLI. |
| `agentVariables` | The variables that show that an AI agent runs the CLI, each with its `name` and its `agent`. |
| `docs` | The links to `AGENTS.md` and to this file. |

`--help --json` and `--json` with no command print the same object. A later version can add keys. It does not rename the ones on this page.

## Requirements

Node.js 18 or later. The CLI has no dependencies.

## Use with an AI agent

An AI agent can run this CLI for you. [AGENTS.md](https://github.com/taskade/cli/blob/main/AGENTS.md) holds the rules: preview the change with `--json`, ask the user, then apply it. [llms.txt](https://github.com/taskade/cli/blob/main/llms.txt) is the short version. An agent with no access to these files can run `npx -y @taskade/cli help --json`.

## Common questions

### What does the Taskade CLI do?

It connects an AI client to Taskade and checks the connection. It does not manage tasks itself. After you connect, your AI client works with your projects, AI agents and automations. You do not need to install the CLI, because `npx` downloads it and runs it:

```bash
npx @taskade/cli help
```

### How do I connect Claude Code to Taskade?

Run this command. When it asks, type "y". The CLI runs `claude mcp add` for you. Then start Claude Code, type `/mcp`, select `taskade`, and sign in with your Taskade account.

```bash
npx @taskade/cli plug claude-code
```

### How do I connect Codex to Taskade?

Run this command. When it asks, type "y". The CLI runs `codex mcp add`, and your browser opens for the sign-in. Then start Codex and type `/mcp` to see the `taskade` server.

```bash
npx @taskade/cli plug codex
```

### How do I connect Grok Build (formerly Cursor) to Taskade?

Run this command. When it asks, type "y". The client name is `cursor`, and the CLI adds one `taskade` entry to `~/.cursor/mcp.json`. Then open the MCP settings of the editor, find `taskade`, and sign in.

```bash
npx @taskade/cli plug cursor
```

### How do I connect VS Code to Taskade?

Run this command. When it asks, type "y". The CLI runs `code --add-mcp`, which adds the server to your VS Code user profile. Then run `MCP: List Servers` in VS Code, start `taskade`, and sign in.

```bash
npx @taskade/cli plug vscode
```

### How do I connect Claude Desktop to Taskade?

Run this command. It prints a link that opens the connector form with the Taskade URL filled in, and the steps for the app. You add the connector and sign in, because Claude keeps connectors in your Claude account and not in a file. In an organization, an owner adds the connector.

```bash
npx @taskade/cli plug claude-desktop
```

### Does Taskade MCP need an API key?

No. The hosted server uses OAuth, so you sign in with your Taskade account in the browser. A machine with no browser needs a personal access token, and so does the local package `@taskade/mcp-server`. For the CLI, create a token at [https://www.taskade.com/settings/api](https://www.taskade.com/settings/api), set it in `TASKADE_TOKEN`, and add `--token`:

```bash
npx @taskade/cli plug cursor --token
```

### Does Taskade MCP work on the Free plan?

Yes. The hosted Taskade MCP server works on every Taskade plan, Free included, and `npx @taskade/cli plug` is the same command on each plan. On a Free workspace, verify your email address first. The [hosted server guide](https://www.taskade.com/docs/mcp/hosted-mcp) lists the daily limit on MCP calls for each plan.

### What does the CLI change on my computer?

`plug` with a client name adds or replaces one `taskade` entry in the config of that client. Without `--yes`, it asks you first in a terminal, and it only prints the change on a pipe or for an AI agent. For Claude Desktop, it asks nothing and changes only the clipboard. `plug` with no client name, `doctor` and `--print` change nothing:

```bash
npx @taskade/cli plug cursor --print
```

### How do I undo the change and remove Taskade from a client?

Remove the `taskade` server from the client. Your other servers stay. The CLI has no command that removes a server, so you do this step in the client.

| Client | How to remove the server | After a change with `--project` |
| --- | --- | --- |
| Claude Code | Run: `claude mcp remove --scope user taskade` | Run: `claude mcp remove --scope project taskade` |
| Codex | Run: `codex mcp remove taskade` | Codex has no project file. |
| Grok Build (formerly Cursor) | Delete the `taskade` entry from `~/.cursor/mcp.json`. You can also restore the backup copy beside it. | Delete the `taskade` entry from `.cursor/mcp.json` in the project folder. |
| VS Code | Run `MCP: Open User Configuration`, then delete the `taskade` entry. | Delete the `taskade` entry from `.vscode/mcp.json` in the project folder. |
| Claude Desktop | Open Customize, then Connectors. In the menu of the Taskade connector, select Remove. | Claude Desktop has no project file. |

With `--json`, the result of `applied` holds the same step in `remove`, and `help --json` lists the step of each client.

### Why does my Taskade MCP connection fail?

Run `doctor`. It checks the server, its sign-in metadata, the token in `TASKADE_TOKEN`, the client config files that it can read, and the installed plugins of Claude Code and Codex. When it knows the next step, it prints a `Next:` line. One cause is an address without `www.`, because that address only redirects. The line of the client then starts with `fail` and names the right address, `https://www.taskade.com/mcp`. An entry that starts a local server shows its command and no URL.

```bash
npx @taskade/cli doctor
```

### Which npm package is the official Taskade CLI?

It is [`@taskade/cli`](https://www.npmjs.com/package/@taskade/cli), and its source is [taskade/cli](https://github.com/taskade/cli) on GitHub. The packages `taskade` and `taskade-cli` run the same CLI, so `npx taskade` works too. If `npx taskade` ends with the error `could not determine executable to run`, it uses a release of the package `taskade` before 2.1.0, which has no command. Run this command in place of it:

```bash
npx @taskade/cli --version
```

## For maintainers

The design rules and the steps to add a client are in [AGENTS.md](AGENTS.md#work-on-this-repository).

The sources of the npm entry package `taskade` and of the alias packages are in [packages/](packages/README.md).

Run the tests with `npm test`. The tests use a temporary HOME and PATH, fake client commands, and a fake MCP server on `127.0.0.1`. They never touch the config of your machine.

To run a branch before its release, use its name: `npx -y github:taskade/cli#<branch> help`. Each other command works in the same way.

To release a version:

1. Set the version in `package.json` and add a section to `CHANGELOG.md`.
2. Publish a GitHub release with the tag `v<version>`. The `Release` workflow checks that the tag equals the version, runs the tests, and publishes to npm with provenance. A draft release or a tag alone does not start the workflow.

The `Release` workflow uses npm trusted publishing (OIDC), so the repository holds no npm token. It cannot work before these two steps, which an owner of the npm scope must do once:

1. Publish the first version by hand from a clean checkout: `npm publish --access public`.
2. Directly before you publish the GitHub release of the next version, open the settings of `@taskade/cli` on npmjs.com. Add a trusted publisher: GitHub Actions, organization `taskade`, repository `cli`, workflow `release.yml`, no environment name. Select "Allow `npm publish`".

These [npm rules](https://docs.npmjs.com/trusted-publishers) can stop a release:

- By default, a new trusted publisher allows only `npm stage publish`. The workflow runs `npm publish`.
- If a new trusted publisher completes no successful publish within 2 days, it expires. After its first successful publish, it does not expire.
- All fields are case-sensitive, and the workflow file name needs its `.yml` extension. When you save the fields, npm does not check them.

If the publish step fails, read the error in the log:

- `E404` can mean that the trusted publisher is missing, that it expired, or that a field is wrong. Delete an expired or wrong one. Then add a new one with "Allow `npm publish`" selected.
- `E403` with "OIDC permission denied for this action" can mean that the trusted publisher does not allow `npm publish`. In the package settings, select "Allow `npm publish`" for it.

After the correction, re-run the failed job. Do not re-run the job of an older version, because a re-run publishes the version of its own tag.

## Security

Report a vulnerability to support@taskade.com. See [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
