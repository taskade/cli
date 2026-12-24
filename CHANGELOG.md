# Changelog

## 0.3.6

On Windows, the client command that `plug` prints works when you copy it. On macOS and Linux, the output does not change.

### Fixed

- On Windows, `plug` prints the client command with double quotes, and the same line works in `cmd.exe`, Windows PowerShell 5.1 and PowerShell 7. The line had single quotes. `cmd.exe` made them a part of the argument, and PowerShell removed the quotes of the JSON, so `code --add-mcp` got an entry that is not JSON. `commands` in `plug --json` holds the same line. `plug vscode --yes` was right before too, because it does not use this line.

### Changed

- The `description` in `package.json` says that the CLI gives the steps for Claude Desktop. It said that the CLI connects Claude Desktop, but the user adds the connector.

### Added

- A test copies each printed command into each shell of the system and reads the arguments that the client command gets.
- `README.md` links the app kit template, [taskade/app-kit-template](https://github.com/taskade/app-kit-template).

## 0.3.5

An agent reads a stable name for each failure and for each check, and not a sentence. The text output does not change. Each JSON object keeps each key.

### Added

- Each `failed` result of `plug --json` has `reason`, a stable name for the cause, for example `unknown_client` or `config_unreadable`. Each `failed` result has `next` too. Some causes had none, for example a failed client command and a wrong `TASKADE_MCP_URL`. Causes with the same next step have one `reason`. `help --json` lists the names in `reasons`.
- Each check of `doctor --json` has `id`, a stable name for what the CLI checked or found, for example `wrong_address` or `entry_missing`. `help --json` lists the names in `checkIds`. The text output did not change.
- `README.md` and `AGENTS.md` hold the table of each `reason` and of each `id`. The names are a contract like `action`: a later version can add a name, and it does not rename one.

## 0.3.4

In a terminal, an AI agent gets no question. A person in a terminal sees the same text and the same question as before. Each JSON object keeps each key.

### Added

- `plug <client>` asks no question in a terminal when a variable of an AI agent is set, for example `CLAUDECODE`, `CURSOR_AGENT` or `AI_AGENT`. It shows the change, changes nothing, names the variable, and gives the command with `--yes` for after the user agrees. The CLI asked `[y/N]`, and an agent that could not answer waited until its tool stopped the command. `--yes` still applies the change, and the output stays text. `help --json` lists the variables in `agentVariables`.
- `--dry-run` is another name of `--print`.
- `grok-build` is an alias of the client `cursor`, and the case of the letters in a client name does not matter. `plug Cursor` gave "Unknown client". Each output still names the client `cursor`.
- The results of `plug --json` and `doctor --json` have `version`, the version of the CLI.
- The text help ends with four lines for an AI agent: preview, ask the user, apply, and the link to the rules.

### Changed

- With `--json`, each command prints one JSON object on stdout for a wrong argument. It is the object of `plug --json` with the `action` `failed`, with `error` and `next`. `doctor --json` with a wrong argument and an unknown command with `--json` printed text on stderr and nothing on stdout. The exit code stays 1.
- In a terminal where stderr goes to a file or to `/dev/null`, `plug <client>` only shows the change. The question goes to stderr, so nobody saw it, and the command waited.
- For an agent in a terminal, `plug claude-desktop` does not copy the link to the clipboard. With `--yes`, it copies the link.
- `README.md` says that `plug` only prints with no terminal. It said "in CI", but a CI job can have a terminal.
- `llms.txt` and `context7.json` name each `action`, and `llms.txt` names the path for a machine with no browser.

## 0.3.3

This version changes the text that the CLI prints, and it adds output for an agent that only reads. No exit code, no `action` and no question changes. No JSON key changes its name or its type.

### Added

- `help --json` prints the help as one JSON object, for an agent or a script. It holds the version, the server URL in use, the commands with their options, the clients, each `action` of `plug --json`, each `status` of `doctor --json`, the exit codes and the environment variables. `--help --json` and `--json` with no command print the same object. These forms printed the text help. (#28)
- The result of `plug --json` has `remove` after a change (`applied`). It tells how to remove the server from the scope of the change. The CLI still removes nothing itself. `help --json` lists the same step for each client. (#28)
- In the result of `doctor --json`, each check of a client has `client`, the id of the client. A check that `plug` can repair has `preview`: the `plug` command with `-y` and `--json`, which shows the change and changes nothing. A check with the status `ok` for an entry that signs in has `signIn` with the value `"unknown"`, because the CLI cannot see the sign-in. `next` and the text output did not change. (#28)
- The result of `plug --json` has `next` in four more states: `failed` for a wrong argument, for an unknown client and for a missing or wrong `TASKADE_TOKEN`, and `already_connected` with `--token`. The text output of these states did not change. (#28)

### Changed

- The homepage of the package is the new docs page of the CLI, `https://docs.taskade.com/developers/cli`. The README and `llms.txt` link it. (#32)
- The CLI names the editor "Grok Build (formerly Cursor)" in each sentence: the client list, the lines of `plug cursor`, the lines of `doctor` and the help. It said "Cursor". The client name `cursor` and the config paths do not change. With `plug --json`, the `name` of the client in `clients` and the `next` of `cursor` hold the new text. (#30)
- `plug` with no client name gives each client that it did not find on a line of its own, with its command. With no client on the machine, the list gave no command, so the user had no next step. (#30)
- A wrong argument gets a second line with the next step. An unknown option gives the options of the command. An unknown command gives the three commands. A second client name says that `plug` takes one client. An unknown client says that `cursor` is Grok Build. (#30)
- When the command of a client is not on PATH, `plug` says "Nothing changed.", gives the install step on one line, and gives the command to run after it. It said "run the command above", and it did not say that nothing changed. (#30)
- When a client already has the server, `plug claude-code` and `plug codex` name the place of the entry and show no command. They showed the command that they did not run. (#30)
- In print mode, `plug cursor` and `plug vscode --project` name the step after the change "After the change:". The last line still gives the command that applies the change. The step had the label "Next:" and stood before "Nothing changed.". (#30)
- A text that does not fit in 80 columns has one sentence on each line: the lines of `plug claude-desktop`, the token warning, and each check of `doctor`. `plug claude-desktop` says first why the CLI cannot add the connector. The result of `--json` keeps each text in one string. (#30)
- The help gives three examples before the commands, names `-y` beside `--yes`, says that `cursor` is Grok Build, and fits in 80 columns. (#30)
- `doctor` says "no connection" for a network error, with the cause in parentheses. It said "fetch failed". (#30)
- The text help has one more line under `help`: "With --json, print the help as one JSON object." (#28)
- `AGENTS.md` tells an agent how to read the result of `doctor --json`, how to remove the server from each client, and to test a token with `doctor` before `plug --token`. `README.md`, `llms.txt` and `context7.json` name `help --json`, `doctor --json` and the new keys. (#28)

### Fixed

- `plug cursor` and `plug vscode --project` print the step to sign in again when the file already has the entry. Only `--json` gave this step. (#30)
- `plug claude-code` prints the command that adds the new entry when `claude mcp add` fails after the removal of the old entry. Only `--json` gave this command. (#30)
- For a config file that `JSON.parse` refuses, `plug` and `doctor` say that the CLI reads only JSON with no comment and no trailing comma. `doctor` said "The client cannot read it either." That is false for a client that reads a file with comments. (#30)
- The token warning of `plug vscode --token` says "Anyone who can read the profile". It said "the file" for the user profile. (#30)
- `plug --token` with no `TASKADE_TOKEN` says to set the variable and to run the command again. It gave only the page that creates a token. (#30)
- `doctor` gives a `fail` line when a server sends the sign-in metadata, `code_challenge_methods_supported` or the tool list in another JSON shape. It ended with a `TypeError`, and `doctor --json` printed no object. (#29)

## 0.3.2

### Fixed

- `doctor` says `fail` and exits 1 when a `taskade` entry points at another address, for example `https://taskade.com/mcp` without `www.`. The line names both addresses, and `Next:` gives the command that replaces the entry. `doctor` said `ok`, and its last line said "Every check passed." (#27)
- `doctor` says `token` for an entry with the header name `authorization` in lower case, and for a Codex entry with that header in `http_headers` or `env_http_headers`. It said `sign-in`. (#27)
- `doctor` reads the URL of a Codex entry in each form of TOML, for example in single quotes. It said that the entry points at "no url", or that Codex has no `taskade` server. (#27)

## 0.3.1

### Changed

- `plug claude-desktop` prints a Claude link that opens the connector form with the Taskade URL filled in. The 3 steps stay below it as the second path. In a terminal and with `--yes`, it copies the link in place of the URL. With `--json`, the new key `link` holds the link, and `copied` refers to it. (#24)
- The README says in its first sentence what the CLI does, and it answers common questions. The npm description starts with "Official Taskade CLI", the homepage is the MCP page of the Taskade docs, and the package has the keyword `claude-desktop`. (#25)

### Fixed

- `doctor` sees a Taskade server that an installed plugin of Claude Code or Codex gives. It said "no taskade server found" and offered `plug`. (#21)
- `plug claude-code` and `plug codex` say "Already connected" when a plugin gives the server in all projects. With `--json`, `plugin` holds the id of the plugin. `--token` still adds an entry, and so does `plug claude-code --project`. (#21)
- `plug cursor` treats an entry with `"type": "http"` as equal to the entry that it writes. It called that entry different and offered to replace it. (#21)
- When a `taskade` entry in a JSON config file has a command and no URL, `doctor` names the command. An example is an old entry of the local package `@taskade/mcp-server`. `doctor` said that the entry uses the sign-in and points at "no url". (#21)

## 0.3.0

### Added

- `plug --json` prints one JSON object on stdout in place of the text, for an agent or a script. `action` names the result: `listed`, `preview`, `applied`, `already_connected`, `command_missing`, `manual` or `failed`. It asks no question, and it changes nothing without `--yes`. The output of a client command goes to stderr. (#19)
- After a change, `plug` prints one prompt to try and the command that adds the Taskade skills. For Claude Desktop, it prints the prompt after the steps. (#19)
- `doctor` sends the header `User-Agent: taskade-cli/<version>` with each request. (#19)

### Changed

- The last line of a failed `doctor` no longer promises a `Next:` line. Some failed checks have none. (#19)

### Fixed

- With `--token`, `plug` masks the token in the output of a client command. This closes the known issue of 0.2.4. (#19)
- `plug claude-code` and `doctor` follow `CLAUDE_CONFIG_DIR`, which moves the user file of Claude Code. With this variable, `doctor` found no server in a client that had one. (#19)
- `plug codex` says that the server is added when `codex mcp add` adds it and then the sign-in fails. (#19)
- `plug claude-code` says that the old entry is removed when `claude mcp add` fails after the removal. With `--json`, `next` gives the command that adds the new entry. (#19)
- `plug claude-desktop` no longer crashes when the clipboard command ends before it reads the URL. (#19)

## 0.2.4

Versions 0.2.1, 0.2.2 and 0.2.3 were never published to npm. This version carries their changes too.

### Fixed

- `plug` masks the token of an old `taskade` entry of the local package `@taskade/mcp-server`. That entry keeps the token in `env.TASKADE_API_KEY`, with no `Bearer` word, and `plug` printed it in full. (#17)
- An error about a wrong option or word on the command line masks a token in it. The CLI repeated the option or the word in full. (#17)
- `doctor` refuses a `TASKADE_TOKEN` that holds a space or a line break, and sends no request with it. With a line break inside, `doctor` printed the full token in an error. (#17)
- `doctor` masks a token in the URL of a config entry, also with `--json`. (#17)

### Known issue

- With `--token`, a client command that prints the header that it stores still shows the full token. Claude Code masks it since 2.1.161.

## 0.2.3

Versions 0.2.1 and 0.2.2 were never published to npm. This version carries their changes too.

### Fixed

- `plug` and `doctor` read a JSON config file that starts with a byte order mark. `plug` keeps the mark when it writes the file. (#9)
- `doctor` finds the sign-in metadata of a server whose issuer has a path. An invalid issuer URL gives a failed check and no crash. (#11)

## 0.2.2

Version 0.2.1 was never published to npm. This version carries the text changes of 0.2.1 too.

### Changed

- The README links the open-source Taskade docs at docs.taskade.com.

### Fixed

- `doctor` no longer tells a user to buy a paid plan when the server answers 403 or lists no tools. The hosted MCP server works on every Taskade plan, Free included. The advice now points to the reason that the server gives, and says that a Free workspace needs a verified email address. (#12)

## 0.2.1

### Changed

- The README says that the hosted MCP server works on every Taskade plan, Free included. The README of 0.2.0 said that the server was part of every paid plan. That was false.
- The description and the README name Grok Build (formerly Cursor). The client name `cursor` and the config paths do not change.
- The README shows a banner and an animation at the top.
- The package has the keywords `ai-agents`, `mcp-server`, `model-context-protocol`, `remote-mcp`, `claude`, and `grok-build`.

The code does not change. The files in `bin/` and `src/` are the same as in 0.2.0.

## 0.2.0

### Added

- `plug <client>` connects Claude Code, Codex, Cursor, VS Code, or Claude Desktop to `https://www.taskade.com/mcp`. The default is the browser sign-in (OAuth), with no token.
- For Claude Code, Codex, and VS Code, `plug` shows the command of the client and runs it after a "y".
- For Cursor and for `vscode --project`, `plug` merges one `taskade` entry into the JSON config file. It shows a diff, writes a backup, writes atomically, keeps the file mode and the format of the rest of the file, and refuses a file that is not valid JSON.
- For Claude Desktop, `plug` prints the 3 steps for the Connectors screen and copies the URL to the clipboard.
- `plug` with no client lists the clients on the machine and changes nothing.
- `--yes`, `--print`, `--project`, and `--token`. `--token` reads a personal access token from `TASKADE_TOKEN` only, and never prints the full token.
- `doctor` checks the Node.js version, the server and its sign-in metadata, the token with an MCP `initialize` and `tools/list` request, and the client config files. `--json` prints the result as JSON. `--verbose` prints the tool names.
- `connect` is an alias of `plug`. `claude` is an alias of `claude-code`.
- `--version`.
- CI on Node.js 18, 20, 22, and 24 on Linux, and Node.js 22 on macOS and Windows.
- A release workflow that publishes to npm with provenance through npm trusted publishing.
- `SECURITY.md`.

### Changed

- `whoami` is now an alias of `doctor`. The old `whoami` called an API path that does not exist and always failed with 404.
- `plug` no longer asks for a token, and the default config holds no token.
- `npm test` lists the test files, so it works on every supported Node.js version.
- The copyright holder in `LICENSE` is TASKCADE INC.

### Removed

- `TASKADE_API_URL`. `TASKADE_MCP_URL` sets another server URL for tests.

## 0.1.0

- `plug [cursor|claude]` printed a config block with a personal access token.
- `whoami` called an API path that does not exist.
