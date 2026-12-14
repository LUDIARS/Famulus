/**
 * `famulus ask` — 標準入力の 1 問をローカル LLM に投げ、答えだけを標準出力へ出す (非対話)。
 * 性能判断テストのスキル (.claude/skills/famulus-eval) が、起動した LLM の判断を集めるのに使う。
 * 推論はスポナーの oneShot (ローカル完結)。クラウドの LLM は使わないので solo / org どちらでも動く。
 * spec/feature/famulus.md §7。
 */

import { readFileSync } from "node:fs";
import { oneShot } from "./spawner.js";

export interface AskOptions {
  model?: string;
  baseUrl?: string;
  /** system プロンプト (文字列)。systemFile と同時に指定したら systemFile を優先。 */
  system?: string;
  /** system プロンプトを読むファイル。 */
  systemFile?: string;
}

export class EmptyPromptError extends Error {
  constructor() {
    super("ask: 標準入力が空 (問いを渡してください)");
    this.name = "EmptyPromptError";
  }
}

/** 標準入力を最後まで読む。 */
export async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** system を決める (ファイル優先)。どちらも無ければ undefined = 設定の既定に任せる。 */
export function resolveSystem(opts: AskOptions, readFile: (p: string) => string = (p) => readFileSync(p, "utf8")): string | undefined {
  if (opts.systemFile) return readFile(opts.systemFile);
  return opts.system;
}

export type OneShotFn = typeof oneShot;

/** 問いを 1 つ投げて答えを返す。空の問いは誤り。 */
export async function ask(prompt: string, opts: AskOptions = {}, run: OneShotFn = oneShot): Promise<string> {
  if (prompt.trim() === "") throw new EmptyPromptError();
  return run(prompt, { model: opts.model, baseUrl: opts.baseUrl, system: resolveSystem(opts) });
}
