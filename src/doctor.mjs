// `taskade doctor`: answer "why does my connection fail?" in plain lines.
// It changes nothing on the machine. It sends TASKADE_TOKEN only to the
// server URL, and it never follows a redirect with the token.
//
// Sign-in discovery follows the MCP authorization spec:
// https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
// The token check follows the Streamable HTTP transport:
// https://modelcontextprotocol.io/specification/2025-06-18/basic/transports#streamable-http

import {
  CLIENTS,
  DEFAULT_SERVER_URL,
  RUN,
  RUN_NO_QUESTION,
  SERVER_NAME,
  TOKEN_PAGE,
  clientEntries,
  pluginServers,
  sameUrl,
  serverUrl,
} from "./clients.mjs";
import { JSON_RULE } from "./config-file.mjs";
import { redact } from "./plug.mjs";
import { getEnv, tildify } from "./system.mjs";

/**
 * @import { Options } from "./cli.mjs"
 * @import { Client } from "./clients.mjs"
 * @import { Io } from "./system.mjs"
 */

/**
 * The keys of a check that only --json shows. A check of a client has `client`, the id of the client.
 * `preview` is the `plug` command that shows the change. `signIn` is "unknown" when the entry is right.
 * @typedef {{ client?: string, preview?: string, signIn?: "unknown" }} Extra
 */

/**
 * What a check found. `CHECK_IDS` describes each one.
 * @typedef {"node_version" | "server_url" | "server_unreachable" | "server_answer" | "sign_in_metadata" | "authorization_server"
 *   | "token_unusable" | "token_refused" | "access_refused" | "token_check"
 *   | "client_not_found" | "entry_unknown" | "config_unreadable" | "wrong_address" | "entry_found" | "entry_missing"} CheckId
 */

/**
 * One check. `doctor --json` prints the checks in `checks`.
 * @typedef {{ group: "machine" | "server" | "token" | "clients", id: CheckId, status: "ok" | "fail" | "skip", message: string, next?: string } & Extra} Check
 */

/**
 * Add one check. `message` and `next` are a text or a list of sentences.
 * @typedef {(group: Check["group"], id: CheckId, status: Check["status"], message: string | string[], next?: string | string[], extra?: Extra) => void} Add
 */

/**
 * The object that `doctor --json` prints. `tools` is set only with --verbose and a token that works.
 * @typedef {{ ok: boolean, version?: string, server: string | null, checks: Check[], tools?: string[] }} DoctorResult
 */

/**
 * A JSON-RPC message that the CLI sends. A notification has no `id`.
 * @typedef {{ jsonrpc: string, id?: number, method: string, params?: object }} Message
 */

const PROTOCOL_VERSION = "2025-06-18";
const TIMEOUT_MS = 15000;

/**
 * Each `status` of a check, with the mark that starts its line in the text output.
 * `help --json` prints this list. Add no other status.
 */
export const STATUSES = [
  { status: "ok", mark: "ok", meaning: "The check passed. For a client, the entry points at the server. The CLI cannot see if the user signed in." },
  { status: "fail", mark: "fail", meaning: "The check failed. `next` gives the step when the CLI knows one." },
  { status: "skip", mark: "--", meaning: "The CLI did not do the check, or found no client or no entry. A `next` is then an offer, not an error." },
];

/**
 * Each `id` of a check, with its groups and the statuses that it can have. An agent reads `id` and `status`, and not the text.
 * `help --json` prints this list, and AGENTS.md holds the same rows. A name is public, so never rename one.
 * @type {{ id: CheckId, groups: Check["group"][], statuses: Check["status"][], meaning: string }[]}
 */
export const CHECK_IDS = [
  { id: "node_version", groups: ["machine"], statuses: ["ok", "fail"], meaning: "The version of Node.js." },
  { id: "server_url", groups: ["server"], statuses: ["fail"], meaning: "`TASKADE_MCP_URL` is not a URL that the CLI accepts." },
  { id: "server_unreachable", groups: ["server", "token"], statuses: ["fail"], meaning: "The CLI got no answer from the server. The network can be the cause." },
  { id: "server_answer", groups: ["server"], statuses: ["ok", "fail"], meaning: "The answer of the server to a request with no sign-in." },
  { id: "sign_in_metadata", groups: ["server"], statuses: ["ok", "fail"], meaning: "The sign-in metadata of the server." },
  { id: "authorization_server", groups: ["server"], statuses: ["ok", "fail"], meaning: "The metadata of the authorization server." },
  { id: "token_unusable", groups: ["token"], statuses: ["skip", "fail"], meaning: "`skip`: `TASKADE_TOKEN` is not set. `fail`: it holds a space or a line break." },
  { id: "token_refused", groups: ["token"], statuses: ["fail"], meaning: "The server does not accept the token. The user needs a new one." },
  { id: "access_refused", groups: ["token"], statuses: ["fail"], meaning: "The server accepts the token but gives no access or no tools. The email address or the plan can be the cause." },
  { id: "token_check", groups: ["token"], statuses: ["ok", "fail"], meaning: "`ok`: the token works. `fail`: the server gave another error for a request with the token." },
  { id: "client_not_found", groups: ["clients"], statuses: ["skip"], meaning: "The client is not on this machine." },
  { id: "entry_unknown", groups: ["clients"], statuses: ["skip"], meaning: "The CLI cannot read the servers of this client. Ask the user to look in the client." },
  { id: "config_unreadable", groups: ["clients"], statuses: ["fail"], meaning: "The CLI cannot read a config file of the client, or the file is not valid JSON." },
  { id: "wrong_address", groups: ["clients"], statuses: ["fail"], meaning: "The `taskade` entry points at another address." },
  { id: "entry_found", groups: ["clients"], statuses: ["ok"], meaning: "The `taskade` entry points at the server, or the CLI does not judge it, for example a local server. The CLI cannot see if the user signed in." },
  { id: "entry_missing", groups: ["clients"], statuses: ["skip"], meaning: "The client is on this machine, and the CLI found no `taskade` entry." },
];

/**
 * @param {Io} io
 * @param {Options} opts
 * @returns {Promise<number>}
 */
export async function doctor(io, opts) {
  /** @type {Check[]} */
  const checks = [];
  // The sentences of each check, for the terminal. The result object holds one text for `message` and for `next`.
  /** @type {{ message: string[], next: string[] }[]} */
  const layout = [];
  /**
   * `message` and `next` are a text or a list of sentences.
   * `extra` holds the keys that only --json shows: `client`, `preview` and `signIn`.
   * Inside, both are `any`: for the compiler, the empty list has the type never[], which takes no text.
   * @type {Add}
   */
  const add = (group, id, status, /** @type {any} */ message, /** @type {any} */ next, extra) => {
    const one = (/** @type {any} */ text) => [].concat(text).join(" ");
    checks.push({ group, id, status, message: one(message), ...(next ? { next: one(next) } : {}), ...extra });
    layout.push({ message: [].concat(message), next: [].concat(next || []) });
  };
  /** @type {string[] | undefined} */
  let tools;

  let url;
  try {
    url = serverUrl(io);
  } catch (err) {
    add("server", "server_url", "fail", err.message, "Unset TASKADE_MCP_URL, or set it to an https:// URL.");
  }

  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 18) add("machine", "node_version", "ok", `Node.js ${process.version}. This CLI needs Node.js 18 or later.`);
  else add("machine", "node_version", "fail", `Node.js ${process.version} is too old.`, "Install Node.js 18 or later.");

  if (url) {
    await checkServer(url, add, io);
    const token = (getEnv(io.env, "TASKADE_TOKEN") || "").trim();
    if (!token) {
      add("token", "token_unusable", "skip", ["TASKADE_TOKEN is not set, so the token check is skipped.", "Clients that sign in need no token."]);
    } else if (/\s/.test(token)) {
      add("token", "token_unusable", "fail", "TASKADE_TOKEN holds a space or a line break.", "Set TASKADE_TOKEN to the token only.");
    } else {
      tools = await checkToken(url, token, add, io.version);
    }
  }

  for (const client of CLIENTS) checkClient(io, client, add, url);

  const ok = checks.every((c) => c.status !== "fail");
  if (opts.json) {
    /** @type {DoctorResult} */
    const result = { ok, version: io.version, server: url || null, checks };
    if (opts.verbose && tools) result.tools = tools;
    io.stdout.write(redact(JSON.stringify(result, null, 2)) + "\n");
    return ok ? 0 : 1;
  }

  const out = (text = "") => io.stdout.write(redact(text) + "\n");
  // A text that fits in 80 columns stays on one line. A longer text gets one line for each sentence, under the first one.
  /**
   * @param {string} start
   * @param {string[]} sentences
   */
  const lines = (start, sentences) => {
    const text = start + sentences.join(" ");
    out(text.length <= 80 ? text : start + sentences.join("\n" + " ".repeat(start.length)));
  };
  const mark = Object.fromEntries(STATUSES.map((s) => [s.status, s.mark.padEnd(4)]));
  out(`Taskade doctor${url ? ` (server: ${url})` : ""}`);
  /** @type {string | null} */
  let group = null;
  checks.forEach((c, i) => {
    if (c.group !== group) {
      out();
      if (c.group === "clients") out("Clients (read only):");
      group = c.group;
    }
    lines(`${mark[c.status]}  `, layout[i].message);
    if (c.next) lines("      Next: ", layout[i].next);
    if (c.group === "token" && c.status === "ok" && opts.verbose && tools) {
      for (const name of tools) out(`      - ${name}`);
    }
  });
  out();
  if (ok) {
    out("Every check passed.");
  } else {
    out("A check failed. Read each fail line.");
    out("A Next line gives the step when the CLI knows one.");
  }
  return ok ? 0 : 1;
}

/** @param {any} err */
function describeError(err) {
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return `no answer in ${TIMEOUT_MS / 1000} seconds`;
  const cause = err?.cause?.code || err?.cause?.message;
  // "fetch failed" is the text of Node.js for each network error. The cause tells them apart.
  const message = err?.message === "fetch failed" ? "no connection" : err?.message;
  return cause ? `${message} (${cause})` : String(message || err);
}

/** @param {Response} res */
async function readError(res) {
  const text = await res.text().catch(() => "");
  try {
    const body = JSON.parse(text);
    const message = body.error?.message || body.error_description || body.message || body.error;
    if (typeof message === "string") return message;
  } catch {
    // Not JSON: show the text.
  }
  return text.trim().slice(0, 200) || res.statusText || "no message";
}

/**
 * Send one request. Every request of `doctor` goes through here, so each one names the CLI and has a time limit.
 * @param {string} target
 * @param {string | undefined} version
 * @param {RequestInit} init
 */
function request(target, version, { headers, ...init }) {
  return fetch(target, {
    ...init,
    headers: { "User-Agent": `taskade-cli/${version || "0.0.0"}`, ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * Get a JSON object. The JSON value null, a list, a text or a number is an error.
 * @param {string} target
 * @param {string | undefined} version
 * @returns {Promise<Record<string, unknown>>}
 */
async function getJson(target, version) {
  const res = await request(target, version, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${target} answered ${res.status}`);
  /** @type {any} */
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`${target} did not return JSON`);
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new Error(`${target} did not return a JSON object`);
  return data;
}

/**
 * @param {string | undefined} version
 * @returns {Message}
 */
function initializeBody(version) {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "taskade-cli", version: version || "0.0.0" },
    },
  };
}

/**
 * @param {string} url
 * @param {Add} add
 * @param {Io} io
 */
async function checkServer(url, add, io) {
  const next = "Check your network, proxy, or firewall, then run doctor again.";
  let res;
  try {
    res = await request(url, io.version, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify(initializeBody(io.version)),
      redirect: "manual",
    });
  } catch (err) {
    add("server", "server_unreachable", "fail", `Cannot reach ${url}: ${describeError(err)}.`, next);
    return;
  }
  await res.body?.cancel().catch(() => {});
  const header = res.headers.get("www-authenticate") || "";
  const match = /resource_metadata="([^"]+)"/i.exec(header);
  if (res.status !== 401 || !match) {
    add(
      "server",
      "server_answer",
      "fail",
      [
        "Without sign-in the server must answer 401 and name its sign-in metadata.",
        `It answered ${res.status}${match ? "" : " with no resource_metadata"}.`,
      ],
      ["Check the server URL.", "The hosted server is https://www.taskade.com/mcp."],
    );
    return;
  }
  add("server", "server_answer", "ok", ["The server answers.", "Without sign-in it returns 401 and names its sign-in metadata."]);

  let resource;
  try {
    resource = await getJson(match[1], io.version);
  } catch (err) {
    add("server", "sign_in_metadata", "fail", `Cannot read the sign-in metadata: ${describeError(err)}.`, next);
    return;
  }
  const servers = resource.authorization_servers;
  if (typeof resource.resource !== "string" || !Array.isArray(servers) || typeof servers[0] !== "string") {
    add("server", "sign_in_metadata", "fail", `The sign-in metadata at ${match[1]} lacks "resource" or "authorization_servers".`);
    return;
  }
  if (resource.resource.replace(/\/$/, "") !== url.replace(/\/$/, "")) {
    add(
      "server",
      "sign_in_metadata",
      "fail",
      [`The sign-in metadata names ${resource.resource}, not ${url}.`, "Clients refuse to sign in for it."],
      "Use the URL that the metadata names.",
    );
    return;
  }
  add("server", "sign_in_metadata", "ok", `Sign-in metadata: ${match[1]}`);

  let issuer;
  try {
    issuer = new URL(servers[0]);
  } catch {
    add("server", "sign_in_metadata", "fail", `The sign-in metadata at ${match[1]} has an invalid authorization_servers URL: ${servers[0]}.`);
    return;
  }
  const suffix = issuer.pathname === "/" ? "" : issuer.pathname.replace(/\/+$/, "");
  const candidates = [
    `${issuer.origin}/.well-known/oauth-authorization-server${suffix}`,
    `${issuer.origin}/.well-known/openid-configuration${suffix}`,
    ...(suffix ? [`${issuer.origin}${suffix}/.well-known/openid-configuration`] : []),
  ];
  let meta;
  let metaUrl;
  for (const candidate of candidates) {
    try {
      meta = await getJson(candidate, io.version);
      metaUrl = candidate;
      break;
    } catch {
      // Try the next well-known path.
    }
  }
  if (!meta) {
    add("server", "authorization_server", "fail", `Cannot read the authorization server metadata of ${servers[0]}.`, next);
    return;
  }
  const missing = ["issuer", "authorization_endpoint", "token_endpoint"].filter((k) => typeof meta[k] !== "string");
  const methods = meta.code_challenge_methods_supported;
  if (!Array.isArray(methods) || !methods.includes("S256")) missing.push("code_challenge_methods_supported with S256");
  if (!meta.registration_endpoint && meta.client_id_metadata_document_supported !== true) missing.push("registration_endpoint");
  if (missing.length) {
    add("server", "authorization_server", "fail", `The authorization server metadata at ${metaUrl} lacks: ${missing.join(", ")}.`);
    return;
  }
  add("server", "authorization_server", "ok", `Authorization server: ${metaUrl}`);
}

/**
 * Read the JSON-RPC answer with `id` from a JSON body or an event stream.
 * @param {Response} res
 * @param {number} id
 * @returns {Promise<any>}
 */
async function readAnswer(res, id) {
  const type = res.headers.get("content-type") || "";
  if (type.includes("text/event-stream")) {
    // @ts-expect-error A response with no body ends in the `catch` of the caller, which adds the fail line.
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n?/g, "\n");
      if (done) buffer += "\n\n";
      let end;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = event
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).replace(/^ /, ""))
          .join("\n");
        let message;
        try {
          message = JSON.parse(data);
        } catch {
          continue;
        }
        const found = [].concat(message).find((/** @type {any} */ m) => m && m.id === id);
        if (found) {
          reader.cancel().catch(() => {});
          return found;
        }
      }
      if (done) throw new Error("the event stream ended with no answer");
    }
  }
  /** @type {any} */
  const body = await res.json();
  const found = [].concat(body).find((/** @type {any} */ m) => m && m.id === id);
  if (!found) throw new Error("the answer holds no JSON-RPC response");
  return found;
}

/**
 * @param {string} url
 * @param {string} token
 * @param {Add} add
 * @param {string | undefined} version
 * @returns {Promise<string[] | undefined>}
 */
async function checkToken(url, token, add, version) {
  /** @type {string | null} */
  let sessionId = null;
  // The server names the version, so it can be each JSON value.
  /** @type {any} */
  let protocol = null;
  /** @param {Message} body */
  const post = (body) => {
    /** @type {Record<string, string>} */
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    };
    if (sessionId) headers["Mcp-Session-Id"] = sessionId;
    if (protocol) headers["MCP-Protocol-Version"] = protocol;
    return request(url, version, { method: "POST", headers, body: JSON.stringify(body), redirect: "manual" });
  };

  /**
   * Send one request and return its JSON-RPC answer, or null after a failed check.
   * @param {Message} body
   * @param {string} step
   * @returns {Promise<any>}
   */
  const call = async (body, step) => {
    let res;
    try {
      res = await post(body);
    } catch (err) {
      add("token", "server_unreachable", "fail", `Cannot reach the server for ${step}: ${describeError(err)}.`);
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      add("token", "token_check", "fail", [`The server answered ${step} with a redirect (${res.status}).`, "The CLI does not send the token on."]);
      return null;
    }
    if (res.status === 401) {
      add(
        "token",
        "token_refused",
        "fail",
        `The server refused the token (401: ${await readError(res)}).`,
        `Create a new token at ${TOKEN_PAGE} and set TASKADE_TOKEN to it.`,
      );
      return null;
    }
    if (res.status === 403) {
      add(
        "token",
        "access_refused",
        "fail",
        `The server accepted the token but refused access (403: ${await readError(res)}).`,
        [
          "Act on the reason above.",
          "On a Free workspace, verify your email address.",
          "If the reason names the plan, check the plan of the workspace in Taskade.",
        ],
      );
      return null;
    }
    if (!res.ok) {
      add("token", "token_check", "fail", `The server answered ${step} with ${res.status}: ${await readError(res)}.`);
      return null;
    }
    if (body.id === undefined) {
      await res.body?.cancel().catch(() => {});
      return {};
    }
    if (!sessionId) sessionId = res.headers.get("mcp-session-id");
    let answer;
    try {
      answer = await readAnswer(res, body.id);
    } catch (err) {
      add("token", "token_check", "fail", `Cannot read the answer to ${step}: ${describeError(err)}.`);
      return null;
    }
    if (answer.error) {
      add("token", "token_check", "fail", `The server refused ${step}: ${answer.error.message} (code ${answer.error.code}).`);
      return null;
    }
    return answer;
  };

  const init = await call(initializeBody(version), "initialize");
  if (!init) return undefined;
  protocol = init.result?.protocolVersion || PROTOCOL_VERSION;
  if (!(await call({ jsonrpc: "2.0", method: "notifications/initialized" }, "notifications/initialized"))) return undefined;
  const list = await call({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, "tools/list");
  if (sessionId) {
    // End the session. The answer does not matter.
    await request(url, version, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}`, "Mcp-Session-Id": sessionId, "MCP-Protocol-Version": protocol },
      redirect: "manual",
    })
      .then((r) => r.body?.cancel())
      .catch(() => {});
  }
  if (!list) return undefined;
  const tools = list.result?.tools;
  const names = (Array.isArray(tools) ? tools : []).map((t) => t?.name).filter((n) => typeof n === "string");
  if (names.length === 0) {
    add(
      "token",
      "access_refused",
      "fail",
      "The token works, but the server lists no tools.",
      "On a Free workspace, verify your email address, then run doctor again.",
    );
    return undefined;
  }
  add("token", "token_check", "ok", "The token works and the server lists its tools.");
  return names;
}

/**
 * How an entry gets access, what it points at or runs, and its address. The text holds no value of "env", which can be a token.
 * @param {any} entry
 */
function describeEntry(entry) {
  const target = entry.url || entry.serverUrl;
  if (!target && entry.command && typeof entry.command === "string") {
    const command = [entry.command].concat(entry.args ?? []).filter((part) => typeof part === "string").join(" ");
    // Another command can be a bridge that signs in with the browser, for example mcp-remote.
    const kind = command.includes("@taskade/mcp-server") ? "local package" : "local command";
    return { access: entry.env?.TASKADE_API_KEY ? `${kind}, token` : kind, target: `runs ${command}` };
  }
  return { access: sendsToken(entry) ? "token" : "sign-in", target: `points at ${target || "no url"}`, address: target };
}

/**
 * @param {Io} io
 * @param {Client} client
 * @param {Add} addCheck
 * @param {string} [url]
 */
function checkClient(io, client, addCheck, url) {
  // Each check of a client names it by its id, so that an agent does not read the name from the message.
  /** @type {Add} */
  const add = (group, id, status, message, next, extra) => addCheck(group, id, status, message, next, { client: client.id, ...extra });
  if (!client.detect(io)) {
    add("clients", "client_not_found", "skip", `${client.name}: not found on this machine.`);
    return;
  }
  if (client.id === "claude-desktop") {
    add(
      "clients",
      "entry_unknown",
      "skip",
      [`${client.name}: installed.`, "Claude keeps connectors in your Claude account, so the CLI cannot read them."],
      "In Claude Desktop, open Customize, then Connectors, and look for Taskade.",
    );
    return;
  }
  const places = clientEntries(io, client.id);
  const found = places.filter((p) => p.entry);
  const broken = places.filter((p) => p.error);
  // Claude Code drops the server of a plugin when an entry has the same URL.
  if (!found.some((p) => sameUrl(p.entry.url, url))) found.push(...pluginServers(io, client.id, url));
  for (const p of broken) {
    // A client such as VS Code reads a file with comments. Only for another error, the client fails too.
    const why = p.syntax ? JSON_RULE : "The client cannot read it either.";
    add("clients", "config_unreadable", "fail", `${client.name}: ${tildify(io, p.file)}: ${p.error}.`, ["Fix the file.", why]);
  }
  if (found.length) {
    // The CLI refuses some values of TASKADE_MCP_URL. Then there is no `url`, and the hosted address is the right one.
    const right = url || DEFAULT_SERVER_URL;
    for (const p of found) {
      const from = p.plugin ? `from the plugin ${p.plugin}` : `in ${tildify(io, p.file)}`;
      const { access, target, address } = describeEntry(p.entry);
      const text = `${client.name}: taskade server ${from} (${p.label}, ${access}) ${target}`;
      if (isWrongAddress(address, right)) {
        const usesToken = access === "token";
        // `plug` does not write the local scope of Claude Code, and a wrong entry there hides the entry that `plug` writes.
        // So no `plug` command alone repairs that state, and the check has no preview. `next` gives both steps.
        const extra = p.label === "local" ? undefined : { preview: previewStep(client, p.label, usesToken) };
        add("clients", "wrong_address", "fail", `${text} and not at ${right}.`, replaceStep(client, p.label, usesToken), extra);
      } else {
        // The entry is right, but only the client knows if the user signed in. An agent must not read "ok" as "signed in".
        add("clients", "entry_found", "ok", `${text}.`, undefined, access === "sign-in" ? { signIn: "unknown" } : undefined);
      }
    }
    return;
  }
  const message =
    client.id === "vscode"
      ? [`${client.name}: installed, no taskade server found in .vscode/mcp.json of this folder.`, "The CLI cannot read the user profile."]
      : `${client.name}: installed, no taskade server found.`;
  // The command in `next` writes the user scope. When the user file is not valid JSON, the first step is to repair that file,
  // and `plug` refuses such a file. So the check has no preview then.
  const extra = broken.some((p) => p.label === "user") ? undefined : { preview: previewStep(client) };
  add("clients", "entry_missing", "skip", message, `${RUN} plug ${client.id}`, extra);
}

/**
 * True when an entry points at a server that is not `right` and not the hosted one. The hosted address stays right when
 * TASKADE_MCP_URL names a server for tests. This function only compares. Never send a request to the address of an entry.
 * The query and a slash at the end do not matter, because a client signs in for the scheme, the host and the path.
 * It does not judge a URL with a variable such as ${API_URL}, because only the client can read it. It does not judge a
 * server on this machine, such as the HTTP mode of the local server: https://www.taskade.com/docs/mcp/local#http-sse-mode
 * @param {any} address
 * @param {string} right
 */
function isWrongAddress(address, right) {
  if (!address || /\$\{/.test(address)) return false;
  let at;
  try {
    at = new URL(address);
  } catch {
    return true;
  }
  if (["localhost", "127.0.0.1", "[::1]"].includes(at.hostname)) return false;
  /** @param {URL} url */
  const base = ({ origin, pathname }) => origin + pathname.replace(/\/$/, "");
  return ![right, DEFAULT_SERVER_URL].some((server) => base(new URL(server)) === base(at));
}

/**
 * True when an entry sends a token. The case of a header name does not matter.
 * @param {any} entry
 */
function sendsToken({ headers, bearer_token_env_var: variable }) {
  return Boolean(variable || Object.entries(headers || {}).some(([name, value]) => name.toLowerCase() === "authorization" && value));
}

/**
 * The words of the `plug` command for one scope and one kind of access.
 * @param {Client} client
 * @param {string | null} [label]
 * @param {boolean} [usesToken]
 */
function plugWords(client, label, usesToken) {
  return ["plug", client.id, label === "project" && "--project", usesToken && "--token"].filter(Boolean);
}

/**
 * The command for an agent: it shows the change as one JSON object, asks no question and changes nothing.
 * `next` holds the command for a person, which can ask a question in a terminal.
 * @param {Client} client
 * @param {string | null} [label]
 * @param {boolean} [usesToken]
 */
function previewStep(client, label, usesToken) {
  return [RUN_NO_QUESTION, ...plugWords(client, label, usesToken), "--json"].join(" ");
}

/**
 * The command that replaces an entry in its own scope and keeps its kind of access.
 * @param {Client} client
 * @param {string | null} label
 * @param {boolean} usesToken
 */
function replaceStep(client, label, usesToken) {
  const plug = [RUN, ...plugWords(client, label, usesToken)].join(" ");
  // `plug` does not write the local scope of Claude Code, and an entry in that scope hides the entry that `plug` writes.
  return label === "local" ? `Run claude mcp remove --scope local ${SERVER_NAME}, then ${plug}` : plug;
}
