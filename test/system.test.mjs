import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { redact } from "../src/plug.mjs";
import { askOnTerminal, copyToClipboard, mask, runCommand } from "../src/system.mjs";
import { fakeCommand, sandbox } from "./helpers.mjs";

async function ask(typed) {
  const input = new PassThrough();
  const output = new PassThrough();
  const answer = askOnTerminal("Write? [y/N] ", input, output);
  if (typed === null) input.end();
  else input.write(typed);
  return answer;
}

test("the prompt takes only y or yes as a yes", async () => {
  assert.equal(await ask("y\n"), true);
  assert.equal(await ask("YES\n"), true);
  assert.equal(await ask("n\n"), false);
  assert.equal(await ask("\n"), false);
  assert.equal(await ask("yep\n"), false);
  assert.equal(await ask(null), false, "end of input is a no");
});

test("mask shows only the first 6 characters", () => {
  assert.equal(mask("tskdp_abcdefghijkl"), "tskdp_…");
});

test("a filter hides a secret that arrives in two parts, on stdout and on stderr", async () => {
  for (const name of ["stdout", "stderr"]) {
    const shown = { stdout: "", stderr: "" };
    const io = {
      env: process.env,
      cwd: process.cwd(),
      platform: process.platform,
      stdout: { write: (s) => (shown.stdout += s) },
      stderr: { write: (s) => (shown.stderr += s) },
    };
    const script =
      `process.${name}.write("a\\r\\nkey tskdp_abc");` +
      `setTimeout(() => process.${name}.write("defghi\\nlast tskdp_xyz"), 100);`;
    const r = await runCommand(io, process.execPath, ["-e", script], { filter: redact });
    assert.equal(r.code, 0);
    assert.deepEqual(shown, { stdout: "", stderr: "", [name]: "a\r\nkey tskdp_…\nlast tskdp_…" });
  }
});

test("a clipboard command that ends before it reads the text gives null, not a crash", async (t) => {
  const box = sandbox(t);
  const tool = { darwin: "pbcopy", win32: "clip" }[process.platform] || "xclip";
  fakeCommand(box, tool);
  const io = { env: { ...box.env, [`FAKE_${tool.toUpperCase()}_EXIT`]: "1" }, platform: process.platform };
  // The text is larger than the buffer of a pipe, so the write fails each time.
  assert.equal(await copyToClipboard(io, "x".repeat(1_000_000)), null);
});
