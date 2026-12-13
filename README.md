# Syobon Action (しょぼんのアクション) — ブラウザ版

[akemin-dayo/OpenSyobonAction](https://github.com/akemin-dayo/OpenSyobonAction) (C++ / SDL 1.2) を JavaScript に 1:1 移植したもの。

## 遊び方

`index.html` をブラウザでダブルクリックして開くだけ（サーバー不要、画像・音・フォントは `js/assets.js` に埋め込み済み）。

| キー | 動作 |
|---|---|
| ← → | 移動 |
| Z / ↑ （; でも Z 扱い） | ジャンプ |
| ↓ | 土管に入る |
| Enter / Z | スタート |
| 1〜9 （タイトル画面） | ステージ選択 (1-1 〜 3-1) |
| 0 （タイトル画面） | ランダムステージ |
| Space | 押している間 60fps (倍速) |
| O | 自滅 |
| F1 | タイトルへ |
| Esc | 終了（原作通り "EXITING..." で止まる。再開はリロード） |

ゲームパッド: 軸0/1 で移動、ボタン1でジャンプ（`joyconfig.h` と同じ）。
`index.html?nosound` で音なし起動（原作の `-nosound`）。

## ファイル構成

| ファイル | 元ファイル |
|---|---|
| `js/main.js` | `main.h` + `main.cpp`（`tools/translate.py` で自動変換） |
| `js/loadg.js` | `loadg.cpp` |
| `js/dxlib.js` | `DxLib.h` / `DxLib.cpp` + `main.cpp` 内の SDL 依存サブ関数 + `main()` |
| `js/assets.js` | `res/` `SE/` `BGM/`（base64、フォントは使用文字だけにサブセット化） |

## 移植の方針

- **ゲームロジックは機械変換**: clang の型付き AST を使い、`int / int` → `idiv()`（0 方向切り捨て）、`double → int` → `Math.trunc()`、`int` 配列 → `Int32Array`、`byte` → `Uint8Array` に変換。コメントやインデントも元のまま。
- **検証**: 元の C++ をヘッドレスでビルドし、同じ入力列・同じ乱数列で JS 版と毎フレームのゲーム状態（位置・速度・敵/ブロック配列など）を比較。全ステージを含む 20 万フレーム以上で完全一致。
- **描画**: SDL_gfx の楕円アルゴリズムなどを 1px 単位で再現（アンチエイリアス無し）、カラーキー `#99FFFF` 透過、TTF_RenderUTF8_Solid 風の 2 値文字。
- **音**: SDL_mixer 相当を Web Audio で（SE 8 チャンネル、BGM 音量 50%/40%）。
- **ヒントブロックの WaitKey()** は async/await で「キーを押すまで止まる」挙動をそのまま再現。

## 再生成

```
python3 tools/translate.py <パース用ディレクトリ> js/main.js     # clang++ の -ast-dump=json が必要
python3 tools/build_assets.py <OpenSyobonAction> js/assets.js  # fonttools が必要
```
