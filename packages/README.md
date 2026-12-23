# Entry package and alias packages

- These four packages hold no product code. Each one runs an official Taskade package under another npm name.
- `taskade` is the entry package: `npx taskade` runs `@taskade/cli`, and `require("taskade")` gives the links to the Taskade developer platform. `taskade-cli` is an alias of `@taskade/cli`. `taskade-mcp-server` and `taskade-mcp` are aliases of `@taskade/mcp-server`.
- They exist because people and AI agents type these names. Each name must run the official tool, not a package of another author.
- Each one imports `bin/cli.mjs` of the official package. Keep that file at that path, and do not hide it with an `exports` map.
- No workflow publishes them. A maintainer sets the version in `package.json`, then publishes each one by hand from its folder with `npm publish`.
