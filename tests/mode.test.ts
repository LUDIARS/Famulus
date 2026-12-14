import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InvalidModeError, cloudSelectAllowed, resolveMode, splitModeFlag } from "../src/mode.js";
import { add } from "../src/switcher/registry.js";
import { noCloudSelect, pickModel, selectFnForEnv } from "../src/switcher/index.js";
import { selectViaSonnet } from "../src/switcher/select.js";
import type { SelectFn } from "../src/switcher/blackbox.js";

function tmpEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const dir = mkdtempSync(join(tmpdir(), "famulus-mode-test-"));
  return {
    ...process.env,
    FAMULUS_MODE: undefined,
    FAMULUS_MODELS_FILE: join(dir, "models.json"),
    FAMULUS_BLACKBOX_FILE: join(dir, "blackbox.json"),
    ...extra,
  };
}

test("resolveMode: --mode > FAMULUS_MODE > 既定 solo", () => {
  assert.equal(resolveMode(undefined, {}), "solo");
  assert.equal(resolveMode(undefined, { FAMULUS_MODE: "org" }), "org");
  assert.equal(resolveMode("solo", { FAMULUS_MODE: "org" }), "solo");
  assert.equal(resolveMode("org", {}), "org");
  assert.equal(resolveMode(" org ", {}), "org");
  // 空は未指定と同じ
  assert.equal(resolveMode("", { FAMULUS_MODE: "org" }), "org");
  assert.equal(resolveMode(undefined, { FAMULUS_MODE: "  " }), "solo");
});

test("resolveMode: solo / org 以外は止める (取り違えたまま動かない)", () => {
  assert.throws(() => resolveMode("organization", {}), InvalidModeError);
  assert.throws(() => resolveMode(undefined, { FAMULUS_MODE: "ORG" }), InvalidModeError);
});

test("splitModeFlag: どの位置の --mode も取り出し、残りの順を保つ", () => {
  assert.deepEqual(splitModeFlag(["--mode", "org", "select", "--project", "Mm"]),
    { mode: "org", rest: ["select", "--project", "Mm"] });
  assert.deepEqual(splitModeFlag(["select", "--project", "Mm", "--mode=solo"]),
    { mode: "solo", rest: ["select", "--project", "Mm"] });
  assert.deepEqual(splitModeFlag(["models", "list"]), { mode: undefined, rest: ["models", "list"] });
  assert.throws(() => splitModeFlag(["select", "--mode"]), InvalidModeError);
  assert.throws(() => splitModeFlag(["--mode", "--project", "Mm"]), InvalidModeError);
});

test("cloudSelectAllowed: solo だけ", () => {
  assert.equal(cloudSelectAllowed("solo"), true);
  assert.equal(cloudSelectAllowed("org"), false);
});

test("selectFnForEnv: solo は Sonnet、org は Sonnet を呼ばない", () => {
  assert.equal(selectFnForEnv({}), selectViaSonnet);
  assert.equal(selectFnForEnv({ FAMULUS_MODE: "solo" }), selectViaSonnet);
  assert.equal(selectFnForEnv({ FAMULUS_MODE: "org" }), noCloudSelect);
});

test("pickModel (org): 曖昧でも Sonnet を呼ばず、候補先頭へフォールバック", async () => {
  const env = tmpEnv({ FAMULUS_MODE: "org" });
  add({ model_id: "ft-mm:a", label: "Mm FT A", is_ft: true, project: "Mm", sort_order: 10 }, env);
  add({ model_id: "ft-mm:b", label: "Mm FT B", is_ft: true, project: "Mm", sort_order: 20 }, env);
  const c = await pickModel({ project: "Mm" }, "gemma4:12b", env);
  assert.equal(c.source, "fallback");
  assert.equal(c.modelId, "ft-mm:a");
  assert.match(c.reasoning, /org モード/);
});

test("pickModel (org): 卒業済み (trial) のルールは使う", async () => {
  const env = tmpEnv();
  add({ model_id: "ft-mm:a", label: "Mm FT A", is_ft: true, project: "Mm", sort_order: 10 }, env);
  add({ model_id: "ft-mm:b", label: "Mm FT B", is_ft: true, project: "Mm", sort_order: 20 }, env);
  // solo で Sonnet (偽物) を教師にルールを trial まで育てる
  const teacher: SelectFn = async () => ({ model_id: "ft-mm:b", reasoning: "fake sonnet" });
  for (let i = 0; i < 4; i++) await pickModel({ project: "Mm" }, "gemma4:12b", env, teacher);

  const orgEnv = { ...env, FAMULUS_MODE: "org" };
  const c = await pickModel({ project: "Mm" }, "gemma4:12b", orgEnv);
  assert.equal(c.source, "rule");
  assert.equal(c.modelId, "ft-mm:b");
});
