/**
 * モデル切り替え機 — ブラックボックス。呼び出し側は pickModel(context) → ModelChoice
 * だけを見る。内部 (FT レジストリ / Sonnet ワンショット選択 / フォールバック) は隠蔽。
 *
 * 決定ロジック:
 *   1. レジストリから候補を集める (project 一致 FT + 汎用)。
 *   2. project 完全一致の FT がちょうど 1 つ → それを即採用 (LLM 不要)。
 *   3. 候補が複数で曖昧 → 成長型ブラックボックス (blackbox.ts) 経由:
 *      卒業ルール (project→modelId) があれば Sonnet を呼ばず即決、
 *      無ければ Sonnet ワンショットで選ばせ、その選択を教師にルールを育てる。
 *   4. Sonnet が使えない / 候補ゼロ → 決定論的フォールバック (sort_order 先頭 or 既定)。
 *
 * spec/famulus.md §2。
 */

import { list, type FtModel } from "./registry.js";
import { selectViaSonnet } from "./select.js";
import { decidePickViaBlackbox, type SelectFn } from "./blackbox.js";
import type { ModelChoice, SelectContext } from "./types.js";
import { cloudSelectAllowed, resolveMode } from "../mode.js";

/** org モードの選択: Sonnet を呼ばない (null = 卒業ルールかフォールバックに任せる)。 */
export const noCloudSelect: SelectFn = async () => null;

/** env のモード (FAMULUS_MODE) に合う選択関数。solo は Sonnet、org は noCloudSelect。 */
export function selectFnForEnv(env: NodeJS.ProcessEnv): SelectFn {
  return cloudSelectAllowed(resolveMode(undefined, env)) ? selectViaSonnet : noCloudSelect;
}

export type { FtModel } from "./registry.js";
export type { ModelChoice, SelectContext } from "./types.js";
export { list as listModels, add as addModel, remove as removeModel, registryPath } from "./registry.js";

/** project に合致する候補 (一致 FT を先頭、その後 汎用) を返す。 */
function candidatesFor(project: string | null | undefined, all: FtModel[]): FtModel[] {
  const p = project?.trim() || null;
  const matched = p ? all.filter((m) => m.is_ft && m.project === p) : [];
  const general = all.filter((m) => !m.project); // project 未指定 = 汎用
  // 一致 FT を優先、重複は除く。
  const seen = new Set<string>();
  const ordered: FtModel[] = [];
  for (const m of [...matched, ...general]) {
    if (!seen.has(m.model_id)) {
      seen.add(m.model_id);
      ordered.push(m);
    }
  }
  return ordered;
}

/**
 * context (主に project) からローカルモデルを 1 つ選ぶ。常に ModelChoice を返す
 * (内部で何が起きても modelId は必ず確定する)。
 *
 * @param fallbackModel 候補が一切無いときの既定モデル (既定 "gemma4:12b")。
 * @param selectFn 省略時は env のモード (FAMULUS_MODE) で決める (solo = Sonnet、org = 呼ばない)。
 */
export async function pickModel(
  ctx: SelectContext,
  fallbackModel = "gemma4:12b",
  env: NodeJS.ProcessEnv = process.env,
  selectFn: SelectFn = selectFnForEnv(env),
): Promise<ModelChoice> {
  const all = list(env);
  const candidates = candidatesFor(ctx.project, all);

  if (candidates.length === 0) {
    return { modelId: fallbackModel, reasoning: "候補レジストリが空のため既定モデル", source: "fallback" };
  }

  // project 完全一致 FT がちょうど 1 つなら即採用。
  const p = ctx.project?.trim() || null;
  const exact = p ? all.filter((m) => m.is_ft && m.project === p) : [];
  if (exact.length === 1) {
    return { modelId: exact[0].model_id, reasoning: `project=${p} 完全一致の FT`, source: "exact-match" };
  }

  // 曖昧 → blackbox (卒業ルール即決 / 無ければ Sonnet を教師に学習)。
  try {
    const viaBlackbox = await decidePickViaBlackbox(ctx, candidates, env, selectFn);
    if (viaBlackbox) return viaBlackbox;
  } catch {
    /* blackbox 側の想定外failも modelId 確定は止めない */
  }

  // フォールバック: 候補先頭 (sort_order 昇順済)。
  const reasoning = selectFn === noCloudSelect
    ? "org モードのため Sonnet を使わず候補先頭"
    : "Sonnet 不可のため候補先頭";
  return { modelId: candidates[0].model_id, reasoning, source: "fallback" };
}
