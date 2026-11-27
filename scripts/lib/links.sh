# shellcheck shell=bash
# シンボリックリンクの管理 (scripts/links.conf)
#   links_apply  : リンクを作成する。既存の実ファイルは .bak.<日時> に退避する
#   links_status : 各リンクの状態を表示する。すべて正常でなければ 1 を返す
#   links_prune  : dotfiles を指しているが links.conf に無いリンク・壊れたリンクを削除する (-n で削除せず一覧表示)
#   links_adopt  : 既存の設定ファイルを dotfiles に取り込み、リンクに置き換える

LINKS_CONF="${SCRIPTS_DIR}/links.conf"

# links.conf では管理しないが、setup が dotfiles へのリンクとして作るもの (prune の対象外)
#   ~/.gitconfig.local: gitconfig_local_setup で個人用を選ぶと git/.gitconfig.private へのリンクになる
#   HERDR_APP_ASSET: herdr_app_assets_link が非公開素材を取得できた環境でだけ張る
HERDR_APP_ASSET="${CONFIG_DIR}/herdr-app/assets/sd_animation.webp"
PRUNE_KEEP=("${HOME}/.gitconfig.local" "$HERDR_APP_ASSET")

# ${VAR} 形式の変数を PATH_VARS の値に置換する
expand_path_vars() {
  local s="$1" v pat out
  for v in "${PATH_VARS[@]}"; do
    # ${s//pat/値} は、bash 5.2 (patsub_replacement) では値の中の & が一致した文字列に置き換わり、
    # 値を引用して防ぐと bash 3.2 では引用符がそのまま残る。どちらでも同じに動くよう前後を切り出して繋ぐ
    pat="\${${v}}"
    out=""
    while [[ "$s" == *"$pat"* ]]; do
      out+="${s%%"$pat"*}${!v}"
      s="${s#*"$pat"}"
    done
    s="${out}${s}"
  done
  # shellcheck disable=SC2016 # ${ という文字列そのものを探している
  [[ "$s" != *'${'* ]] || die "links.conf に未定義の変数があります: $1"
  printf '%s' "$s"
}

# 絶対パスを ${VAR} 形式に戻す (adopt で links.conf に書き込むため)
collapse_path_vars() {
  local s="$1" v
  for v in "${PATH_VARS[@]}"; do
    if [[ "$s" == "${!v}/"* ]]; then
      # shellcheck disable=SC2016 # ${VAR} という文字列そのものを出力する
      printf '${%s}%s' "$v" "${s#"${!v}"}"
      return
    fi
  done
  printf '%s' "$s"
}

# links.conf を読み込み、この環境が担当する行 (want_gui / want_cli) だけを
# LINK_SRC (絶対パス) と LINK_DST (絶対パス) に格納する。
# ALL_LINK_DST には担当外の行も含めたすべての配置先を格納する (prune で走査するディレクトリを決めるため)
load_links() {
  LINK_SRC=()
  LINK_DST=()
  ALL_LINK_DST=()
  local line src rest dst scope expanded
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%%#*}"
    [[ -n "$(trim "$line")" ]] || continue
    [[ "$line" == *'|'* ]] || die "links.conf の形式が不正です (区切りは |): $line"
    src="$(trim "${line%%|*}")"
    rest="${line#*|}"
    dst="$(trim "${rest%%|*}")"
    scope=cli
    [[ "$rest" != *'|'* ]] || scope="$(trim "${rest#*|}")"
    # expand_path_vars の die はコマンド置換の中で動くため、それだけでは呼び出し元が止まらない。
    # また links_status || warn のように || の左側で呼ばれると set -e も効かないので、明示的に終了する
    expanded="$(expand_path_vars "$dst")" || exit 1
    ALL_LINK_DST+=("$expanded")
    case "$scope" in
    gui) want_gui || continue ;;
    cli) want_cli || continue ;;
    all) ;;
    *) die "links.conf の 3 列目は gui・cli・all のどれかです: $line" ;;
    esac
    LINK_SRC+=("${DOT_DIR}/${src}")
    LINK_DST+=("$expanded")
  done <"$LINKS_CONF"
}

is_linked() { [[ -L "$2" && "$2" -ef "$1" ]]; }

links_apply() {
  load_links
  local i src dst backup
  for i in "${!LINK_SRC[@]}"; do
    src="${LINK_SRC[$i]}"
    dst="${LINK_DST[$i]}"
    if [[ ! -e "$src" ]]; then
      warn "リンク元がありません: ${src}"
      continue
    fi
    if is_linked "$src" "$dst"; then
      info "ok       ${dst}"
      continue
    fi
    if [[ -L "$dst" ]]; then
      # 別の場所を指すリンクや壊れたリンクは退避せずに張り替える
      rm -f "$dst"
    elif [[ -e "$dst" ]]; then
      backup="${dst}.bak.$(date +%Y%m%d%H%M%S)"
      mv "$dst" "$backup"
      info "backup   ${dst} -> ${backup}"
    fi
    mkdir -p "$(dirname "$dst")"
    if ! ln -s "$src" "$dst"; then
      [[ "$OS" != windows ]] || warn "Windows では開発者モードを有効にしないとシンボリックリンクを作成できません"
      die "リンクを作成できませんでした: ${dst}"
    fi
    info "linked   ${dst}"
  done
}

links_status() {
  load_links
  local i src dst ng=0
  for i in "${!LINK_SRC[@]}"; do
    src="${LINK_SRC[$i]}"
    dst="${LINK_DST[$i]}"
    if [[ ! -e "$src" ]]; then
      info "NO-SRC   ${dst} (リンク元 ${src} がありません)"
      ng=1
    elif is_linked "$src" "$dst"; then
      info "ok       ${dst}"
    elif [[ -L "$dst" ]]; then
      info "WRONG    ${dst} -> $(readlink "$dst")"
      ng=1
    elif [[ -e "$dst" ]]; then
      info "NOT-LINK ${dst} (実ファイルがあります。アプリが上書きした可能性があります)"
      ng=1
    else
      info "MISSING  ${dst}"
      ng=1
    fi
  done
  return "$ng"
}

is_kept() {
  local k
  for k in "${PRUNE_KEEP[@]}"; do
    [[ "$k" != "$1" ]] || return 0
  done
  return 1
}

is_managed_dst() {
  local d
  for d in "${LINK_DST[@]}"; do
    [[ "$d" != "$1" ]] || return 0
  done
  return 1
}

links_prune() {
  local dry_run=0
  case "${1:-}" in
  "") ;;
  -n | --dry-run) dry_run=1 ;;
  *) die "使い方: dot.sh prune [-n|--dry-run]" ;;
  esac

  load_links
  # links.conf の配置先の親ディレクトリだけを走査する。担当外の行も含めるのは、
  # 以前その環境で作ったリンク (Windows 側の ~/.config/starship.toml など) も消すため
  local dirs=() d i found l target
  for i in "${!ALL_LINK_DST[@]}"; do
    d="$(dirname "${ALL_LINK_DST[$i]}")"
    found=0
    for l in ${dirs[@]+"${dirs[@]}"}; do
      [[ "$l" != "$d" ]] || found=1
    done
    [[ "$found" -eq 1 ]] || dirs+=("$d")
  done

  for d in "${dirs[@]}"; do
    [[ -d "$d" ]] || continue
    while IFS= read -r l; do
      target="$(readlink "$l")"
      [[ "$target" == "${DOT_DIR}/"* ]] || continue
      ! is_kept "$l" || continue
      if [[ ! -e "$l" ]] || ! is_managed_dst "$l"; then
        if [[ "$dry_run" -eq 1 ]]; then
          info "would remove ${l} -> ${target}"
        else
          rm -f "$l"
          info "removed  ${l} -> ${target}"
        fi
      fi
    done < <(find "$d" -mindepth 1 -maxdepth 1 -type l)
  done
  [[ "$dry_run" -eq 0 ]] || info "(dry-run のため削除していません)"
}

links_adopt() {
  [[ $# -eq 2 ]] || die "使い方: dot.sh adopt <取り込む設定ファイル> <dotfiles 内の保存先>"
  local dir dst src_rel src
  # cd の失敗を拾うため、ディレクトリの解決は単独の代入で行う
  # (basename と同じ式に入れると、式全体の結果が basename の成否になり、失敗すると /<ファイル名> になる)
  dir="$(cd "$(dirname "$1")" && pwd)" || die "取り込む設定ファイルのディレクトリがありません: $(dirname "$1")"
  dst="${dir}/$(basename "$1")"
  src_rel="${2#./}"
  src="${DOT_DIR}/${src_rel}"
  [[ -e "$dst" && ! -L "$dst" ]] || die "取り込めるのはリンクではない既存のファイル・ディレクトリだけです: ${dst}"
  [[ ! -e "$src" ]] || die "dotfiles 側に既に存在します: ${src}"

  mkdir -p "$(dirname "$src")"
  mv "$dst" "$src"
  ln -s "$src" "$dst"
  # Windows 側で取り込むのは GUI アプリの設定だけなので gui を付ける (省略時は cli)
  local scope=""
  [[ "$OS" != windows ]] || scope=" | gui"
  printf '%s | %s%s\n' "$src_rel" "$(collapse_path_vars "$dst")" "$scope" >>"$LINKS_CONF"
  info "adopted  ${dst} -> ${src}"
  warn ".gitignore はホワイトリスト方式のため、${src_rel} を追跡するには .gitignore に追記してください"
}
