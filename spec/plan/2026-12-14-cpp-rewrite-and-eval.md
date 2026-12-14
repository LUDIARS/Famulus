# Famulus を C++ で作り直す・単体の性能判断テスト・判断の蒸留 — 設計案 v0.2

- 状態: LLM が作成した draft。下の「持ち主の決定」を除き、人間の承認は無い。C++ の実装はまだ無い。v0.2 で TS 版に運用モード・`famulus ask`・性能判断テストのスキルを入れた (テストと、gemma3:12b での `famulus ask` の動作は確かめた)。
- 関係: Concordia の [運用モード](https://github.com/LUDIARS/Concordia) の設計 (`spec/plan/2026-12-14-operating-modes.md`、Revisor #279) の M14「判断の蒸留は Famulus に任せる」を受ける。Nexus (`LUDIARS/Nexus`) と同じく、C++ への作り直しは Excubitor の `native/` と Lapilli の決めごとに揃える。

## 持ち主の決定 (2026-12-14、原文)

> Famulusは単体での性能判断テストを用意しましょう。ついでにC++で作り直します。

Concordia の運用モードの設計への回答 (同日): 判断の蒸留 (API の LLM の判断をローカル LLM へ移す) は Famulus に任せる。

| # | 決定 |
|---|---|
| F1 | Famulus を C++ で作り直す。テストも C++ (Lapilli の `test_main` + ctest) |
| F2 | Famulus 単体で、ローカルモデルの判断の性能を測れるテスト (性能判断テスト) を用意する |
| F3 | Concordia の判断の蒸留 (教師 = API の LLM、生徒 = ローカル LLM) を Famulus が受け持つ |

### v0.2: 未決への回答 (2026-12-14、原文)

> 1 動きは今のままにしてFamulusの起動オプションでソロか組織かを選べるようにして。Ccから引数とる。
> 2それで
> 3性能評価テストはLLM使用してインプットとアウトプットで起動したLLMの判断とどのくらい差分があるかで判断する。Famulusにスキルを作って欲しい。

| # | 決定 |
|---|---|
| F4 | 起動オプション `--mode solo\|org` を足す。solo は今の動きのまま。Concordia が自分のモードを引数で渡す (R1、spec/feature/famulus.md §6) |
| F5 | 性能判断テストは LLM を使い、同じ入力に対する起動した LLM の判断と基準の LLM の判断の差分で判定する。手順は Famulus のスキル (第 3 章) |
| F6 | Revisor の審査は F-1 まで TS のテスト (`npm ci` + `npm test`)、F-1 から C++ のビルド + ctest |

## 1. 今の Famulus

| 部品 | TypeScript | 中身 |
|---|---|---|
| スポナー | `src/ollama.ts`、`transcript.ts`、`compaction.ts`、`hooks.ts`、`repl.ts`、`spawner.ts`、`config.ts` | OpenAI 互換の `/v1/chat/completions` クライアント、会話ログ JSONL、文脈の畳み込み、lifecycle hook、REPL。`spawn()` と `oneShot()` |
| 切り替え機 | `src/switcher/` (registry・select・blackbox・blackbox-store) | FT レジストリ (`~/.famulus/models.json`)、曖昧なときの Sonnet ワンショット (`claude -p`、Lapilli の `@ludiars/one-shot` 経由)、成長型ブラックボックスで Sonnet から卒業 (#5) |
| CLI | `src/cli.ts`、`bin/` | `famulus run` / `select` / `models` |
| テスト | `tests/switcher.test.ts`、`tests/blackbox.test.ts` (`node:test`) | 切り替え機とブラックボックス |

- npm パッケージ `@ludiars/famulus` を import している LUDIARS のサービスは、2026-12-14 時点で無い (Concordia・Lictor・Excubitor・Odeum・Canalis の src を確認)。C++ にしても壊れる呼び出し側は無い。外からの使い道は CLI にする。
- 約 1,100 行 (TypeScript) と小さく、Excubitor のような段階の細分は要らない。

## 2. C++ での構成 (F1)

| 項目 | 使うもの |
|---|---|
| 言語・ビルド | C++20、CMake。Windows は Visual Studio 17 2022 / x64 |
| 共通部品 | 既存のサブモジュール `lib/lapilli` の `native/`: `Lapilli::core` (JSON・子プロセス・ファイル I/O・parseArgs)、`Lapilli::net` (HTTP クライアント。Ollama などの OpenAI 互換の口を叩く)、`Lapilli::one_shot` (`claude -p` / `codex exec` の起動の境界。Sonnet ワンショットに使う)。`cpp/sqlite` (`lapilli::sqlite`。蒸留の記録だけ) |
| テスト | `Lapilli::test_main` + ctest。HTTP は Lapilli の HTTP サーバで偽の OpenAI 互換サーバを立てて差し替える。本物の Ollama・`claude` はテストから起動しない |
| 書き方 | Lapilli・Portus の C++ 版に揃える (タブ、日本語の `//` コメント、1 ファイル 1 責務)。審査は Praesidium と Anatomia の C++ チェック |

**依存の方針の変更**: 今の Famulus は「ランタイム依存ゼロ (node 組み込みのみ。例外は Lapilli の `@ludiars/blackbox` と `@ludiars/one-shot`)」で、永続化も依存を増やさないため JSON ファイルにしている (CLAUDE.md)。C++ 版では Lapilli の `native/` を通して Boost 1.87 (ヘッダ)・nlohmann_json・OpenSSL・Lorica に依存する。これは Lapilli 内製の部品とその前提なので、今の例外 (Lapilli 内製) の延長と読む。新しく足すのは `lapilli::sqlite` (システムの SQLite3) で、蒸留の記録 (第 4 章) にだけ使う。既存の JSON ファイル (`models.json`・`blackbox.json`) は形式を変えずに JSON のまま読み書きする。F-1 で CLAUDE.md の「スタック / 規約」をこの方針に書き換える。

**作り直す対象と、テストの元**:

| TypeScript | C++ | テストの元 |
|---|---|---|
| `ollama.ts` | OpenAI 互換クライアント | 新しく書く (偽サーバに対する要求・応答・エラー) |
| `transcript.ts` | 会話ログ JSONL (形式は変えない。Lictor の transcript relay が読む) | 同じ JSONL を TS 版と C++ 版で書き、一致を確かめる |
| `compaction.ts`、`hooks.ts`、`repl.ts`、`spawner.ts`、`config.ts` | スポナー | 新しく書く。env (`FAMULUS_*`、旧 `LICTOR_LOCAL_*`) の読み方は TS 版と一致させる |
| `switcher/registry.ts` | FT レジストリ (`models.json` の形式は変えない) | `tests/switcher.test.ts` の registry のケース |
| `switcher/select.ts` | Sonnet ワンショット (`Lapilli::one_shot`) | `parseSelection` / `buildSelectPrompt` のケース |
| `switcher/blackbox*.ts` | 成長型ブラックボックス (保存先 `~/.famulus/blackbox.json` の形式を変えない。人の OK 3 回で卒業、候補に無いモデルを指したら自動 NG) | `tests/blackbox.test.ts` のケース |
| `mode.ts` | 運用モード (`--mode` / `FAMULUS_MODE`) | `tests/mode.test.ts` のケース |
| `ask.ts` | `famulus ask` (標準入力の 1 問に答える) | `tests/ask.test.ts` のケース |
| `cli.ts` | `famulus` の CLI (サブコマンドと出力は変えない) | 新しく書く (stdout に `model_id` だけを出す、など) |

**突き合わせ**: TS 版を消す前に、(a) TS のテストのケースを C++ のテストに書き直して通す、(b) 同じ `models.json`・`blackbox.json`・会話ログを TS 版と C++ 版の両方で読み書きして一致を確かめる、(c) 第 3 章の性能判断テストを両方で走らせて結果が同じ範囲に入ることを確かめる。

## 3. 単体の性能判断テスト (F2・F5)

Concordia などの呼び出し側を通さずに、「Famulus が起動したローカル LLM (対象) は、この判断の機能をどれだけこなせるか」を Famulus だけで測る。

**v0.2 (F5)**: 判定のしかたは、LLM を使い、同じ入力に対する対象の判断と、基準の LLM の判断の差分で決める。手順の正本は Famulus のスキル `.claude/skills/famulus-eval/`。v0.1 の「LLM に採点させない、`expected` との一致だけで測る」は取り下げる。

### 3.1 流れ

1. 評価の組 (JSONL) を用意する。1 ケース = `system`・`prompt` と、任意の `expected` (人が付けた正解)・`compare` (比べる項目)。
2. 基準の LLM (スキルを動かしている LLM) が、**対象の出力を見る前に**、全ケースへ自分の判断を書く (`reference.jsonl`)。引きずられて差分が小さく出ないため。
3. 対象の判断を `famulus ask` で集める (`target.jsonl`。待ち時間も残す)。
4. 基準と対象を比べて差分を付ける (`diff.jsonl`)。

| grade | 条件 |
|---|---|
| `match` | 結論が同じ (JSON なら `compare` の項目がすべて同じ) |
| `minor` | 結論は同じで、言い回し・理由・余分な項目だけが違う |
| `major` | 結論が違う |
| `invalid` | 対象の出力が形に従っていない、または失敗した |

5. レポート (`report.md`): 一致率 = (`match` + `minor`) / 全件、重大差分率、不正率 (機能ごとにも)、待ち時間、`expected` があれば基準・対象それぞれの `expected` との一致率、`major` と `invalid` の一覧、前回との比較。最後に、その機能を対象に「任せられる / 条件付き / 任せられない」の判定と理由を書く。

### 3.2 差分は正誤ではない

基準の LLM も誤る。`major` のケースでは、どちらが妥当かを理由つきで書き、`expected` があれば並べる。`expected` が付いたケースで基準と `expected` の一致率が低いときは、基準の LLM がその機能に向いていないので、レポートでそう書く (対象の結果を信用しない)。

### 3.3 置き場所と契約

- リポジトリに入れるのは、合成の評価の組 (`eval/suites/`、人の発言・実在の ID を含まない) だけ。実際の判断から作った評価の組と、レポート (`~/.famulus/eval/`) は入れない。
- スキルは持ち主が対話で動かす。基準の LLM は持ち主の個人契約で動くので、Concordia などから無人で起動しない。蒸留 (第 4 章) の一致率は、教師 = Concordia が渡す API の LLM の判断との一致で数えるので、このスキルとは別の数え方になる。両者を並べて見るときは、どちらの基準で数えたかをレポートに書く。

### 3.4 C++ 版との関係

- スキルが使う Famulus の口は `famulus ask` だけ。C++ 版でも同じ CLI・同じ出力の形で作り直す (第 2 章の作り直しの表に `ask.ts` を足す)。
- C++ 版では、対象の判断の収集 (手順 3) と待ち時間の計測を `famulus eval --collect --suite <file> --model <tag>` として機械化してよい。差分の判定 (手順 4) は LLM の仕事としてスキルに残す。
- 作り直しの前後で同じ評価の組を回し、TS 版と C++ 版の対象の判断が同じ範囲に入ることを確かめる (第 2 章の突き合わせ (c))。

### 3.5 Revisor の審査との関係

- 審査で走らせるのは、`famulus ask` の部品のテスト (偽の `oneShot` で、入力の受け渡しと空の問いの扱い) まで。
- 本物のモデルでの評価は、Ollama と基準の LLM が要り時間もかかるので、審査に入れない。

## 4. 判断の蒸留 (F3)

Concordia の運用モードの設計 第 4.2 章の受け持ちの表のうち、Famulus の行をここで受ける。

| 口 (CLI) | 動き |
|---|---|
| `famulus judge --function <f> --judge-mode <api\|local\|distill> --input <file>` (`--mode solo\|org` は運用モード、spec/feature/famulus.md §6 で別物) | `local`: 生徒 (ローカル LLM) の判断を返す。`distill`: Cc から渡された教師の判断を記録し、生徒にも判断させて記録する (返すのは教師の判断)。`api` は Famulus を通さない (Cc が自分で API を呼ぶ) |
| `famulus judge correct --record <id> --value <json>` | 人の訂正を記録する (訂正を正にする) |
| `famulus distill status [--function <f>]` | 機能ごとの一致率 (直近 N 件)、件数、`local` へ移せる基準に届いたか |
| `famulus distill export --function <f> --out <suite.jsonl>` | 記録から、第 3 章の評価の組を作る (人の名前・ID を伏せる) |

- **教師の判断は Cc から渡す。** Famulus は API の LLM を呼ばない。組織名義の API キーを Famulus に持たせないため。
- 一致率は、評価の組と同じ `compare` (比べる項目) を使って機械的に数える (毎回の判断に基準の LLM を呼ぶと費用がかかるため)。結論が `compare` で表せない機能は、第 3 章のスキルで定期的に差分を見る。
- `local` への切り替えは Concordia の管理者の操作 (Concordia の CC-MODE-INV-06)。Famulus は基準に届いたことを出すだけ。
- 記録は SQLite (`lapilli::sqlite`)。保存期間と人ごとの削除は Concordia の log-retention に従う (第 6 章 R2)。
- few-shot の例の選び方と、生徒のモデルの選び方 (FT レジストリ・切り替え機) は Famulus の中で決める。Cc からは見えない (ブラックボックスのまま)。

## 5. 段階

| 段階 | 中身 | 完了の条件 |
|---|---|---|
| F-0 | この設計の合意。Revisor に登録 (済み、審査は `npm ci` + `npm test`)。TS 版に運用モード (`--mode`)・`famulus ask`・性能判断テストのスキルを入れる (済み、この PR) | 持ち主の承認 |
| F-1 | C++ の骨格 (CMake・Lapilli・ctest)、OpenAI 互換クライアント、`oneShot`・`ask`、運用モード。審査を C++ のビルド + ctest (`scripts\verify.cmd`) に切り替える | 偽サーバでのテストが通る。スキルの合成の評価の組で、TS 版と C++ 版の対象の判断が同じ範囲に入る |
| F-2 | 切り替え機 (レジストリ・Sonnet ワンショット・ブラックボックス) | TS のテストのケースが C++ で通る。同じ `models.json`・`blackbox.json` を読み書きできる |
| F-3 | スポナーの残り (REPL・会話ログ・畳み込み・hook) | 会話ログの JSONL が TS 版と一致。Lictor の transcript relay が読める |
| F-4 | 判断の蒸留 (`famulus judge` / `distill`) | Concordia の M-4 から呼べる |
| F-5 | TS 版の撤去、npm パッケージの公開停止 | 第 2 章の突き合わせが済む |

性能判断テスト (スキル) を F-0 で先に入れるのは、以降の作り直し (F-1〜F-3) で TS 版と C++ 版の判断を同じ物差しで比べるため。

## 6. レビュー

### R1 切り替え機の Sonnet と契約 (要対応)

切り替え機の Sonnet ワンショットは `claude -p` で、今はホストの CLI のログイン (個人契約) で動く。Concordia の組織モードから Famulus を呼ぶと、この呼び出しが組織の処理に個人契約を使うことになる (Concordia 運用モード R11、CC-MODE-INV-02)。

- 案: `famulus select` / `judge` に「Sonnet を使わない」指定 (`--no-cloud`) を足し、Concordia の組織モードからは常にこれを付ける。曖昧なときは決定論のフォールバックかブラックボックスの答えを使う。
- 別案: `Lapilli::one_shot` の API キー固定 (Concordia の T3 と同じ形) を使い、組織モードではキーで Sonnet を呼ぶ。キーを Famulus に持たせることになるので、第 4 章の「Famulus は API の LLM を呼ばない」と合わない。
- 推奨は前者。Famulus がクラウドの LLM を使うのは、持ち主が自分で `famulus` を使うとき (個人の利用) だけにする。

**v0.2 で解決 (F4)**: 動きは今のまま (solo) にし、起動オプション `--mode solo|org` で選べるようにした。Concordia が自分のモードを引数で渡す。`org` では Sonnet を呼ばず、卒業済みのルールかフォールバックで選ぶ (`spec/feature/famulus.md` §6)。TS 版に実装済み。

### R2 蒸留の記録の保存期間 (要対応)

記録には Concordia のカードの本文など、人の発言が入る。Concordia の log-retention の本文の期間 (既定 30 日) と人ごとの削除 (`/v1/privacy`) を Famulus の記録にもかける必要があるが、Famulus は Concordia の削除の仕組みとつながっていない。

- 案: Famulus に `famulus distill purge --before <time>` と `--subject <id>` を足し、Concordia の保存期間の処理から呼ぶ。Concordia の privacy の `not_covered` には載せない (届くようにする)。

### R3 評価の組の偏り (確認)

蒸留の記録から作った評価の組は、Concordia で実際に起きた判断に偏る (よく出る種類のカードばかりになる)。一致率が高くても、まれな種類で外すことがある。スキルのレポートは機能ごと・`expected` の値ごとに一致率を分けて出す。

### R5 基準の LLM が持ち主の個人契約で動く (確認、v0.2 で追加)

F5 で性能判断テストに LLM を使うことにしたので、基準の判断はスキルを動かす LLM (持ち主の Claude) が出す。持ち主が対話で動かす限り個人の利用だが、Concordia の定時処理などから無人で回すと、組織の処理に個人契約を使うことになる。スキルに「無人で起動しない」と書いた。組織で定期的に回したくなったら、基準を Concordia が渡す API の LLM (蒸留の教師) に替えた別の手順にする。

### R4 TS 版を使っている人がいない前提 (確認)

src の import は無かったが、持ち主の手元のスクリプトや Lictor の設定で `famulus run` / `select` の CLI を呼んでいる可能性はある。CLI のサブコマンドと出力の形は変えない (第 2 章)。npm パッケージの公開停止 (F-5) の前に、`famulus` を呼ぶ所を LUDIARS 全体で探す。

## 7. 未決

v0.1 の Q1・Q2 は v0.2 で決まった (F4・F6)。残る未決は無い。
