# Taskade

Taskade is a workspace for projects, AI agents and automations. Taskade Genesis builds a running app from one prompt.

```bash
npx taskade plug
```

This command lists the AI clients on your machine and the command that connects each one to your Taskade workspace. It changes nothing.

This package is the shortest way to run the official Taskade CLI, [`@taskade/cli`](https://www.npmjs.com/package/@taskade/cli), and the entry point to the Taskade developer packages. The CLI is its only dependency, and the package runs no code on install.

## Run the Taskade CLI

| Command | What it does |
| --- | --- |
| `npx taskade plug` | Lists the AI clients on your machine. Changes nothing. |
| `npx taskade plug claude-code` | Connects one client to the hosted Taskade MCP server. In a terminal, it shows the change and asks before it applies it. |
| `npx taskade doctor` | Checks why a connection fails. Gives the next step when it knows one. Changes nothing. |
| `npx taskade help` | Shows every command and option. |

The clients are `claude-code`, `codex`, `cursor` for Grok Build (formerly Cursor), `vscode` and `claude-desktop`.

In a script or an AI agent, write `npx -y taskade`. Then `npx` does not ask before it downloads the package. With no terminal, `plug <client>` only shows the change. Add `--yes` after the user agrees to it.

The command `npx @taskade/cli` runs the same CLI.

## Build with Taskade

| You want to | Use | Link |
| --- | --- | --- |
| Build an app from one prompt | Taskade Genesis | https://www.taskade.com/create |
| Use Taskade from Claude, ChatGPT, Codex, Grok Build (formerly Cursor) or VS Code | The hosted MCP server, with OAuth sign-in | https://www.taskade.com/mcp |
| Connect a client from a terminal | The CLI: `npx taskade plug` | https://www.npmjs.com/package/@taskade/cli |
| Use a client that runs only local MCP servers | `npx -y @taskade/mcp-server`, with a personal access token in `TASKADE_API_KEY` | https://www.npmjs.com/package/@taskade/mcp-server |
| Teach your AI agent how to work in Taskade | The agent skills: `npx skills add taskade/skills` | https://github.com/taskade/skills |
| Call the API from your code | The REST API, with OAuth 2.0 or a personal access token | https://www.taskade.com/docs |
| Read the API as OpenAPI | The Action API v2 spec | https://www.taskade.com/api/documentation/v2/json |
| React to events in Taskade | Signed webhooks | https://www.taskade.com/docs/guides/webhooks |
| Connect Taskade to other apps | The Taskade apps for Zapier and n8n | https://github.com/taskade/integrations |

## What you can do through the MCP server and the API

- **Projects and tasks** (MCP server and API): create, read, update, complete, move and assign tasks, and set dates, notes and custom fields.
- **AI agents** (MCP server and API): create an agent, add knowledge to it, and ask it a question.
- **Automations** (MCP server): create an automation, turn it on or off, run it, and read its runs. ChatGPT and Codex do not get the tools that create, change or run an automation. A webhook can also start an automation.
- **Taskade Genesis apps** (MCP server): ask Taskade EVE, the AI builder inside Taskade, to build an app, and read and edit the app files.

## Call the API

Create a personal access token at https://www.taskade.com/settings/api and set it as `TASKADE_API_KEY`. Then call the Action API v2 from an ES module, for example `list-workspaces.mjs`:

```js
import { apiBaseUrl } from 'taskade';

const response = await fetch(`${apiBaseUrl}/v2/listSpaces`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${process.env.TASKADE_API_KEY}`,
    'content-type': 'application/json',
  },
  body: '{}',
});
console.log(await response.json());
```

The authentication guide is at https://www.taskade.com/docs/getting-started/authentication.

## Use the links in your code

The package exports the links to the Taskade developer platform as constants, with TypeScript types:

```js
const { links, apiBaseUrl } = require('taskade');

links.docs;      // 'https://www.taskade.com/docs'
links.mcpServer; // 'https://www.taskade.com/mcp'
apiBaseUrl;      // 'https://www.taskade.com/api'
```

## FAQ

### What is Taskade Genesis?

Taskade Genesis builds a running app from one prompt. You describe the app, and Taskade EVE, the AI builder inside Taskade, makes it with AI agents, automations and a workspace as the data layer. Start at https://www.taskade.com/create.

### How do I connect Claude Code, Codex, Grok Build (formerly Cursor) or VS Code to Taskade?

Run the command for your client:

```bash
npx taskade plug claude-code
npx taskade plug codex
npx taskade plug cursor
npx taskade plug vscode
```

In a terminal, the command shows the change and asks you. After a "y", it adds the hosted Taskade MCP server, `https://www.taskade.com/mcp`, to the client. Then sign in to Taskade in your browser. For another client, add the same URL as a remote MCP server. The steps for each client are at https://www.taskade.com/docs/mcp.

An AI agent can also set itself up. Paste this line into it:

```text
Set up Taskade for me. Read and follow https://www.taskade.com/SKILL.md
```

### Do I need an API key?

No. The hosted MCP server uses OAuth, so you sign in with your Taskade account in the browser. You need a personal access token for these cases:

- The local server package `@taskade/mcp-server` reads it from `TASKADE_API_KEY`.
- Your own code sends it to the REST API. The REST API also accepts OAuth 2.0.
- A machine with no browser: set `TASKADE_TOKEN`, then add `--token` to `npx taskade plug <client>`.

### Does it work on the Free plan?

Yes. The hosted MCP server works on every Taskade plan, Free included. Each plan sets a daily number of MCP calls for each person. On Free, your account needs a verified email address. Compare the plans at https://www.taskade.com/pricing.

### Where is the API reference?

- Action API v2 (beta): https://www.taskade.com/api/documentation/v2
- Action API v2 as OpenAPI: https://www.taskade.com/api/documentation/v2/json
- REST API v1 as OpenAPI: https://www.taskade.com/api/documentation/v1/json
- Guides for the API, OAuth 2.0 and webhooks: https://www.taskade.com/docs

### Which Taskade package do I need?

- `taskade` or `@taskade/cli`: connect a client from a terminal and check the connection. Both run the same CLI.
- `@taskade/mcp-server`: run the MCP server on your computer, for a client that runs only local servers.
- No package: a client that connects to remote MCP servers needs only the URL `https://www.taskade.com/mcp`.

## Source and support

- Taskade CLI and this package (MIT): https://github.com/taskade/cli
- Taskade MCP server (MIT): https://github.com/taskade/mcp
- Taskade agent skills (MIT): https://github.com/taskade/skills
- Documentation: https://www.taskade.com/docs
- Help: https://help.taskade.com

Version 1 of this package was an unrelated library by another author. It stays available as `taskade@1`. From version 2, the name belongs to Taskade.

## License

MIT
