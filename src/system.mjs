// Small helpers that touch the machine: PATH lookup, child processes,
// the terminal prompt, the clipboard, and paths in the home folder.
// Every helper reads the environment from `io.env`, not from `process.env`,
// so that the tests can give the CLI a temporary HOME and PATH.

import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";

/**
 * All input of the CLI. bin/cli.mjs fills it from `process`, and the tests give a temporary HOME and PATH.
 * @typedef {{
 *   env: Record<string, string | undefined>,
 *   cwd: string,
 *   platform: string,
 *   interactive: boolean,
 *   version?: string,
 *   stdout: Output,
 *   stderr: Output,
 *   ask: (question: string) => Promise<boolean>,
 * }} Io
 * @typedef {{ write: (text: string) => unknown }} Output
 * @typedef {(line: string) => string} Filter
 * @typedef {{ code: number, out: string, error?: string }} RunResult
 */

/**
 * Read an environment variable without regard to case on Windows.
 * @param {Io["env"]} env
 * @param {string} name
 */
export function getEnv(env, name) {
  if (env[name] !== undefined) return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : env[key];
}

/**
 * The home folder of the user. HOME on macOS and Linux, USERPROFILE on Windows.
 * @param {Io} io
 */
export function homeDir(io) {
  const value = io.platform === "win32" ? getEnv(io.env, "USERPROFILE") : getEnv(io.env, "HOME");
  return value || homedir();
}

/**
 * Show a path with ~ for the home folder.
 * @param {Io} io
 * @param {string} file
 */
export function tildify(io, file) {
  const home = homeDir(io);
  return file.startsWith(home + (io.platform === "win32" ? "\\" : "/")) ? "~" + file.slice(home.length) : file;
}

/**
 * Find a command on PATH. Returns the full path, or null.
 * @param {Io} io
 * @param {string} name
 */
export function which(io, name) {
  const dirs = (getEnv(io.env, "PATH") || "").split(io.platform === "win32" ? ";" : delimiter).filter(Boolean);
  const exts =
    io.platform === "win32" ? (getEnv(io.env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext.toLowerCase());
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // Not in this folder.
      }
    }
  }
  return null;
}

/** @param {string} file */
export function exists(file) {
  return existsSync(file);
}

// cmd.exe gives a special meaning to these characters even inside quotes.
const CMD_UNSAFE = /[%^&|<>!\r\n]/;

/** @param {string} arg */
function quoteForCmd(arg) {
  if (/^[\w\-.:/=@]+$/.test(arg)) return arg;
  return '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1") + '"';
}

/**
 * Run a command with the terminal of the user. Returns the exit code and,
 * when `capture` is true, the text that the command wrote to stdout.
 * The captured text is also shown to the user as it arrives.
 * `toStderr` sends the stdout of the command to our stderr (file descriptor 2).
 * `filter` changes each line of stdout and stderr before it is shown, to hide a secret.
 * @param {Io} io
 * @param {string} file
 * @param {string[]} args
 * @param {{ capture?: boolean, toStderr?: boolean, filter?: Filter | null }} [options]
 * @returns {Promise<RunResult>}
 */
export function runCommand(io, file, args, { capture = false, toStderr = false, filter = null } = {}) {
  return new Promise((resolve) => {
    let child;
    /** @type {import("node:child_process").StdioOptions} */
    const stdio = ["inherit", capture || filter ? "pipe" : toStderr ? 2 : "inherit", filter ? "pipe" : "inherit"];
    // Windows runs a .cmd or .bat file only through cmd.exe.
    if (io.platform === "win32" && /\.(cmd|bat)$/i.test(file)) {
      if ([file, ...args].some((a) => CMD_UNSAFE.test(a))) {
        resolve({ code: -1, out: "", error: "an argument holds a character that cmd.exe changes" });
        return;
      }
      const line = [file, ...args].map(quoteForCmd).join(" ");
      child = spawn(line, { env: io.env, cwd: io.cwd, stdio, shell: true, windowsHide: true });
    } else {
      child = spawn(file, args, { env: io.env, cwd: io.cwd, stdio });
    }
    let out = "";
    // Only a pipe gives a stream here. In the other cases, the child writes to our own file descriptor.
    if (child.stdout) {
      showOutput(child.stdout, toStderr ? io.stderr : io.stdout, filter);
      child.stdout.on("data", (chunk) => (out += chunk));
    }
    if (child.stderr) showOutput(child.stderr, io.stderr, filter);
    child.on("error", (err) => resolve({ code: -1, out, error: err.message }));
    child.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

/**
 * Write the output of a child to `target` as it arrives, through `filter` when there is one.
 * @param {import("node:stream").Readable} stream
 * @param {Output} target
 * @param {Filter | null} filter
 */
function showOutput(stream, target, filter) {
  stream.setEncoding("utf8");
  if (!filter) {
    stream.on("data", (chunk) => target.write(chunk));
    return;
  }
  // A chunk can end inside a secret, so hold the last line until it is complete.
  /** @type {string | undefined} */
  let rest = "";
  stream.on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines) target.write(filter(line) + "\n");
  });
  stream.on("end", () => {
    if (rest) target.write(filter(rest));
  });
}

/**
 * Copy text to the clipboard. Returns the name of the command, or null.
 * @param {Io} io
 * @param {string} text
 */
export async function copyToClipboard(io, text) {
  /** @type {[string, string[]][]} */
  const candidates =
    io.platform === "darwin"
      ? [["pbcopy", []]]
      : io.platform === "win32"
        ? [["clip", []]]
        : [
            ["wl-copy", []],
            ["xclip", ["-selection", "clipboard"]],
          ];
  for (const [name, args] of candidates) {
    if (name === "wl-copy" && !getEnv(io.env, "WAYLAND_DISPLAY")) continue;
    const file = which(io, name);
    if (!file) continue;
    const ok = await new Promise((resolve) => {
      const shell = io.platform === "win32" && /\.(cmd|bat)$/i.test(file);
      const child = spawn(shell ? `"${file}"` : file, args, {
        env: io.env,
        stdio: ["pipe", "ignore", "ignore"],
        shell,
        windowsHide: true,
      });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
      // A command can end before it reads the text, for example xclip with no display.
      child.stdin.on("error", () => resolve(false));
      child.stdin.end(text);
    });
    if (ok) return name;
  }
  return null;
}

/**
 * Ask a yes or no question on the terminal. Only "y" or "yes" is a yes.
 * @param {string} question
 * @returns {Promise<boolean>}
 */
export function askOnTerminal(question, input = process.stdin, output = process.stderr) {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output });
    // Resolve before close: close() emits "close" at once, and that handler means "no answer".
    rl.question(question, (answer) => {
      resolve(/^y(es)?$/i.test(answer.trim()));
      rl.close();
    });
    rl.on("close", () => resolve(false));
  });
}

/**
 * Show the first 6 characters of a secret and an ellipsis.
 * @param {string} secret
 */
export function mask(secret) {
  return secret.slice(0, 6) + "…";
}
