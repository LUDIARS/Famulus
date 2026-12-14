---
name: famulus-eval
description: Famulus の性能判断テスト。Famulus が起動したローカル LLM と、このスキルを動かしている LLM が、同じ入力にそれぞれ判断を出し、その差分でローカル LLM の性能を判定する。「Famulus の性能を測って」「ローカルモデルの判断を評価して」「gemma の判断がどのくらい合ってるか見て」「蒸留を local に切り替えてよいか判断材料が欲しい」ときに使う。
---

# Famulus の性能判断テスト

Famulus が起動したローカル LLM (以下「対象」) の判断が、このスキルを動かしている LLM (以下「基準」) の判断とどのくらい違うかで、対象の性能を判定する。正解ラベルが無くても測れるのが目的。設計は `spec/plan/2026-12-14-cpp-rewrite-and-eval.md` 第 3 章。

## 守ること

- **基準の判断は、対象の出力を見る前に全ケース分を書き切る。** 先に対象の答えを見ると引きずられて差分が小さく出る。
- 評価のケースに人の発言・実在の ID・資格情報が入っていたら、そのケースは使わずに持ち主へ知らせる。リポジトリに入れてよいのは合成のケースだけ (`eval/suites/`)。
- このスキルは、持ち主が対話で動かす。Concordia などから無人で起動しない (基準の LLM が持ち主の個人契約で動くため)。
- 差分は「正誤」ではない。基準も誤る。結論が違うケースは、どちらが妥当かを理由つきで書き、`expected` (人が付けた正解) があればそれも並べる。

## 入力: 評価の組 (suite)

1 行 1 ケースの JSONL。

```jsonc
{ "id": "triage-001", "function": "card-triage",
  "system": "出力は JSON 1 行。キーは priority (high|normal|low)。",
  "prompt": "依頼: 本番のログイン画面が 500 エラーで開けない",
  "expected": { "priority": "high" },      // 任意 (人が付けた正解)
  "compare": ["priority"] }                // 任意: 比べる項目 (JSON の出力のとき)
```

合成の例: `eval/suites/sample.jsonl`。

## 手順

1. **条件を決める。** 持ち主に、評価の組 (既定 `eval/suites/sample.jsonl`)、対象のモデル (`famulus models list` か Ollama のタグ。決まっていなければ `famulus select --project <code>`)、回数 (既定 1。揺れを見るなら 3) を確かめる。対象のモデルが Ollama で動くかを `curl -s http://127.0.0.1:11434/api/tags` で見る。
2. **作業フォルダを作る。** `~/.famulus/eval/<YYYYMMDD-HHMM>-<model>-<suite名>/` (モデル名の `:` は `_` に)。以下のファイルはすべてここに置く。リポジトリの中には置かない。
3. **基準の判断を書く。** 各ケースの `system` と `prompt` だけを読み (`expected` は見ない)、自分ならどう答えるかを `reference.jsonl` に 1 行ずつ書く: `{"id", "answer", "reason"}`。`answer` は `system` の指示どおりの形にする。全ケースを書き終えるまで手順 4 に進まない。
4. **対象の判断を集める。** ケースごとに、`prompt` を一時ファイルに書き、Famulus に渡す:

   ```sh
   famulus ask --mode solo --model <tag> --system-file <system を書いたファイル> < <prompt を書いたファイル>
   ```

   (リポジトリの開発中は `npx tsx src/cli.ts ask ...`)。出力を `target.jsonl` に `{"id", "run", "answer", "ms"}` で残す (`ms` は待ち時間)。失敗したケース (HTTP のエラー、時間切れ) は `answer: null` と理由を残し、手で埋めない。回数が 2 以上なら `run` を 1 から振る。
5. **差分を付ける。** ケースごとに基準と対象を比べ、`diff.jsonl` に `{"id", "run", "grade", "note"}` を書く。

   | grade | 条件 |
   |---|---|
   | `match` | 結論が同じ (JSON なら `compare` の項目がすべて同じ) |
   | `minor` | 結論は同じで、言い回し・理由・余分な項目だけが違う |
   | `major` | 結論が違う (`compare` の項目のどれかが違う、判断の向きが逆) |
   | `invalid` | 対象の出力が `system` の形に従っていない (JSON として読めない、許されない値) か、失敗した |

   `major` には、どちらが妥当と考えるかと理由を `note` に書く。`expected` があれば、基準・対象のそれぞれが `expected` と合うかも書く。
6. **集計してレポートを書く。** `report.md` に次を書き、持ち主に要約を返す。
   - 条件: 対象のモデル、Famulus の版 (`famulus --version`)、基準の LLM (自分のモデル名)、評価の組 (パスと `sha256sum`)、回数、日時
   - 一致率 = (`match` + `minor`) / 全件、重大差分率 = `major` / 全件、不正率 = `invalid` / 全件。`function` ごとにも出す
   - 待ち時間の中央値と最大
   - `expected` があるケース: 基準と `expected` の一致率、対象と `expected` の一致率
   - `major` と `invalid` のケースの一覧 (id、基準、対象、note)
   - 前回のレポートがあれば (同じモデル・同じ評価の組)、一致率の変化と、`match` から `major` に変わったケース
7. **判定を書く。** 一致率と重大差分率から、その `function` を対象のモデルに任せられそうかを「任せられる / 条件付き / 任せられない」で書き、理由を添える。蒸留の `local` への切り替えを決めるのは Concordia の管理者なので、ここでは判断材料として書くだけにする。

## うまくいかないとき

- `http 500` で `llama-server process has terminated` (メモリ違反) が出るモデルは、Ollama 側の不具合。別のモデルかタグで試し、レポートに「対象が起動できなかった」と書く。モデルの性能として数えない。
- 対象の出力が毎回揺れるとき: 回数を 3 にし、ケースごとに grade が割れた数をレポートに出す。
