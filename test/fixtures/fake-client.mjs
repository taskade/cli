// A fake client command (claude, codex, code) or clipboard command for the tests.
// It records its arguments and its stdin in FAKE_LOG_DIR/<name>.log, one JSON line
// for each call, prints FAKE_<NAME>_STDOUT and FAKE_<NAME>_STDERR, and exits with FAKE_<NAME>_EXIT.
// FAKE_<NAME>_EXIT_ON limits that exit code to the calls whose arguments hold the text.
// FAKE_<NAME>_WRITE is a file that gets FAKE_<NAME>_TEXT, as a real client writes its config.

import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [name, ...args] = process.argv.slice(2);
const key = name.toUpperCase().replace(/[^A-Z0-9]/g, "_");

let input = "";
if (process.env[`FAKE_${key}_STDIN`] === "1") {
  for await (const chunk of process.stdin) input += chunk;
}
appendFileSync(join(process.env.FAKE_LOG_DIR, `${name}.log`), JSON.stringify({ args, input }) + "\n");
if (process.env[`FAKE_${key}_STDOUT`]) process.stdout.write(process.env[`FAKE_${key}_STDOUT`] + "\n");
if (process.env[`FAKE_${key}_STDERR`]) process.stderr.write(process.env[`FAKE_${key}_STDERR`] + "\n");
if (process.env[`FAKE_${key}_WRITE`]) writeFileSync(process.env[`FAKE_${key}_WRITE`], process.env[`FAKE_${key}_TEXT`]);
if (args.join(" ").includes(process.env[`FAKE_${key}_EXIT_ON`] || "")) {
  process.exitCode = Number(process.env[`FAKE_${key}_EXIT`] || 0);
}
