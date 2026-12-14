/**
 * 運用モード (solo / org)。呼び出し側 (Concordia) が自分のモードを起動オプションで渡す。
 *
 *   solo — 今までどおり。曖昧なモデル選択で Sonnet ワンショット (claude CLI = 個人契約) を使う。
 *   org  — 個人契約を使わない。Sonnet を呼ばず、卒業ルールか決定論フォールバックで選ぶ。
 *
 * 決め方: `--mode` > env `FAMULUS_MODE` > 既定 `solo`。それ以外の値は誤りとして止める
 * (取り違えたまま組織の処理で個人契約を使わないため)。
 * spec/feature/famulus.md §6。
 */

export type FamulusMode = "solo" | "org";

export const MODE_ENV = "FAMULUS_MODE";

export class InvalidModeError extends Error {
  constructor(value: string) {
    super(`--mode / ${MODE_ENV} は solo か org (受け取った値: ${value})`);
    this.name = "InvalidModeError";
  }
}

function parseMode(value: string): FamulusMode {
  const v = value.trim();
  if (v === "solo" || v === "org") return v;
  throw new InvalidModeError(value);
}

/** 起動オプション → env → 既定 solo の順に決める。空文字は未指定と同じに扱う。 */
export function resolveMode(flag: string | undefined, env: NodeJS.ProcessEnv = process.env): FamulusMode {
  if (flag !== undefined && flag.trim() !== "") return parseMode(flag);
  const fromEnv = env[MODE_ENV];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return parseMode(fromEnv);
  return "solo";
}

/**
 * argv から起動オプション `--mode <v>` (`--mode=<v>` も可) を取り出し、残りを返す。
 * どのサブコマンドの前後に置いてもよい (`famulus --mode org select ...` / `famulus select ... --mode org`)。
 * 値が無い `--mode` は誤り。
 */
export function splitModeFlag(argv: readonly string[]): { mode: string | undefined; rest: string[] } {
  let mode: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--mode=")) {
      mode = a.slice("--mode=".length);
      continue;
    }
    if (a === "--mode") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) throw new InvalidModeError("(値なし)");
      mode = next;
      i++;
      continue;
    }
    rest.push(a);
  }
  return { mode, rest };
}

/** クラウドの LLM (個人契約の CLI) を選択に使ってよいか。solo だけ。 */
export function cloudSelectAllowed(mode: FamulusMode): boolean {
  return mode === "solo";
}
