# taskade-cli

This package is an alias of the official Taskade CLI, [`@taskade/cli`](https://www.npmjs.com/package/@taskade/cli). Taskade publishes it so that the name runs the official tool.

```bash
npx taskade-cli plug
npx taskade-cli doctor
```

| Command | Official command | What it does |
| --- | --- | --- |
| `npx taskade-cli plug` | `npx @taskade/cli plug` | Lists the AI clients on your machine and the command that connects each one to the hosted Taskade MCP server. Changes nothing. |
| `npx taskade-cli doctor` | `npx @taskade/cli doctor` | Checks why a connection fails. Gives the next step when it knows one. Changes nothing. |

The clients are Claude Code, Codex, Grok Build (formerly Cursor), VS Code and Claude Desktop. The hosted server, `https://www.taskade.com/mcp`, uses OAuth sign-in and works on every Taskade plan, Free included.

## Links

- The CLI, its options and its source: https://github.com/taskade/cli
- The hosted Taskade MCP server: https://www.taskade.com/docs/mcp
- The Taskade agent skills: https://github.com/taskade/skills
- The Taskade developer docs: https://www.taskade.com/docs

## License

MIT
