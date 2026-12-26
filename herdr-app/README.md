# WezTerm の設定を herdr-app に移したもの

dotfiles の `wezterm/` (2026-11-27 時点) を、herdr-app 0.1.18 の設定に書き換えたもの。
herdr-app のソースと照合してあるが、実機ではまだ試していない。

## 入れ方

`scripts/dot.sh setup` が herdr-app と herdr-core を入れ、このフォルダのファイルを `~/.config/herdr-app/` にリンクする
(Windows では `%USERPROFILE%\.config\herdr-app`。リンクは `scripts/links.conf`)。
WSL を使う Windows では、Windows 側 (Git Bash) → WSL の中の順に実行する。WSL の中にも herdr-core が入り、
herdr-app はそれを This computer として使う (`settings.json` の `"wsl"`。herdr-app 0.1.19 から)。

リンクするのは、このフォルダにあるファイルとフォルダだけ。`~/.config/herdr-app/` の他のもの
(`AGENTS.md`、`view.json`、同梱のテーマ・レイアウト・mod、mod のデータの `data/`) は herdr-app が書き換えるのでリンクしない。

- `themes/` と `layouts/` はファイル単位でリンクする。herdr-app が同梱のテーマとレイアウトを同じフォルダに書き込むため
- 同梱のレイアウトと同じ名前のファイルを編集すると、herdr-app が別名に退避して同梱のものを書き戻す。
  レイアウトを足すときは、同梱に無い名前にする
- `settings.json` はズームなど herdr-app 自身の値も書き戻す (リンクは壊さず、リンク先のこのファイルに書く)。
  コミット前に差分を確認する

初回の確認:

1. Settings → Machines で This computer が WSL のディストリ (`settings.json` の `"wsl"`) になっていること。
   違えば選び直して Restart する。新しいスペースが WSL のシェルで開けばよい
2. レイアウトを `wezterm` に切り替える: `herdr-app do layout.switch --name wezterm` (設定画面のレイアウト一覧からも選べる)
3. mod を確かめる: `herdr-app check ~/.config/herdr-app/mods/wez-status`
4. `herdr-app status` にエラーが無いこと

`"wsl"` の値は `wsl -l -v` に出るディストリビューション名。

## 入っているもの

| ファイル | 中身 | 元の WezTerm 設定 |
| --- | --- | --- |
| `keys.json` | キーバインド (LEADER の後のキーは `mods/wez-status/leader.json`) | `keybindings.lua` |
| `settings.json` | フォント・行の高さ・テーマ | `.wezterm.lua` |
| `themes/sakura.json` | Sakura の配色。端末の 16 色と UI の色をそろえた herdr-app だけの色で、WezTerm の Sakura (iTerm2-Color-Schemes) とは違う。決まりは `DESIGN.md` | `color_scheme`、`colors.lua` |
| `DESIGN.md` | 見た目の決まり (色・形・反応と動き・記号)。mod を書くときに合わせる | (新規) |
| `layouts/wezterm.json` | 下にタブバーと右ステータス、サイドバーは細いレールで始める、非アクティブペーンを暗く、背景の透過、通知は `sakura-toast` で描く、端末の Ctrl+クリックは `file-view`・`md-view` の順に渡す (`link_handlers`)。端末の右クリックメニューは `wez-menu` で出す (`terminal_menu`)。ペインの間隔・角・背景の濃さ・フォーカス枠の太さ・下のステータス行は Settings → Look で選べる (選んだ値は `settings.json` の `layouts.wezterm`) | `format.lua`、`background.lua` |
| `mods/wez-status/` | 右ステータス (モード表示と時刻)、LEADER モード (`leader.json`)、リサイズモード、デタッチ、ラベルジャンプ (`LEADER f`)、サイドバーの折りたたみ (縁のドラッグで 160px より狭くしたら、放したときにレールの幅まで畳む)、ワークツリーのダイアログを開く | `status.lua`、`leader`、`key_tables.resize_pane` |
| `mods/wez-tabs/` | 下のタブバー。同梱の `tabs` mod の複製で、最小化・最大化・閉じるのボタンを描かない (`Alt+F4`・`Win+↑`/`↓`・タブバーのダブルクリックで代わりになる)。ズーム中のタブには Nerd Font の虫眼鏡を出す。タブはピル形で、選んだタブを桜色で色づける。エージェントの作業が終わった瞬間に、タブの状態の印の場所で星が一度またたく。ラベルジャンプのラベルも描く。閉じるボタンの場所はどのタブにも取り、選んだタブと触れているタブにだけ見せる (選んだ瞬間にタブの幅が変わらない)。入りきらないタブはスクロールバーを出さず、Shift+ホイール (横のホイール) で見る。ドラッグ中は入る場所に線を出す。右クリックは `wez-menu` | `window_decorations = "RESIZE"` |
| `mods/wez-pane/` | ペーンのヘッダー。同梱の `pane` mod の複製で、ラベルジャンプのラベルを描く | (新規) |
| `mods/wez-agents/` | サイドバーのエージェント一覧。同梱の `agents` mod の複製で、ラベルジャンプのラベルを描く。エージェントの作業が終わった瞬間に、状態の印の場所で星が一度またたく。名前の後ろの「· タブの名前」は、名前を全部出してなお余る幅があるときだけ出す | (新規) |
| `mods/gwt-worktree/` | worktree の作成・開く・削除のダイアログ。同梱の `worktree` mod の複製で、普通の clone では git-wt と同じ `<repo>/.wt/<ブランチ名>` に作り、`.wt` に git-wt と同じ `.gitignore` を置いて本体の `git status` に出さない。`<project>/.git` が実体の bare の構成 (旧 gwt-init) では `<project>/<ブランチ名>` に作り、bare ルートのスペースからも操作できる。どちらもブランチ名の `/` はそのままフォルダの区切りになる。作成のときは元にするブランチ (`from`。一覧から選ぶ。最初は今のブランチ) と置き場所 (`folder`。空なら上の既定で、作られるパスが薄く出る) を指定でき、置き場所の候補は `folders.json` の `folders` に書く (`~/` と `{repo}` が使える)。削除のときに `b` でマージ済みのブランチも消せ、`/` で作られた親フォルダ (`feat/` など) は空になったものだけ消す (git-wt が置く `.gitignore` と `README.md` だけが残ったものも空とみなす) | herdr の `[worktrees]` |
| `mods/gwt-spaces/` | サイドバーのスペース一覧。同梱の `spaces` mod の複製で、本体の clone (同梱版と同じ) や bare ルートのスペースを親にして worktree をツリーで並べ、worktree のスペースに `リポジトリ/ブランチ`、bare ルートのスペースに `リポジトリ` の名前を付ける。cd で別の場所に移ると付け直し、リポジトリの外や普通のリポジトリに出たら herdr の自動の名前に戻す。自分で付けた名前は変えない (ツリーの中ではブランチだけ表示)。親の行の右端のボタンでリポジトリごとに畳める。選んでいる行の頭に花びらの印を出す。ラベルジャンプのラベルも描き、`gwt-spaces.fold:<マシン名>` でマシンを開閉する。ブランチの GitHub の PR (番号。緑: open・灰: draft・桜: merged・赤: closed。同じブランチに PR がいくつもあれば open → draft → merged → closed の順、同じ状態なら新しいものを出す) と CI (✓ ✗ ●) を行の右に出し、クリックでブラウザに開く。PR の無いブランチは Actions の最新の実行を出す。`gh` が要る (リモートのマシンではログインシェルの PATH から探す)。行にマウスを載せると出る 📌 でスペースをピンし、一番上の「Pinned」にまとめる (agents のピンと同じ。LEADER 1〜9 の番号もピンが先になる)。親 (本体の clone や bare ルート) をピンすると worktree もツリーのまま一緒に移り、worktree だけピンするとツリーから抜けて上に出る。ピンを外すと、ピンを付ける前に後ろにあったスペースの前へ戻る。ピンは herdr-app の `shared` に残す (agents と違い herdr-core には残らない) | herdr のサイドバー |
| `mods/agent-goto/` | エージェントとペーンの端末を探して移る (`LEADER s`)。TUI の Go to と同じく、開いた直後は `j`/`k` で行、`←`/`→` でスペース、`a`/`b`/`w`/`i`/`d` で状態 (すべて・blocked・working・idle・done) を絞り込み、`/` で文字の検索 (名前・スペース・タブ・フォルダ・状態の言葉) に入る | herdr の Go to (`prefix+g`) |
| `mods/md-view/` | Markdown を右のペーンに整形して出す (`LEADER m`)。今のペーンのフォルダ (git の中は無視したものを除く) と、そのマシンの Obsidian の vault (nvim の obsidian.nvim と同じく `OBSIDIAN_VAULT_PATH`、無ければ `~/Documents/slip-box`。ログインシェルで読むので `.zprofile` などに書く) の `.md` から選ぶ。今のペーンの nvim で開いている `.md` は、今のバッファ (nvim)、ほかのバッファ (nvim buf) の順に一覧の先頭に出る (WSL などのマシンのみ。手元の Windows の nvim は見ない)。保存すると読み直し、相対リンクの `.md` と `[[ノート名]]` は同じペーンで辿り (`‹` `›` で戻る・進む)、http はブラウザで開く。front matter はコードとして、`> [!NOTE]` などの callout は絵文字と太字の見出しにして出す。端末で `.md` を Ctrl+クリックしても、クリックしたペーンの右に開く (同じタブの md-view のペーンは閉じてから開く) | (新規) |
| `mods/file-view/` | 端末で Ctrl+クリックした画像 (png・jpg・gif・webp・bmp・svg) と CSV・TSV を、クリックしたペーンの右に出す。画像はペーンに合わせた大きさで出し (画素の絵は原寸より大きくしない)、見出しの `Fit` / `100%` で原寸と切り替える。CSV・TSV は表にして、見出しの行を残したまま縦に送り、数字だけの列は右に寄せる (先頭 4 MiB まで)。どちらも書き換えると読み直す。同じタブで別のファイルを開くと、前の file-view のペーンを閉じてから開く。`image()` はアプリのフォルダの中しか読めないので、画像は `mods/file-view/.cache/` に写してから出し、ペーンを閉じると消す (消し損ねた写しは 1 日で消す) | (新規) |
| `mods/undo-close/` | 閉じたペーンとタブを戻す (Rex の Undo Close)。閉じるときに端末を止めずに画面から外し (`terminal.park`)、`ctrl-shift-u` で閉じた順の逆に戻す。戻した端末は同じプロセスのままで、閉じていた間の出力とスクロールバックも残る。戻せるのは閉じてから 60 秒、新しいほうから 32 個まで。期限は herdr-core で動く見えない端末 (`sleep 60` の後に `hc kill`) が数えるので、アプリを閉じていても終わる。`keys.json` のペーン・タブを閉じるキーと、`wez-pane`・`wez-tabs` の閉じるボタン、`wez-menu` の Close がこの mod を通る。レイアウトの下部バーに幅 0 のブロックとして置く | (新規) |
| `mods/wez-menu/` | 右クリックメニュー。同梱の `menu` mod の複製で、タブの Close とペーンの Close pane を `undo-close` を通して閉じ、`ctrl-shift-u` で戻せるようにする。`wez-tabs`・`gwt-spaces` の右クリックと、レイアウトの `terminal_menu` で使う | (新規) |
| `mods/sakura-toast/` | 通知。同梱の `toast` mod の複製で、ゆっくり現れてゆっくり消える。アイコンの無い通知の頭は花にする。`layouts/wezterm.json` の `"toast"` で使う | (新規) |
| `mods/sd-anim/` | 透過アニメーション。レイアウトのサイドバー下部のブロックに置く (`ctrl-shift-alt-b` の `layout.toggle:sd-anim` で表示を切り替え、レールに畳んでいる間は描かない) | `background.lua` の 3 層目 |
| `upstream/` | 複製元にした同梱 mod (`<版>/<名前>/`) と、herdr-app の `LICENSE` (Apache-2.0)。リンクはしない | (新規) |

## 本家の更新を取り込む

同梱 mod は起動のたびに herdr-app の版に戻るが、複製 (`wez-tabs`・`wez-pane`・`wez-agents`・`gwt-spaces`・`gwt-worktree`・`sakura-toast`・`wez-menu`) は更新されない。そのままでも動き続けるので、取り込むのは本家の新しい機能が欲しいときか、API が変わって壊れたときだけでよい。

1. 本家が何を変えたかを見る (dotfiles の `herdr-app/` で): `git diff --no-index upstream/0.1.18/tabs/main.js ~/.config/herdr-app/mods/tabs/main.js` (Windows のフォルダは `/mnt/c/Users/<ユーザー>/.config/herdr-app/mods/`)
2. 小さな変更なら、複製に手で当てる。大きく書き換わっていたら、`herdr-app do mod.clone '{"name":"tabs","as":"tabs-new"}'` で複製し直し、複製の冒頭の「同梱版からの変更」を当て直してから元の名前に差し替える
3. 新しい版の同梱 mod を `upstream/<版>/` に保存し (改行は LF にする)、複製の `mod.json` の `cloned_from.version` と冒頭の版を合わせる

複製と `upstream/` は herdr-app の同梱 mod を元にしており、Apache-2.0 に従う (`upstream/LICENSE`)。変えた箇所は各複製の冒頭に書いてある。

## キーの対応

herdr-app 自体がマルチプレクサなので、`herdr.lua` の「herdr のペーンなら prefix キーを送る」切り替えは要らなくなった。
各キーは herdr-app のコマンドに直接つながる。

| キー | WezTerm (herdr 外 / herdr 内) | herdr-app |
| --- | --- | --- |
| `ctrl-tab` / `ctrl-shift-tab` | タブ移動 | `tab.next` / `tab.prev` |
| `ctrl-1`〜`8` / `ctrl-9` | タブ選択 / 最後のタブ | `tab.select` / `wez-status.last-tab` |
| `LEADER 1`〜`9` | herdr のワークスペース (WezTerm のタブは `ctrl-shift-1`〜`9`) | `space.select`。どちらも同じ動きになるので `LEADER` の方だけにした。`ctrl-shift-数字` は、Windows の GPUI が Shift を外した記号 (JIS 配列なら `ctrl-!`) として受け取るため、配列ごとに書き分けが要る |
| `ctrl-shift-t` | 新しいタブ | `tab.new` |
| `ctrl-shift-w` | タブを閉じる | `undo-close.close-tab` (確認なし。`ctrl-shift-u` で戻せる) |
| `ctrl-,` / `ctrl-.` | 下に分割 / 右に分割 | `pane.split:down` / `pane.split:right` |
| `ctrl-shift-q` | ペーンを閉じる | `undo-close.close` (`ctrl-shift-u` で戻せる) |
| `ctrl-shift-u` | (新規) 閉じたペーン・タブを戻す | `undo-close.undo` |
| `ctrl-shift-h/j/k/l`、`ctrl-shift-矢印` | ペーン移動 | `pane.go` |
| `ctrl-alt-shift-h/j/k/l`、矢印 | ペーンのサイズ変更 | `pane.resize` (20px ずつ) |
| `LEADER r` | リサイズモード | `wez-status` mod のリサイズモード (h/j/k/l・矢印、Esc・Enter・Ctrl+C で抜ける) |
| `ctrl-shift-z` | ズーム | `pane.zoom` |
| `ctrl-shift-pageup/down` | タブの並べ替え | `tab.move` |
| `shift-pageup/down` | スクロール | `terminal.scroll` |
| `ctrl-shift-c` / `v`、`ctrl-insert` / `shift-insert` | コピー / 貼り付け | `terminal.copy` / `terminal.paste` |
| `ctrl-shift-x` | コピーモード | `wez-status.copy`。h/j/k/l・矢印・`0`/`$`・`g`/`G`・`ctrl-b`/`f`/`u`/`d` で動き、`v` (文字)・`V` (行) で選び始め、`y` でコピーして抜ける。Esc・`q`・`ctrl-c` で抜ける。右下は `COPY`、選んでいる間は `VISUAL` |
| `ctrl-shift-f` | 検索 | `terminal.search` |
| `ctrl-shift-p` | コマンドパレット | `app.palette` |
| `ctrl-shift-<` / `>` / `ctrl-0` | 文字の大きさ | `app.zoom_out` / `zoom_in` / `zoom_reset` (アプリ全体の拡大縮小) |
| `ctrl-shift-m` | 隠す | `window.minimize` |
| `ctrl-shift-n` | 新しいウィンドウ | `space.new` (herdr-app は 1 ウィンドウなので、スペースで代用) |
| `alt-enter` | 全画面 | `window.maximize` (全画面のコマンドは無い) |
| `LEADER s` | ワークスペース選択 (herdr 内では herdr の Go to) | `mod.open:agent-goto` (エージェントと端末を状態でも絞り込む) |
| `LEADER m` | (新規) Markdown を右に開く | `mod.open:md-view` |
| `LEADER t` | herdr セッション選択 | `mod.open:picker` (スペースとタブの絞り込み) |
| `LEADER S` | ワークスペース作成 | `space.new` |
| `LEADER $` | ワークスペース名の変更 | `space.rename` |
| `LEADER n` / `o` / `x` | herdr のワークツリー作成 / 開く / 削除 | `gwt-worktree` のダイアログ。`n` は Tab で branch・from・folder の欄を移る。from は打つとブランチの一覧が絞られ、↑↓ で選んだ行が元になる。folder は ↑↓ で候補を入れる。本体の clone や bare ルートから `x` を押すと、消す worktree を一覧から選ぶ |
| `LEADER f` | (無し) | `wez-status.jump` (今のタブのペーン・今のスペースのタブ・スペース・エージェントに `a`/`s`/`d`… のラベルを出し、打ったラベルの先へ移る。リモートのマシンがあるときは、Spaces のマシンの見出し (開閉) と新しいスペースのボタンにも出す。Backspace で 1 文字戻し、Esc で抜ける) |
| `LEADER p` | ペインの入れ替え (WezTerm の `PaneSelect` の `SwapWithActive`) | `wez-status.swap` (今のタブのほかのペーンに `a`/`s`/`d`… のラベルを出し、打ったペーンと今のペーンを入れ替える。右下は `SWAP` になり、Esc で抜ける) |
| `LEADER e` | herdr のサイドバー | `wez-status.sidebar` (消さずに細いレールと元の幅で切り替える。herdr の compact 表示) |
| `LEADER d` | herdr のデタッチ | `wez-status.detach`。macOS では `app.quit` (ウィンドウを閉じてもアプリが残るため)、それ以外では `window.close`。どちらも端末は herdr-core で動き続ける |
| `LEADER T` | herdr の外のシェル | `space.new` をこのマシン (Windows 側) に作る |
| herdr の `prefix+ctrl+k` / `ctrl+j` | 前 / 次のワークスペース | `LEADER ctrl-k` / `ctrl-j` (`space.prev` / `space.next`) |
| herdr の `prefix+ctrl+g` / `ctrl+t` (popup) | lazygit / gtodo を重ねて開く | `LEADER ctrl-g` / `ctrl-t` (`wez-status.popup`)。選択中のペーンのマシンとフォルダで起動し、終わると閉じる |
| herdr の `prefix+ctrl+h` (pane) | hunk を一時的なペインで開く | `LEADER ctrl-h` (`pane.split` に `argv`)。プログラムが終わるとペインも閉じる |
| `ctrl-backspace` | 前の単語を削除 | `send:` で Ctrl+W を送る |
| `¥` / `alt-¥` | `\` / `¥` を送る | `send:` (下の「確かめること」を参照) |

mac 用の `cmd-` のキーも同じファイルに入れてある (WezTerm の `SUPER` と同じ)。

`ctrl-shift-q` と `ctrl-shift-u` は `global` に加えて `terminal` にも書いている。Windows では端末にフォーカスがあると、`global` に書いただけではこの 2 つが効かなかった (キーは `ctrl-shift-q` の名前でアプリに届いていて、`ctrl-shift-t` などは効く。何が先に取っているかは分かっていない)。

## LEADER

`ctrl-space` は `wez-status.leader` だけに割り当て、その後の 1 キーは `mods/wez-status/leader.json` で決める。
keys.json の連続キー (`"ctrl-space s"`) を使わないのは、GPUI が待っている途中の状態を mod から読めず
右下に `LEADER` を出せないのと、待ち時間が 1 秒固定で変えられないため。

- `timeout_ms`: 何も押さずに LEADER を抜けるまでの時間 (WezTerm と同じ 2000)
- `keys`: キーと動作。キーは GPUI の書き方 (`s`、`shift-s`、`escape`)。Windows では Shift と数字・記号の組み合わせは
  Shift を外した記号になる (`shift-4` ではなく `$`)。動作は keys.json と同じ書き方 (`"name"`、`"name:値"`、`{ "command", "args" }`)
- 割り当ての無いキーと Esc は、何もせずに LEADER を抜ける
- `leader.json` は保存するとすぐ読み直す。壊れた JSON はエラーのトーストを出し、直前の割り当てで動き続ける。
  `main.js` を変えたときは herdr-app の再起動が要る

## 移せなかったもの

| WezTerm の設定 | 理由 | 代わり |
| --- | --- | --- |
| ステータスのバッテリー | mod からバッテリーを読めない | 無し |
| コピーモードの単語の移動 (`w`/`b`/`e`)・`f`/`t` のジャンプ・`o`・矩形選択、`search_mode` のキーテーブル | herdr-app の選択のコマンドは上下左右・ページ・行頭行末・先頭末尾だけで、コピーモードは `wez-status` で組み立てている | 上下左右と行頭行末で動く。検索は `ctrl-shift-f` |
| QuickSelect (`ctrl-shift-space`) | 無い | 無し |
| 文字の選択 (`ctrl-shift-u`) | 無い | OS の文字入力 (`ctrl-shift-u` は `undo-close` の戻すに使う) |
| スクロールバックの消去 (`ctrl-shift-b`) | コマンドが無い | シェルで `clear` |
| 設定の再読み込み (`ctrl-shift-r`) | herdr-app は保存すると自動で読み直す | 不要 |
| デバッグ表示 (`ctrl-shift-d`) | 無い | 無し |
| ぼかし無しの透過 (`window_background_opacity = 0.7`) | herdr-app の透過は、Windows でも macOS でもすりガラス (`window_blur`) のときだけで、ぼかしの強さも変えられない (`window_blur: false` にすると透けずに真っ暗になる) | すりガラスのまま、ペーンの背景を 65% (`#18131ea6`) にした。後ろの動画の動きが分かる薄さで、60% では等倍のディスプレイで文字のふちが背景に抜けてギザギザが目立った。Windows の「透明効果」がオフだと透けない |
| 背景の家紋画像 | レイアウトの背景画像は大きさと不透明度を指定できない | 無し |
| 左下のアニメーションを文字の後ろに描く | 同上。また GPUI は APNG を動かさない (GIF と WebP だけ) | サイドバーの下部に `sd-anim` mod のブロックとして置く (不透明度 0.4)。素材は dotfiles-assets の `sd_animation.webp` (APNG と同じ元動画から 150×200 で作ったもの)。mod の `image()` はアプリのフォルダの中しか読めないので、`dot.sh assets` が `~/.config/herdr-app/assets/` にリンクを張る。素材が無い環境ではブロックを隠す |
| 游明朝・Hiragino へのフォールバック指定 | フォントは 1 つしか指定できない | 日本語は OS のフォールバックに任せる |
| 右クリックメニューと「+」メニューの worktree の項目を gwt-worktree にする | 同梱の `menu`・`new-menu` mod が同梱の `worktree` mod を名前で開くため、複製しない限り差し替えられない | `LEADER n` / `o` / `x` を使う (メニューから作ると `~/.herdr/worktrees` に作られる) |
| 状態に応じたペーン枠の色 | 枠の色は通常とフォーカスの 2 つだけ | 各ペーンのヘッダーに状態が出る (herdr-app 標準) |

## 確かめること

実機で最初に試してほしいもの。合わなければ数字やキーを直す。

- [ ] `ctrl-space` で右下が `LEADER` になり、続けて `s` `r` `e` などが効く。2 秒で抜け、nvim などに余計な Ctrl+Space が届かない
- [ ] `LEADER f` でペーン・タブ・Spaces・Agents にラベルが出て、打つとそこへ移る。Esc やクリックで抜けるとラベルが消える
- [ ] `LEADER p` で今のペーン以外にラベルが出て、打ったペーンと入れ替わる。入れ替えた後もフォーカスが元のペーン (動いた方) に残る
- [ ] Spaces の行にマウスを載せると 📌 が出て、押すと「Pinned」に移る。親 (本体の clone や bare ルート) は worktree ごと移り、もう一度押すと元の場所に戻る。再起動してもピンが残る
- [ ] `ctrl-shift-x` のコピーモードで、動かすとカーソル (1 文字の選択) が動き、`v` で範囲を選んで `y` でコピーできる。抜けると選択が消える
- [ ] `ctrl-9` で最後のタブに移る
- [ ] ペーンのヘッダーの × とタブバーの × で閉じたものも `ctrl-shift-u` で戻る
- [ ] nvim で `.md` を開いたペーンで `LEADER m` を押すと、そのファイルが先頭 (nvim) で選ばれている
- [ ] `LEADER m` で `.md` を選ぶと右のペーンに出て、nvim で保存すると 1 秒ほどで変わる。`[[ノート名]]` と相対リンクで移り、`‹` で戻れる
- [ ] `LEADER r` のリサイズモードで h/j/k/l が効き、Esc でキー入力がペーンに戻る
- [x] `LEADER ctrl-g` の lazygit が WSL のワークスペースで開き、Esc が lazygit に届き、`q` で閉じるとオーバーレイも閉じる
- [ ] `ctrl-alt-shift-h/j/k/l` が効く (Windows では Ctrl+Alt が AltGr として扱われることがある)
- [ ] `¥` キーで `\` が入る (JIS 配列で herdr-app が `¥` をどう受け取るか未確認。不要なら `keys.json` から消す)
- [ ] 本体の clone のスペース (例: `~/ghq/github.com/Nepenthes-1123/gtodo-md`) から `LEADER n` で `<repo>/.wt/<ブランチ名>` に作れ、本体の `git status` に `.wt/` が出ない。worktree のスペースは本体の下にツリーで並び、`gtodo-md/<ブランチ名>` の名前が付く
- [ ] 本体の clone から `LEADER x` で一覧から選んで消せる。`b` でブランチも消せる。`feat/x` を消すと空になった `.wt/feat/` も消え、他の worktree が残る `feat/` は残る。`git wt feat/y` で作ったものを `LEADER x` で消しても `.wt/feat/` が残らない
- [ ] `LEADER n` で Tab が欄を移り (入力欄が Tab を取らない)、from では一覧が出て、打つと絞られ、↑↓ で選んだブランチが `from:` に出る。folder は空のとき作られるパスが薄く出て、↑↓ で `folders.json` の候補が入る
- [x] フォントの大きさ: WezTerm の 13 はポイント、herdr-app はピクセル。実機で見て 14 にした。太さは透過の背景で細く見えるので 500 (Medium)
- [x] 背景の透過。アプリの一番外側はテーマの `background` で塗られるため、レイアウトの `colors` で `background` と `canvas` を透明にしている。透け具合はペーンの `background` の不透明度で決める
- [x] ペーンの暗さ (`veil` 0.1)。macOS では重ねた半透明の不透明度が足し算されるため (herdr-app の PR #1008)、0.6 では非アクティブのペーンが透けなくなった
- [ ] タブバーを下に移したので、ウィンドウはタブバーをドラッグして動かす。mac では左上の信号ボタンがペーンに重なるかもしれない
