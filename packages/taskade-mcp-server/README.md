# taskade-mcp-server

This package is an alias of the official Taskade MCP server package, [`@taskade/mcp-server`](https://www.npmjs.com/package/@taskade/mcp-server). Taskade publishes it so that the name runs the official server.

## First choice: the hosted server

Most clients need no package. Add this URL to your MCP client as a remote server, then sign in with your Taskade account (OAuth):

```text
https://www.taskade.com/mcp
```

The hosted server needs no API key. It works on every Taskade plan, Free included. The command `npx @taskade/cli plug` shows how to add it to Claude Code, Codex, Grok Build (formerly Cursor) or VS Code.

## For a client that runs only local servers

Run the official package with a personal access token in `TASKADE_API_KEY`. Create the token at https://www.taskade.com/settings/api.

```json
{
  "mcpServers": {
    "taskade": {
      "command": "npx",
      "args": ["-y", "@taskade/mcp-server"],
      "env": {
        "TASKADE_API_KEY": "your-personal-access-token"
      }
    }
  }
}
```

The command `npx -y taskade-mcp-server` starts the same server.

## Links

- The Taskade MCP server, its tools and its source: https://github.com/taskade/mcp
- The setup for each client: https://www.taskade.com/docs/mcp
- The Taskade agent skills: https://github.com/taskade/skills
- The Taskade developer docs: https://www.taskade.com/docs

## License

MIT
