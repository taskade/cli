// The MCP clients that this CLI supports, how to find them on the machine,
// and where each one keeps its MCP servers. Each client cites the public
// documentation that shows its config shape and file location.

import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { readConfig } from "./config-file.mjs";
import { exists, getEnv, homeDir, which } from "./system.mjs";

/**
 * @import { Io } from "./system.mjs"
 */

/**
 * One client. `remove` and `removeProject` tell how to remove the server from the user scope and from the project scope.
 * @typedef {{
 *   id: string,
 *   name: string,
 *   aliases: string[],
 *   project: boolean,
 *   token: boolean,
 *   remove: string,
 *   removeProject?: string,
 *   docs: string,
 *   detect: (io: Io) => boolean,
 * }} Client
 */

/**
 * One place where a client holds a Taskade server: a config file, or a plugin. `entry` comes from that file, so it can
 * hold each JSON value. A place has a `file` or a `plugin`. The type cannot say this, so `file` is loose.
 * `syntax` is true when the file is not valid JSON.
 * @typedef {{ label: string | null, entry?: any, file?: any, plugin?: string, error?: string, syntax?: boolean, missing?: boolean }} Place
 */

/**
 * An installed plugin that is on. `scope` gives the scope in which one of its servers works, or null.
 * @typedef {{ plugin: string, file: string, scope: (server: string) => string | null }} Plugin
 */

/**
 * A TOML table, or the data of a JSON file.
 * @typedef {Record<string, any>} Table
 */

export const SERVER_NAME = "taskade";
export const DEFAULT_SERVER_URL = "https://www.taskade.com/mcp";
// The command that runs this CLI. With -y, npx asks no question before a download.
export const RUN = "npx @taskade/cli";
export const RUN_NO_QUESTION = "npx -y @taskade/cli";
export const TOKEN_PAGE = "https://www.taskade.com/settings/api";
export const ISSUES_PAGE = "https://github.com/taskade/cli/issues";

/**
 * The server URL: TASKADE_MCP_URL, or the hosted Taskade server.
 * Only https is allowed, except for localhost and 127.0.0.1 (for tests).
 * @param {Io} io
 */
export function serverUrl(io) {
  const raw = getEnv(io.env, "TASKADE_MCP_URL") || DEFAULT_SERVER_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`TASKADE_MCP_URL is not a URL: ${raw}`);
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error(`The server URL must use https:// (http:// only for localhost or 127.0.0.1): ${raw}`);
  }
  return raw;
}

/**
 * `project` and `token` say if `plug` takes --project and --token for the client.
 * `remove` and `removeProject` tell how to remove the server. The CLI removes nothing itself.
 * `help --json` prints these facts, and the result of `applied` holds the text for its scope.
 * @type {Client[]}
 */
export const CLIENTS = [
  {
    id: "claude-code",
    name: "Claude Code",
    aliases: ["claude"],
    project: true,
    token: true,
    remove: `Run: claude mcp remove --scope user ${SERVER_NAME}`,
    removeProject: `Run: claude mcp remove --scope project ${SERVER_NAME}`,
    // Command, scopes, ~/.claude.json and .mcp.json: https://code.claude.com/docs/en/mcp
    docs: "https://code.claude.com/docs/en/mcp",
    detect: (io) => Boolean(which(io, "claude")),
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    aliases: [],
    project: false,
    token: false,
    remove: "Open Customize, then Connectors. In the menu of the Taskade connector, select Remove.",
    // A remote server is a custom connector in the app, not an entry in a file:
    // https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp
    docs: "https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp",
    detect: (io) => {
      if (io.platform === "darwin") return exists(join(homeDir(io), "Library", "Application Support", "Claude"));
      if (io.platform === "win32") {
        const appData = getEnv(io.env, "APPDATA");
        // @ts-expect-error The compiler does not see that `Boolean(appData)` is false for no value.
        return Boolean(appData) && exists(join(appData, "Claude"));
      }
      return false;
    },
  },
  {
    id: "cursor",
    // The editor has a new name. The id, the command and the config paths keep the old one.
    name: "Grok Build (formerly Cursor)",
    aliases: ["grok-build"],
    project: true,
    token: true,
    // A new file has no backup copy, so the text names only the step that always works. `backup` in the result names the copy.
    remove: `Delete the ${SERVER_NAME} entry from ~/.cursor/mcp.json.`,
    removeProject: `Delete the ${SERVER_NAME} entry from .cursor/mcp.json in the project folder.`,
    // ~/.cursor/mcp.json and .cursor/mcp.json, a remote server has "url": https://cursor.com/docs/context/mcp
    docs: "https://cursor.com/docs/context/mcp",
    detect: (io) => Boolean(which(io, "cursor")) || exists(join(homeDir(io), ".cursor")),
  },
  {
    id: "codex",
    name: "Codex",
    aliases: [],
    project: false,
    token: true,
    remove: `Run: codex mcp remove ${SERVER_NAME}`,
    // `codex mcp add <name> --url`, `codex mcp login`, ~/.codex/config.toml: https://developers.openai.com/codex/mcp
    // --bearer-token-env-var: https://github.com/openai/codex/blob/main/codex-rs/cli/src/mcp_cmd.rs
    docs: "https://developers.openai.com/codex/mcp",
    detect: (io) => Boolean(which(io, "codex")),
  },
  {
    id: "vscode",
    name: "VS Code",
    aliases: ["code"],
    project: true,
    token: true,
    remove: `Run MCP: Open User Configuration, then delete the ${SERVER_NAME} entry.`,
    removeProject: `Delete the ${SERVER_NAME} entry from .vscode/mcp.json in the project folder.`,
    // .vscode/mcp.json with "servers" and "type": "http", and `code --add-mcp`:
    // https://code.visualstudio.com/docs/copilot/reference/mcp-configuration
    docs: "https://code.visualstudio.com/docs/copilot/reference/mcp-configuration",
    detect: (io) => Boolean(which(io, "code")),
  },
];

/** The one client whose id is not the name of its product. */
export const CURSOR_NOTE = "The client cursor is Grok Build (formerly Cursor).";

/**
 * Find a client by its id or an alias. The case of the letters does not matter, so "Cursor" is the client cursor.
 * @param {string | undefined} name
 */
export function findClient(name) {
  const word = (name || "").toLowerCase();
  return CLIENTS.find((c) => c.id === word || c.aliases.includes(word)) || null;
}

/**
 * The entry that each client keeps for the Taskade server.
 * @param {string} clientId
 * @param {string} url
 * @param {string | null} [token]
 */
export function expectedEntry(clientId, url, token) {
  const headers = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
  switch (clientId) {
    case "claude-code":
    case "vscode":
      return { type: "http", url, ...headers };
    case "cursor":
      return { url, ...headers };
    case "codex":
      return token ? { url, bearer_token_env_var: "TASKADE_TOKEN" } : { url };
    default:
      return null;
  }
}

/**
 * The user file of Claude Code. CLAUDE_CONFIG_DIR moves it: https://code.claude.com/docs/en/claude-directory
 * Claude Code does not expand "~", so a relative folder starts at the current folder.
 * @param {Io} io
 */
export function claudeUserFile(io) {
  return resolve(io.cwd, getEnv(io.env, "CLAUDE_CONFIG_DIR") || homeDir(io), ".claude.json");
}

/** @param {Io} io */
export function codexConfigFile(io) {
  return join(getEnv(io.env, "CODEX_HOME") || join(homeDir(io), ".codex"), "config.toml");
}

/**
 * Read the [mcp_servers.taskade] table of a Codex config.toml.
 * Reads only the plain `key = "value"` lines that this CLI compares.
 * @param {string} file
 */
export function readCodexEntry(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*\[\s*mcp_servers\.(taskade|"taskade")\s*\]\s*(#.*)?$/.test(l));
  if (start === -1) return null;
  /** @type {Record<string, string>} */
  const entry = {};
  for (const line of lines.slice(start + 1)) {
    if (/^\s*\[/.test(line)) break;
    const m = /^\s*([A-Za-z_]+)\s*=\s*"([^"]*)"\s*(#.*)?$/.exec(line);
    if (m && (m[1] === "url" || m[1] === "bearer_token_env_var")) entry[m[1]] = m[2];
  }
  return entry;
}

/**
 * @param {string} file
 * @param {string} key
 */
function jsonEntry(file, key) {
  const config = readConfig(file, key);
  if (!config.exists) return { file, missing: true };
  if (config.error) return { file, error: config.error, syntax: config.syntax };
  return { file, entry: config.data[key]?.[SERVER_NAME] };
}

/**
 * The text of a file, or "" when it is missing or not a file.
 * @param {string} file
 */
function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/**
 * One form of a path for a comparison. A folder name with an accent can have two Unicode forms.
 * @param {string} a
 * @param {string} b
 */
function samePath(a, b) {
  return a.normalize("NFC") === b.normalize("NFC");
}

/**
 * The folders from the root of the git checkout down to `dir`, and the root of the main checkout.
 * In a worktree, .git is a file that names a folder in the .git folder of the main checkout, and that folder
 * names the worktree. With no git, `dir` stands alone.
 * @param {string} dir
 */
function checkout(dir) {
  const folders = [];
  for (let at = dir; at !== dirname(at); at = dirname(at)) {
    folders.unshift(at);
    const git = join(at, ".git");
    if (!exists(git)) continue;
    /** @type {string[]} */
    const [, link, main] = /^gitdir: ((.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+?)\s*$/.exec(readText(git)) || [];
    const isWorktree = link && samePath(resolve(at, link, readText(resolve(at, link, "gitdir")).trim()), git);
    return { folders, main: isWorktree ? resolve(at, main) : at };
  }
  return { folders: [dir], main: dir };
}

/**
 * Compare two server URLs without a slash at the end.
 * @param {unknown} a
 * @param {unknown} b
 */
export function sameUrl(a, b) {
  return typeof a === "string" && typeof b === "string" && a.replace(/\/$/, "") === b.replace(/\/$/, "");
}

/**
 * The servers in the server file of a plugin, by name. A .mcp.json file can hold them with no "mcpServers" key.
 * @param {string} file
 * @returns {Table}
 */
function serversOf(file) {
  const data = readConfig(file).data || {};
  return data.mcpServers ?? (file.endsWith(".mcp.json") ? data : {});
}

/**
 * The installed plugins of Claude Code that are on in this folder. `scope` gives the scope in which a server works, or null.
 * Settings files, install records and scopes: https://code.claude.com/docs/en/plugins/loading
 * The local file of a git repository: https://code.claude.com/docs/en/settings
 * `claude plugin list --json` is not used: it starts Claude Code, which can write to its config,
 * and it also reports a plugin that is installed only for another folder.
 * @param {Io} io
 * @returns {Plugin[]}
 */
function claudePlugins(io) {
  const dir = resolve(io.cwd, getEnv(io.env, "CLAUDE_CONFIG_DIR") || join(homeDir(io), ".claude"));
  // Claude Code expands "~" in this variable, but not in CLAUDE_CONFIG_DIR.
  const cache = getEnv(io.env, "CLAUDE_CODE_PLUGIN_CACHE_DIR")?.replace(/^~(?=$|[\\/])/, () => homeDir(io));
  const root = resolve(io.cwd, cache || join(dir, "plugins"));
  // The folders and the worktrees of one repository are one project.
  const project = checkout(io.cwd).main;
  // They share the local file of the main checkout, but not on Windows, and not when that is the home folder.
  const home = exists(homeDir(io)) ? realpathSync(homeDir(io)) : homeDir(io);
  const shared = io.platform !== "win32" && !samePath(project, home);
  // A later file overrides an earlier one, plugin by plugin.
  const settings = [
    ["user", join(dir, "settings.json")],
    ["project", join(io.cwd, ".claude", "settings.json")],
    ["local", join(io.cwd, ".claude", "settings.local.json")],
    ["local", join(shared ? project : io.cwd, ".claude", "settings.local.json")],
  ].map(([label, file]) => ({ label, plugins: readConfig(file, "enabledPlugins").data?.enabledPlugins || {} }));
  const enabled = Object.assign({}, ...settings.map((s) => s.plugins));
  const installed = readConfig(join(root, "installed_plugins.json"), "plugins").data?.plugins || {};
  // The servers that the user turned off for this project with /mcp. On Windows, the key has forward slashes.
  const projectKey = (io.platform === "win32" ? project.replaceAll("\\", "/") : project).normalize("NFC");
  /** @type {unknown[]} */
  const off = [].concat(readConfig(claudeUserFile(io), "projects").data?.projects?.[projectKey]?.disabledMcpServers);
  const plugins = [];
  for (const id of Object.keys(enabled).filter((key) => enabled[key] === true)) {
    const installs = [installed[id]].flat().filter((i) => typeof i?.installPath === "string");
    // An install with a projectPath works only in that project.
    const install = installs.find((i) => !i.projectPath) || installs.find((i) => samePath(checkout(String(i.projectPath)).main, project));
    if (!install) continue;
    // "user" means all projects: the install has no projectPath, and the user file turns the plugin on.
    // @ts-expect-error This loop reads only a plugin that a settings file turns on, so `find` returns that file.
    const label = install.projectPath ? install.scope || "project" : settings.find((s) => s.plugins[id] === true).label;
    const name = readConfig(join(install.installPath, ".claude-plugin", "plugin.json")).data?.name || id.split("@")[0];
    /** @param {string} server */
    const scope = (server) => (off.includes(`plugin:${name}:${server}`) ? null : label);
    plugins.push({ plugin: id, file: join(install.installPath, ".mcp.json"), scope });
  }
  return plugins;
}

/**
 * A TOML table is an object with no prototype, so that a file can use each name as a key.
 * @param {unknown} value
 * @returns {value is Table}
 */
function isTable(value) {
  return typeof value === "object" && value !== null;
}

/**
 * Add the values of a config.toml to `config`, so that a later file overrides an earlier one.
 * It reads the tables, also the ones inside one line, and the strings, `true` and `false`. Each other value is null.
 * @param {Table} config
 * @param {string} file
 */
function addToml(config, file) {
  // A string, a comment, the end of a line, a mark, or a word.
  const tokens = readText(file).match(/"""[^]*?"""|'''[^]*?'''|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|#[^\n]*|\n|[[\]{},=.]|[^\s[\]{},=.#"']+/g) || [];
  let i = 0;
  const skipSpace = () => {
    while (tokens[i] === "\n" || tokens[i]?.startsWith("#")) i++;
  };
  const string = (token = "") => {
    if (/^("""|''')/.test(token)) return token.slice(3, -3);
    if (!token.startsWith('"')) return token.replace(/^'(.*)'$/, "$1");
    try {
      return JSON.parse(token);
    } catch {
      return token.slice(1, -1);
    }
  };
  const readKey = () => {
    const path = [string(tokens[i++])];
    while (tokens[i] === ".") path.push(string(tokens[(i += 2) - 1]));
    return path;
  };
  /**
   * @param {Table} table
   * @param {string[]} path
   * @returns {Table}
   */
  const open = (table, path) => path.reduce((at, key) => (at[key] = isTable(at[key]) ? at[key] : Object.create(null)), table);
  /**
   * @param {Table} table
   * @param {string[]} path
   * @param {unknown} value
   */
  const put = (table, path, value) => {
    if (isTable(value)) {
      const inner = open(table, path);
      for (const [key, item] of Object.entries(value)) put(inner, [key], item);
    } else {
      // @ts-expect-error A key has one name or more, so `at` returns a name.
      open(table, path.slice(0, -1))[path.at(-1)] = value;
    }
  };
  /** @param {Table} table */
  const readPair = (table) => {
    const path = readKey();
    if (tokens[i] !== "=") return;
    i++;
    put(table, path, readValue());
  };
  /** @returns {any} */
  const readValue = () => {
    const token = tokens[i++];
    if (token === "true" || token === "false") return token === "true";
    if (token !== "{" && token !== "[") return /^["']/.test(token) ? string(token) : null;
    const table = Object.create(null);
    for (skipSpace(); i < tokens.length && tokens[i] !== "}" && tokens[i] !== "]"; skipSpace()) {
      if (tokens[i] === ",") i++;
      else if (token === "{") readPair(table);
      else readValue();
    }
    i++;
    return token === "{" ? table : null;
  };
  let table = config;
  for (skipSpace(); i < tokens.length; skipSpace()) {
    if (tokens[i] !== "[") readPair(table);
    else if (tokens[++i] === "[") table = Object.create(null); // An array of tables.
    else table = open(config, readKey());
    while (i < tokens.length && tokens[i] !== "\n") i++;
  }
  return config;
}

/**
 * Compare two versions as Codex does: as SemVer, or as plain text when one of them is not a SemVer version.
 * The key of a version sorts as text: all numbers have the same length, a word comes after a number,
 * and a release ("~") comes after its pre-releases ("-").
 * @param {string} a
 * @param {string} b
 */
export function compareVersions(a, b) {
  /** @param {string} number */
  const pad = (number) => number.padStart(20, "0");
  /** @param {string} version */
  const key = (version) => {
    const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\dA-Za-z.-]+))?(?:\+[\dA-Za-z.-]+)?$/.exec(version);
    if (!match) return null;
    const pre = match[4]?.split(".").map((part) => (/^\d+$/.test(part) ? `0${pad(part)}` : `1${part}`));
    return match.slice(1, 4).map(pad).join(".") + (pre ? `-${pre.join(" ")}` : "~");
  };
  /**
   * @param {string} x
   * @param {string} y
   */
  const order = (x, y) => (x < y ? -1 : Number(x > y));
  const [x, y] = [key(a), key(b)];
  return (x && y && order(x, y)) || order(a, b);
}

/**
 * The folder of an installed Codex plugin: the version "local", or the highest version.
 * @param {string} dir
 */
function codexPluginRoot(dir) {
  let versions;
  try {
    versions = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return null;
  }
  if (!versions.length) return null;
  // @ts-expect-error The list is not empty here, so `at` returns a version.
  return join(dir, versions.includes("local") ? "local" : versions.sort(compareVersions).at(-1));
}

/**
 * The installed plugins of Codex that are on in this folder. `scope` gives the scope in which a server works, or null.
 * config.toml tables, plugin formats and the plugin cache: https://developers.openai.com/plugins/build/plugins
 * @param {Io} io
 * @returns {Plugin[]}
 */
function codexPlugins(io) {
  const file = resolve(io.cwd, codexConfigFile(io));
  const user = addToml(Object.create(null), file);
  const here = addToml(Object.create(null), file);
  // Codex adds each .codex/config.toml from the root of the checkout down to this folder, when the user trusts the project.
  const { folders, main } = checkout(io.cwd);
  // On Windows, Codex writes the folder of a project in lower case.
  /** @param {string} folder */
  const key = (folder) => (io.platform === "win32" ? folder.toLowerCase() : folder);
  const trust = new Map(Object.entries(user.projects || {}).map(([folder, project]) => [key(folder), project?.trust_level]));
  /** @param {string} folder */
  const trusted = (folder) => [folder, folders[0], main].map((f) => trust.get(key(f))).find(Boolean) === "trusted";
  for (const folder of folders.filter(trusted)) addToml(here, join(folder, ".codex", "config.toml"));
  // A plugin in the config is on until a key turns off the plugin, one of its servers, or all plugins.
  /**
   * @param {Table} config
   * @param {string} id
   * @param {string} [server]
   */
  const isOn = (config, id, server) => {
    const plugin = config.plugins?.[id];
    // @ts-expect-error With no `server`, this line reads the key "undefined", which a file has only by accident.
    return isTable(plugin) && config.features?.plugins !== false && plugin.enabled !== false && plugin.mcp_servers?.[server]?.enabled !== false;
  };
  const plugins = Object.keys(here.plugins || {}).sort().flatMap((id) => {
    const [name, marketplace] = id.split("@");
    const root = marketplace && codexPluginRoot(join(dirname(file), "plugins", "cache", marketplace, name));
    if (!root) return [];
    // Codex reads mcp.json of a plugin in the Agent Plugins format, and .mcp.json of each other plugin.
    const schema = readConfig(join(root, "plugin.json")).data?.$schema;
    const servers = join(root, /^https:\/\/agent-plugins\.org\/schemas\//.test(schema) ? "mcp.json" : ".mcp.json");
    return [{ id, file: servers, names: Object.keys(serversOf(servers)) }];
  });
  // Two plugins can use one server name. The first plugin that is on holds it, also when its own server is off.
  // An entry with this name hides the servers of all plugins.
  /**
   * @param {Table} config
   * @param {string} id
   * @param {string} server
   */
  const gives = (config, id, server) =>
    !config.mcp_servers?.[server] && isOn(config, id, server) && plugins.find((p) => isOn(config, p.id) && p.names.includes(server))?.id === id;
  return plugins.map(({ id, file }) => ({
    plugin: id,
    file,
    scope: (server) => (!gives(here, id, server) ? null : gives(user, id, server) ? "user" : "project"),
  }));
}

/**
 * The servers at `url` that a plugin gives to Claude Code or Codex in this folder. Read only.
 * It compares the URL and not the plugin id, because more than one plugin holds the Taskade server.
 * It reads the server file of a plugin, and no server inside its manifest. The Taskade plugins have none there.
 * Returns a list of { plugin, label, entry }. With the label "user", the server is on for all projects.
 * @param {Io} io
 * @param {string} clientId
 * @param {string} [url]
 * @returns {Place[]}
 */
export function pluginServers(io, clientId, url) {
  const find = { "claude-code": claudePlugins, codex: codexPlugins }[clientId];
  if (!find || !url) return [];
  return find(io).flatMap(({ plugin, file, scope }) => {
    const found = Object.entries(serversOf(file)).find(([name, server]) => sameUrl(server?.url, url) && scope(name));
    return found ? [{ plugin, label: scope(found[0]), entry: found[1] }] : [];
  });
}

/**
 * Every place where a client can hold a Taskade server entry. Read only.
 * Returns a list of { file, entry, error, syntax, missing, label }.
 * @param {Io} io
 * @param {string} clientId
 * @returns {Place[]}
 */
export function clientEntries(io, clientId) {
  const home = homeDir(io);
  switch (clientId) {
    case "claude-code": {
      const user = jsonEntry(claudeUserFile(io), "mcpServers");
      const found = [{ ...user, label: "user" }];
      const config = readConfig(claudeUserFile(io), "mcpServers");
      const local = config.data?.projects?.[io.cwd]?.mcpServers?.[SERVER_NAME];
      if (local) found.push({ file: claudeUserFile(io), entry: local, label: "local" });
      found.push({ ...jsonEntry(join(io.cwd, ".mcp.json"), "mcpServers"), label: "project" });
      return found;
    }
    case "cursor":
      return [
        { ...jsonEntry(join(home, ".cursor", "mcp.json"), "mcpServers"), label: "user" },
        { ...jsonEntry(join(io.cwd, ".cursor", "mcp.json"), "mcpServers"), label: "project" },
      ];
    case "codex": {
      const file = codexConfigFile(io);
      // Codex loads each form of TOML: https://developers.openai.com/codex/mcp
      // readCodexEntry reads only the lines that `plug` compares, so it does not find an entry in another form.
      const server = addToml(Object.create(null), file).mcp_servers?.[SERVER_NAME];
      const entry = isTable(server)
        ? { url: server.url, bearer_token_env_var: server.bearer_token_env_var, headers: { ...server.env_http_headers, ...server.http_headers } }
        : undefined;
      return [{ file, entry, missing: !exists(file), label: "user" }];
    }
    case "vscode":
      return [{ ...jsonEntry(join(io.cwd, ".vscode", "mcp.json"), "servers"), label: "project" }];
    default:
      return [];
  }
}
