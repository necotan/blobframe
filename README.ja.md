<h1 align="center">BlobFrame</h1>

<p align="center">
  <a href="README.md">English</a> | 日本語
</p>

<p align="center">
  画像の中の領域を検出し、四角、接続線、マーカー、座標ラベル、四角の中のエフェクトで<br>
  「blob tracking」風の見た目を重ねるブラウザツールです。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black">
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white">
  <img src="https://img.shields.io/badge/Tweakpane-4-000000">
  <br>
  <a href="https://blobframe.vercel.app"><img src="https://img.shields.io/badge/Demo-Vercel-000000?logo=vercel&logoColor=white"></a>
</p>

## クイックスタート
インストール不要で、ブラウザですぐに試せます。

**[blobframe.vercel.app](https://blobframe.vercel.app)**

## 機能
画像を開くと、領域を見つけて四角で囲みます。見た目はすべて設定パネルから変えられ、スライダーを動かすとその場で描き直されます。

- **検出**: 3つの方式から選べます。
  - しきい値: 明るい(または暗い)領域を複数段階の輝度で探すので、大小の四角が混ざります。
  - Quadtree: 細かい部分ほど画像を小さく分割するので、輪郭や模様の周りに四角が集まります。
  - 色: 選んだ色の領域を探します(赤いものだけ、など)。色相の幅と、彩度と明るさの下限を調整できます。
  - どの方式でも四角の最小・最大サイズ、最大個数、ぼかし、余白を調整できます。画像の端から指定した幅には四角を出さないようにでき、大きな四角に重なる小さな四角を消すこともできます。
  - 検出結果は手で直せます。パネルの上の **Edit** を押し、四角をクリック(タップ)すると消え、画像の上をドラッグすると四角を足せます。検出の設定を変えても、直した内容は残ります。
- **四角**: 実線、破線、角だけの枠線と、全面またはメッシュの塗り。
- **四角の中**: ズーム、ぼかし、モザイク、ポスタライズ、2値化、サーモ風の配色、色ずれ、モノクロ、色付け、色反転を組み合わせられます。四角の外は、暗くする、モノクロにする、周辺減光、粒状のノイズ、走査線、方眼を加えられます。
- **接続線**: 四角を近い順に1本につなぐか、近いもの同士をつなぐか、最小全域木やドロネー三角形分割でつなぐか、指定した距離以内のものをすべてつなぐか、画像の下・中央・上から各四角へ線を引きます(スナップライン)。直線か曲線、実線か破線を選べます。線を四角の枠で止めることもできます。
- **マーカーとラベル**: 中心に十字、点、円を表示し、`X{x:03}Y{y:03}` のようなテンプレートからラベルを作ります(-> `X075Y034`)。重なったラベルは空いている位置へずらすか、隠すことができます。
- **元に戻す・やり直す**: パネルの上の **Undo** と **Redo**(Ctrl+Z、Ctrl+Shift+Z)で、設定の変更を1つずつ戻したり、やり直したりできます。スライダーは1回のドラッグを1つと数えます。
- **プリセット**: 16種類の標準の見た目(Default、Classic、Tracker、Quadtree Mesh、Invert、Blueprint、Hacker、ESP、Aimbot、Censor、Heat、Frosted、Constellation、Network、Radar、Clean)から始められます。自分の設定は JSON ファイルとして保存、読み込みできるほか、リンクにして共有できます(**Copy link**)。
- **書き出し**: JPEG、PNG、WebP から選び、品質と倍率(元の解像度の 10-200%)を指定して書き出します。**background** をオフにすると、重ねる部分だけを透過 PNG で書き出せます。箱の中のエフェクトを含めるかも選べます。**Share image** で共有シートを開いて写真への保存やチャット、SNS への送信ができ、**Copy image** でクリップボードにコピーできます。

処理はすべてブラウザ内で行い、画像をアップロードすることはありません。

今は画像のみ対応で、動画対応を予定しています。今後の予定は [docs/requirements.md](docs/requirements.md) を参照してください。

## 使い方
1. 画像をページにドロップするか、貼り付けるか、**Open image** から開きます。
2. **Preset** フォルダで見た目を選びます。
3. **Detect** フォルダで、四角が思った場所に付くまで検出を調整します。四角を1つずつ直すときは、パネルの上の **Edit**(または E キー)を押し、余計な四角をクリック(タップ)して消し、足りない場所は画像の上をドラッグして足し、**Done**(または Esc)で戻ります。画像の下の **Done** の隣に **Undo**(Ctrl+Z)、**Redo**(Ctrl+Shift+Z)、**Clear** があります。
4. ほかのフォルダ(Box effect、Fill、Stroke、Lines、Marker、Label、Background)で見た目を変えます。画像を長押しすると、押している間だけ元の画像を表示して見比べられます。パネルの上の **Undo** と **Redo** で、変更を戻したりやり直したりできます。
5. **File** フォルダで形式、品質、倍率を選び、**Export image** で書き出します。JPEG(既定)ならカメラの写真と同じくらいの大きさです。PNG は劣化しませんが数倍の大きさになります。WebP は最も小さくなりますが、大きな写真では数十秒かかり、Safari では PNG で保存されます。スマホでは **Share image** を使うと、「ファイル」アプリを通さずに写真への保存やほかのアプリへの送信ができます。

線の太さや文字の大きさは画像の大きさに合わせて変わるので、同じプリセットなら小さい画像でも大きい画像でも同じ見た目になります。

## 開発
サーバーやデータベースは不要です。

### 必要なもの
- Node.js 24.22.3 以降(24.x)

### 手順

1. リポジトリをクローン
   ```bash
   git clone https://github.com/necotan/blobframe.git
   cd blobframe
   ```
2. 依存パッケージをインストール
   ```bash
   npm install
   ```
3. 開発サーバーを起動
   ```bash
   npm run dev
   ```
4. ターミナルに表示された URL(通常は `http://localhost:5173`)を開きます。

### コマンド
- `npm run build`: 型チェックをして `dist/` にビルド
- `npm run preview`: ビルド結果をローカルで配信
- `npm run lint`: ESLint(警告も失敗扱い)
- `npm run typecheck`: 型チェックのみ
- `npm test`: 検出のユニットテスト(`node --test`)

### Git フック(変更をコミットする場合)
コミットする場合は、クローンごとに1回 `.githooks/` のフックを有効にしてください。
```bash
git config core.hooksPath .githooks
```
`pre-commit` は `npm run lint`、`npm run typecheck`、`npm test` を実行し、`commit-msg` は1行目の書式を確認します。アプリを動かすだけなら不要です。

### 設計ドキュメント
- [docs/requirements.md](docs/requirements.md): 機能、今後の予定、やらないこと
- [docs/architecture.md](docs/architecture.md): 処理の流れ、座標系、検出方式や見た目の項目を追加する手順
- [docs/settings.md](docs/settings.md): 設定キー、単位、プリセットの互換性

## 技術スタックとクレジット
このプロジェクトは以下の技術とオープンソースライブラリで作られています。

- **ビルド**: [Vite](https://vite.dev/)
- **フレームワーク**: [React](https://react.dev/) / [TypeScript](https://www.typescriptlang.org/)
- **スタイリング**: [Tailwind CSS](https://tailwindcss.com/)(v4)
- **設定パネル**: [Tweakpane](https://tweakpane.github.io/docs/)
- **アイコン**: [Lucide](https://lucide.dev/)(ISC ライセンス)
- **フォント**: [Roboto Mono](https://fonts.google.com/specimen/Roboto+Mono)([Fontsource](https://fontsource.org/) 経由、SIL OFL 1.1)
- **検出**: Web Worker 上の独自実装(しきい値と連結成分ラベリング、積分画像による Quadtree、HSV の色範囲)
- **描画**: Canvas 2D
- **ホスティング**: [Vercel](https://vercel.com/)

## ディレクトリ構成

```text
/
├── src/
│   ├── App.tsx            # 画像の読み込み(ファイル、ドロップ、貼り付け)、検出と描画の実行、書き出し
│   ├── components/        # ControlPane(Tweakpane の設定パネル)
│   │   └── pane/          # Tweakpane のカスタマイズ(自前のドロップダウン、フォルダのアイコン、CSS)
│   └── lib/
│       ├── settings.ts    # 設定の型、既定値、保存済み JSON の読み込み
│       ├── presets.ts     # 標準プリセット
│       ├── history.ts     # 設定と四角の手直しの、元に戻す・やり直すための履歴
│       ├── shareLink.ts   # 設定を入れた共有リンク(URL のハッシュ)
│       ├── exportSettings.ts # 書き出しの形式、品質、倍率
│       ├── shareImage.ts  # 書き出した画像の共有シートとクリップボードへのコピー
│       ├── image.ts       # 画像の読み込み、端末で扱えない大きさの画像の縮小
│       ├── detect/        # detector.ts(メインスレッド側)、detect.worker.ts、threshold.ts、quadtree.ts、color.ts、common.ts
│       └── render/        # render.ts(レイヤー描画)、connections.ts(線の組み合わせ)、lineEnds.ts(線の端の切り取り)、label.ts(ラベルのテンプレート)
├── docs/                  # 設計ドキュメント(requirements、architecture、settings)
├── .githooks/             # pre-commit、commit-msg
├── index.html
├── vite.config.ts
└── package.json
```

## 免責事項

**1. データの取り扱いとプライバシー**
画像はブラウザ内でのみ処理され、どのサーバーにも送信されません。設定はブラウザのローカルストレージに保存されます。

**2. 動作環境**
最新の Chrome、Edge、Safari、Firefox での動作を想定しています。すべての端末やブラウザでの動作は保証しません。また、メモリの少ない端末ではとても大きな画像の処理が遅くなったり失敗したりすることがあります。

**3. 免責と責任の制限**
本ソフトウェアは個人のプロジェクトで、現状のまま提供されます。利用によって生じたいかなる損害についても、開発者は責任を負いません。ご自身の責任で利用し、処理・公開する画像の権利を持っていることを確認してください。
