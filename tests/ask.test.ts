import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { EmptyPromptError, ask, readAll, resolveSystem, type OneShotFn } from "../src/ask.js";

test("readAll: 標準入力を最後まで読む (複数の塊、UTF-8)", async () => {
  const text = await readAll(Readable.from([Buffer.from("優先度を"), Buffer.from("決めて\n")]));
  assert.equal(text, "優先度を決めて\n");
});

test("resolveSystem: ファイルが文字列より優先、どちらも無ければ undefined", () => {
  const read = (p: string) => `file:${p}`;
  assert.equal(resolveSystem({ system: "s", systemFile: "a.txt" }, read), "file:a.txt");
  assert.equal(resolveSystem({ system: "s" }, read), "s");
  assert.equal(resolveSystem({}, read), undefined);
});

test("ask: 問いとモデル指定を oneShot に渡し、答えをそのまま返す", async () => {
  const calls: Array<{ prompt: string; model?: string; baseUrl?: string; system?: string }> = [];
  const run: OneShotFn = async (prompt, opts) => {
    calls.push({ prompt, model: opts?.model, baseUrl: opts?.baseUrl, system: opts?.system });
    return "high";
  };
  const answer = await ask("優先度は?", { model: "gemma4:12b", baseUrl: "http://127.0.0.1:11434/v1", system: "JSON で" }, run);
  assert.equal(answer, "high");
  assert.deepEqual(calls, [{ prompt: "優先度は?", model: "gemma4:12b", baseUrl: "http://127.0.0.1:11434/v1", system: "JSON で" }]);
});

test("ask: 空の問いは LLM を呼ばずに誤り", async () => {
  let called = false;
  const run: OneShotFn = async () => { called = true; return ""; };
  await assert.rejects(() => ask("  \n", {}, run), EmptyPromptError);
  assert.equal(called, false);
});
