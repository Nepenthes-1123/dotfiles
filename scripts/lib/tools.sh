# shellcheck shell=bash
# パッケージマネージャー以外で入れるもの: mise のツール・zsh プラグイン・Neovim プラグイン・
# 非公開素材・git のユーザー設定

# --- mise (mise/config.toml, ~/.config/mise にリンク済みであること) ---

mise_install() {
  if ! has mise; then
    warn "mise が見つかりません。新しいシェルを開いて 'mise install' を実行してください"
    return 0
  fi
  mise install || warn "mise でのインストールに一部失敗しました。'mise install' を再実行してください"
}

# mise で入れたツールを、このプロセス (setup の残りの手順) から使えるようにする
mise_activate_shims() {
  has mise || return 0
  eval "$(mise activate bash --shims)"
}

mise_upgrade() {
  has mise || return 0
  mise upgrade || warn "mise でのツール更新に一部失敗しました"
}

# --- zsh プラグイン (scripts/zsh_plugins.conf) ---

zsh_plugins_sync() {
  local line name url ref dir
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%%#*}"
    [[ -n "$(trim "$line")" ]] || continue
    IFS='|' read -r name url ref <<<"$line"
    name="$(trim "$name")"
    url="$(trim "$url")"
    ref="$(trim "$ref")"
    dir="${HOME}/.zsh/${name}"

    if [[ ! -d "${dir}/.git" ]]; then
      git clone --quiet "$url" "$dir" || {
        warn "${name} の clone に失敗しました"
        continue
      }
    fi
    # 指定のタグ・コミットが手元に無ければ取得する
    git -C "$dir" rev-parse -q --verify "${ref}^{commit}" >/dev/null ||
      git -C "$dir" fetch --quiet --tags origin ||
      warn "${name} の fetch に失敗しました"
    if git -C "$dir" -c advice.detachedHead=false checkout --quiet "$ref"; then
      info "${name} @ ${ref}"
    else
      warn "${name} を ${ref} に切り替えられませんでした"
    fi
  done <"${SCRIPTS_DIR}/zsh_plugins.conf"
}

# --- Neovim プラグイン (vim.pack) ---

nvim_plugins_update() {
  has nvim || return 0
  nvim --headless -S "${SCRIPTS_DIR}/lib/nvim_pack_update.lua" +qa ||
    warn "Neovim プラグインの更新に失敗しました"
}

# --- 非公開素材 (wezterm の背景アニメーション) ---

assets_fetch() {
  # 素材は配布元のガイドラインが再配布を想定していないため、公開リポジトリである
  # dotfiles 本体には含めず非公開リポジトリで管理している。
  # 取得できない環境では背景アニメーションが省略されるだけで、他の設定には影響しない。
  local dir="${DOT_DIR}/wezterm/.wezterm/assets"
  local url="git@github.com:Nepenthes-1123/dotfiles-assets.git"
  # 新しい PC では ~/.ssh/known_hosts が空で、ssh がホスト鍵の確認を求めて入力待ちになる。
  # その確認は下の 2>/dev/null で見えないため、画面に何も出ないまま止まってしまう。
  # 未知のホスト鍵は確認なしで登録し (accept-new)、鍵が無いなどで認証できなければ待たずに失敗させる (BatchMode)
  local ssh_cmd="ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10"
  if [[ -d "${dir}/.git" ]]; then
    GIT_SSH_COMMAND="$ssh_cmd" git -C "$dir" pull --quiet --ff-only || warn "素材の更新に失敗しました"
  elif ! GIT_SSH_COMMAND="$ssh_cmd" git clone --quiet "$url" "$dir" 2>/dev/null; then
    info "素材を取得できないため、背景アニメーションは省略されます"
  fi
}

# herdr-app の mod は image() でアプリのフォルダ (~/.config/herdr-app) の中しか読めない (外を指すリンクはたどる)。
# そのため素材へのリンクをそこに張る。素材が無い環境もあるので links.conf には書かない
# (links.conf はリンク元が無いと status が失敗する)
herdr_app_assets_link() {
  local src="${DOT_DIR}/wezterm/.wezterm/assets/sd_animation.webp"
  local dst="${HERDR_APP_ASSET}"
  [[ -e "$src" ]] || return 0
  if [[ -L "$dst" && "$dst" -ef "$src" ]]; then
    info "ok       ${dst}"
    return 0
  fi
  mkdir -p "${dst%/*}"
  if ln -sfn "$src" "$dst"; then
    info "linked   ${dst}"
  else
    warn "herdr-app の素材をリンクできませんでした: ${dst}"
  fi
}

# --- git のユーザー設定 (~/.gitconfig.local。git/.gitconfig から include される) ---

gitconfig_local_setup() {
  local dst="${HOME}/.gitconfig.local"
  if [[ -e "$dst" || -L "$dst" ]]; then
    info "exists   ${dst}"
    return 0
  fi
  local choice name email private="${DOT_DIR}/git/.gitconfig.private"
  echo "git のユーザー設定を選んでください"
  [[ ! -e "$private" ]] || echo "  1) 個人用 (git/.gitconfig.private をリンク)"
  echo "  2) 名前とメールアドレスを入力して作成"
  echo "  3) スキップ"
  # 標準入力が無い (非対話) 場合はスキップ扱いにする
  read -r -p "> " choice || choice=3
  [[ "$choice" != 1 || -e "$private" ]] || choice=3
  case "$choice" in
  1)
    ln -s "$private" "$dst"
    info "linked   ${dst}"
    ;;
  2)
    read -r -p "user.name: " name
    read -r -p "user.email: " email
    printf '[user]\n\tname = %s\n\temail = %s\n' "$name" "$email" >"$dst"
    info "created  ${dst}"
    ;;
  *) info "skip     ${dst}" ;;
  esac
}

# --- ログインシェル (zsh に切り替える) ---

login_shell_setup() {
  has zsh || return 0
  local user current zsh_path
  user="$(id -un)"
  if [[ "$OS" == mac ]]; then
    current="$(dscl . -read "/Users/${user}" UserShell 2>/dev/null | awk '{print $2}')"
  else
    current="$(getent passwd "$user" | cut -d: -f7)"
  fi
  if [[ "$(basename "${current:-}")" == zsh ]]; then
    info "ok       ログインシェルは zsh (${current})"
    return 0
  fi
  zsh_path="$(command -v zsh)"
  if ! grep -qx "$zsh_path" /etc/shells 2>/dev/null; then
    warn "${zsh_path} が /etc/shells に無いため切り替えられません"
    return 0
  fi
  info "ログインシェルを ${current:-不明} から ${zsh_path} に切り替えます (パスワードを聞かれます)"
  chsh -s "$zsh_path" || warn "切り替えに失敗しました。後で 'chsh -s ${zsh_path}' を実行してください"
}

# --- GitHub CLI のログイン状態 (octo.nvim で使う) ---

gh_auth_check() {
  has gh || return 0
  if gh auth status >/dev/null 2>&1; then
    info "ok       GitHub CLI にログイン済み"
    return 0
  fi
  # gh auth login はブラウザの起動やデバイス認可の完了を待つため、環境によっては
  # setup 全体が止まったままになる。setup の時点では gh は不要なので案内だけにする
  info "skip     GitHub CLI は未ログインです。使う前に 'gh auth login' を実行してください"
}

# --- Herdr (herdr-app と herdr-core) ---
# どちらも公式インストーラーで入れる。更新は herdr-app が自分とローカルの herdr-core を、
# WSL の中の herdr-core は `hc update` が行う (どちらも動いている端末は残る)。
# mise で入れないのは、Windows では herdr-core が mise 管理下だと気づかず herdr-app に上書きされ、
# macOS では herdr-core をアプリの形 (Herdr Core.app) で入れる必要があるため

herdr_releases="https://releases.herdr.dev"

# GUI 側: herdr-app。初回のインストールで、ローカルに herdr-core が無ければ一緒に入る。
# macOS は packages.conf の brew cask (herdr-app) で入れる
herdr_app_install() {
  case "$OS" in
  windows)
    if [[ -x "$(cygpath -u "$LOCALAPPDATA")/Programs/herdr-app/herdr-app.exe" ]]; then
      info "installed herdr-app"
      return 0
    fi
    MSYS2_ARG_CONV_EXCL='*' powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \
      "irm ${herdr_releases}/app/install.ps1 | iex" ||
      warn "herdr-app のインストールに失敗しました"
    ;;
  ubuntu)
    if has herdr-app || [[ -x "${HOME}/.local/bin/herdr-app" ]]; then
      info "installed herdr-app"
      return 0
    fi
    curl -fsSL "${herdr_releases}/app/install.sh" | sh || warn "herdr-app のインストールに失敗しました"
    ;;
  esac
}

# CLI 側: herdr-core (コマンドは hc)。~/.local/bin/herdr-core と hc に入る。
# Windows から WSL の hc に繋ぐときもこの場所を探すため、ここ以外に入れない
herdr_core_install() {
  if has herdr-core || [[ -x "${HOME}/.local/bin/herdr-core" ]]; then
    info "installed herdr-core"
    return 0
  fi
  curl -fsSL "${herdr_releases}/core/install.sh" | sh || warn "herdr-core のインストールに失敗しました"
}

herdr_core_update() {
  local hc="${HOME}/.local/bin/herdr-core"
  has herdr-core && hc="$(command -v herdr-core)"
  [[ -x "$hc" ]] || return 0
  "$hc" update >/dev/null || warn "herdr-core の更新に失敗しました。'hc update' を再実行してください"
}

# WSL の中: この WSL を、Windows 側の herdr-core に "wsl" という名前のマシンとして登録する。
# herdr-app (Windows) はこのマシンにスペースを作り、WSL の中の端末を扱う
herdr_wsl_machine() {
  [[ "$OS" == wsl ]] || return 0
  local win_hc local_appdata
  local_appdata="$(cd /mnt/c && cmd.exe /c 'echo %LOCALAPPDATA%' 2>/dev/null | tr -d '\r')"
  win_hc="$(wslpath -u "$local_appdata" 2>/dev/null)/Programs/herdr-core/herdr-core.exe"
  if [[ -z "$local_appdata" || ! -x "$win_hc" ]]; then
    warn "Windows 側に herdr-core がありません。Windows 側で 'scripts/dot.sh setup' を先に実行してください"
    return 0
  fi
  # Windows の実行ファイルは Linux のフォルダーから起動すると警告を出すため、C: で起動する
  if (cd /mnt/c && "$win_hc" machine ls --json) | grep -Eq '"name": ?"wsl"'; then
    info "ok       WSL は Windows 側の herdr-core に登録済み (wsl)"
    return 0
  fi
  # --via の値は 1 つの引数として渡す (WSL が Windows 向けに引用符を付ける)
  (cd /mnt/c && "$win_hc" machine add --via "wsl.exe -d ${WSL_DISTRO_NAME} -e sh -c" --name wsl) ||
    warn "WSL を herdr-core に登録できませんでした。Windows の pwsh で次を実行してください: hc machine add --via 'wsl.exe -d ${WSL_DISTRO_NAME} -e sh -c' --name wsl"
}
