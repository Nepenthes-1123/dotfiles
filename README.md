# dotfiles

macOS・Ubuntu・Windows (WSL2) で共通に使う設定ファイル一式。

- 設定ファイルは生のファイルのまま置き、各 OS の配置先にシンボリックリンクで配る
- CLI ツールは mise、GUI アプリ・フォントは OS のパッケージマネージャーで入れる
- セットアップ・更新・リンク管理の入口は `scripts/dot.sh` の 1 本だけ

## 構成

| ディレクトリ | 内容 | 詳細 |
| --- | --- | --- |
| `zsh/` | `.zshenv`・`.zprofile`・`.zshrc` と `.zsh.d/` (読み込み順は `.zsh.d/priorities.conf`) | [zsh/README.md](zsh/README.md) |
| `nvim/` | Neovim (v0.12, `vim.pack` + Mason) | [nvim/README.md](nvim/README.md) |
| `wezterm/` | WezTerm (Windows では WSL の zsh を開く) | [wezterm/README.md](wezterm/README.md) |
| `vscode/` | VSCode の settings / keybindings / snippets | |
| `git/` | `.gitconfig` (共通) と `.gitconfig.private` (個人用のユーザー設定) | |
| `starship/` | プロンプト | |
| `herdr/` | herdr (エージェントマルチプレクサ) | |
| `herdr-app/` | herdr-app (herdr-core の端末を表示する GUI)。WezTerm の操作感に合わせたキー・配色・レイアウトと mod | [herdr-app/README.md](herdr-app/README.md) |
| `lazygit/` | lazygit (配色は WezTerm・starship の Sakura に合わせる) | |
| `mise/` | mise で入れる CLI ツールの一覧 (`config.toml`) | |
| `gtodo-md/` | gtodo と gtodo-md.nvim が共有するデータディレクトリの場所 (`config.json`)。Neovim 版の既定の場所に揃えている | |
| `claude/` | Claude Code のグローバル設定 (`CLAUDE.md`・`settings.json`・ステータスラインのスクリプト・skill)。skill は herdr-app・hc・hunk・gtodo の公式マニュアル (`--skill`・`hunk skill show`) を読ませる入口だけを持つ。Claude Code が `settings.json` に書き込んだ内容も差分に出るので、commit 前に確認する | |
| `wsl/` | WSL2 の `.wslconfig` の雛形 (リンクせずコピーして使う) | [scripts/README.md](scripts/README.md#windows-wsl2-での使い方) |
| `scripts/` | セットアップ・更新・リンク管理 (`dot.sh`) | [scripts/README.md](scripts/README.md) |

## 役割分担

| 担当 | 管理するもの | 設定 |
| --- | --- | --- |
| OS のパッケージマネージャー (brew / winget / apt) | GUI アプリ (WezTerm / VSCode)・フォント・git・zsh・mise 本体・C コンパイラ (Ubuntu の build-essential) | `scripts/packages.conf` |
| mise | CLI ツール (neovim / node / ripgrep / gh / starship / fzf / herdr / lazygit / tree-sitter / Claude Code / hunk / ghq / git-wt / jq / gtodo)。バージョンは固定せず常に最新 | `mise/config.toml` |
| `scripts/dot.sh` | 上の 2 つの呼び出し・herdr-app (macOS 以外) と herdr-core の導入 (公式インストーラー)・シンボリックリンク・zsh プラグイン・git のユーザー設定 | `scripts/links.conf` / `scripts/zsh_plugins.conf` |
| Neovim | プラグイン (`vim.pack`)・LSP / フォーマッター (Mason) | `nvim/` |

Windows では GUI アプリだけを Windows 側に置き、シェルと CLI ツールは WSL2 の中 (Ubuntu) で使う。
WezTerm は nightly を使い、Windows では winget を使わずに GitHub のリリースから直接入れる ([wezterm/README.md](wezterm/README.md#nightly-を使う))。
`dot.sh` は実行した環境 (mac / ubuntu / Windows 側 / WSL の中) を判定し、その環境の担当分だけを処理する。

## セットアップ

新しい PC では bootstrap スクリプトを 1 行実行する。git の導入・clone・`scripts/dot.sh setup` までをまとめて行う。
既に clone してある場合は `scripts/dot.sh setup` を直接実行してもよい。bootstrap と違い、dotfiles の pull はしない。
Windows の Git Bash で実行すると Windows 側の setup だけを行い、開発者モード・`.wslconfig`・WSL の中の setup は行わない。

`setup` は次の順に進む。途中でパスワードや選択肢を対話で聞く。

1. OS のパッケージ (brew / winget / apt) → 2. 非公開素材 → 3. herdr-app → 4. シンボリックリンク →
5. mise の CLI ツール → 6. herdr-core → 7. zsh プラグイン → 8. git のユーザー設定 →
9. ログインシェルを zsh に切り替え (`chsh`) → 10. GitHub CLI のログイン状態の確認 → 11. リンクの状態の確認

### macOS / Ubuntu

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/Nepenthes-1123/dotfiles/main/bootstrap.sh)"
```

- macOS では Homebrew (Xcode Command Line Tools = git を含む) を先に入れる
- Ubuntu では apt で git を入れる
- setup が対話で入力を受け付けるため、`curl ... | bash` ではなく上の形で実行する
- Node を Volta で管理するマシン (会社の方針など) では、先頭に `MISE_DISABLE_TOOLS=node` を付けて実行すると、使わない node を mise が入れずに済む。
  Volta の PATH の設定は `~/.zprofile.local` に書く ([zsh/README.md](zsh/README.md#設定ファイルの使い分け))

### Windows

管理者の PowerShell で次を実行する。

```powershell
irm https://raw.githubusercontent.com/Nepenthes-1123/dotfiles/main/bootstrap.ps1 | iex
```

1. 1 回目は開発者モード・Git for Windows・WSL (Ubuntu) を入れて止まる
2. 再起動し、スタートメニューから Ubuntu を開いてユーザー名とパスワードを作成する
3. 同じコマンドをもう一度実行する。Windows 側の setup (WezTerm / VSCode / herdr-app / フォント / Neovim と、その設定のリンク) と、
   WSL の中の setup (zsh・mise・CLI ツールとその設定) を続けて行う
4. 管理者でない Git Bash で、開発者モードでシンボリックリンクを作れることを確認する
   (bootstrap から起動した Git Bash は管理者権限で動くため、開発者モードが無くてもリンクを作れてしまう)

   ```bash
   MSYS=winsymlinks:nativestrict ln -sf ~/dotfiles/README.md /tmp/devmode-check && ls -l /tmp/devmode-check && rm -f /tmp/devmode-check
   ```

   失敗する場合は、設定 → システム → 開発者向け で開発者モードが有効か確認し、再起動する

`%UserProfile%\.wslconfig` は雛形 (`wsl/.wslconfig.example`) からコピーされるので、PC に合わせてメモリの上限などを変える。
作業用のリポジトリは WSL の中 (`~/` 以下) に clone する (Windows 側のファイルを `/mnt/c/...` から扱うと遅い)。

### セットアップの後

1. 新しいシェルを開く (ログインシェルの切り替えと mise のツールは新しいシェルから反映される)
2. `nvim` を起動する。初回はプラグインのインストール確認が出て、その後 Mason が LSP を入れる
3. GitHub CLI を使う場合は `gh auth login` でログインする (setup では聞かない)。
   Windows では WSL の中で実行する (Windows 側でログインしても WSL の中の `gh` には反映されない)。
   認証方法は `Paste an authentication token` を選ぶのが確実 (WSL ではブラウザ経路が
   Linux 側のブラウザを起動しようとして待たされることがある)。
   ブラウザ経路を使う場合は、表示されたワンタイムコードを控えて URL を Windows 側のブラウザで開き、コードを入力する

### 環境変数

| 変数 | 対象 | 内容 |
| --- | --- | --- |
| `DOTFILES_BRANCH` | 両方 | clone するブランチ (既定: `main`)。PR のブランチを試すときに使う |
| `DOTFILES_DIR` | `bootstrap.sh` | clone 先 (既定: `~/dotfiles`)。Windows 側は `%UserProfile%\dotfiles` 固定 |
| `DOTFILES_WSL_DISTRO` | `bootstrap.ps1` | 使う WSL のディストリビューション (既定: `Ubuntu`) |

## 日常の操作

| やりたいこと | コマンド |
| --- | --- |
| すべて更新する (pull 後に増えたものも入れる) | `scripts/dot.sh update` |
| CLI ツールを追加する | `mise use -g <ツール名>` (`mise/config.toml` に追記されるのでコミットする) |
| 設定ファイルを新しくリンクする | `scripts/links.conf` に 1 行追加して `scripts/dot.sh link` (既存のファイルを取り込むなら `scripts/dot.sh adopt`) |
| リンクの状態を確認する | `scripts/dot.sh status` |
| 不要なリンクを消す | `scripts/dot.sh prune -n` で確認してから `scripts/dot.sh prune` |

コマンドの一覧と、リンク・パッケージの設定の書き方は [scripts/README.md](scripts/README.md) を参照。

## bare の worktree 構成からの移行

2026-12 に worktree の構成を変えた。旧: `gwt-init` で作る bare 構成 (`<project>/.git` が実体の bare で、worktree は `<project>/<ブランチ名>`)。新: ghq の普通の clone (`~/ghq/<host>/<owner>/<repo>`) と、git-wt と同じ `<repo>/.wt/<ブランチ名>`。bare 構成が残っている PC では、次の順に移す (Windows では WSL の中で行う)。すべての PC で移し終えたら、この節と gwt-worktree・gwt-spaces の bare 用の分岐を消す。

1. dotfiles を更新して ghq と git-wt を入れ、新しいシェルを開く。`ghq root` が `~/ghq` を指せばよい

   ```sh
   cd ~/dotfiles
   git pull
   mise install
   ```

   Windows では、herdr-app の mod が読む Windows 側のクローン (`%UserProfile%\dotfiles`) も pull する。

2. 移すリポジトリの bare ルート (`<project>`) に移り、失うものが無いか確かめる

   ```sh
   git fetch
   git log --branches --not --remotes --oneline
   git worktree list
   ```

   - `git log` に出るコミットは、どのリモートにも無い。残すものは push する (何も出なければ、ローカルにしか無いコミットは無い)
   - `git worktree list` の worktree ごとに `git -C <worktree> status -s` を見て、残す変更はコミットして push する
   - stash は worktree のどれか 1 つで `git -C <worktree> stash list` を見る (bare ルートでは `git stash` と `git status` が動かない)

3. 同じ場所で ghq で clone し直す

   ```sh
   ghq get "$(git remote get-url origin)"
   ```

   作業を続けるブランチは、新しい clone で `git wt <ブランチ名>` を実行すると `.wt` に worktree ができる (リモートにだけあるブランチも、追跡するブランチとして作られる)。

4. 古い構成を消す。herdr-app で古い場所を開いているスペースを閉じてから、`<project>` の 1 つ上で `rm -rf <project>` を実行する

## 注意

- `.gitignore` はホワイトリスト方式。新しく追加したファイルは `.gitignore` にも追記しないと追跡されない
- 改行コードは `.gitattributes` で LF に固定している
