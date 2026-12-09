#!/bin/zsh
# .zsh.d ディレクトリ内の設定ファイルを読み込む
ZSH_CONFS_DIR="${HOME}/.zsh.d"
ZSH_PRIORITIES_CONF="${ZSH_CONFS_DIR}/priorities.conf"

## カラー設定
# completion.zsh の補完候補の色 (list-colors) が LS_COLORS を使うため、.zsh.d より先に設定する
# 端末の 16 色の番号で書き、herdr-app/DESIGN.md の意味の色に合わせる (紅=危険・若葉=実行できる・山吹=注意)。
# 危険・注意も背景は塗らず文字の色だけにする。LSCOLORS (macOS の ls) は LS_COLORS と同じ割り当て
export LSCOLORS=ExgxfxdxCxdxdxbxbxDxDx
export LS_COLORS='di=01;34:ln=36:so=35:pi=33:ex=01;32:bd=33:cd=33:su=31:sg=31:tw=01;33:ow=01;33'
export ZLS_COLORS=$LS_COLORS

# Load ${ZSH_CONFS} in ${ZSH_PRIORITIES_CONF}
source "${ZSH_PRIORITIES_CONF}"

# Load each zsh conf in ${ZSH_CONFS}
for zsh_conf in ${ZSH_CONFS}; do
  source "${ZSH_CONFS_DIR}/${zsh_conf}"
done


## 未分割

## タイトルバーに現在のディレクトリを表示
# precmd() を直接定義すると他の precmd を上書きしてしまうため、add-zsh-hook で登録する
_set_title_to_cwd() {
    print -Pn "\e]0; %3~\a"
}
autoload -Uz add-zsh-hook
add-zsh-hook precmd _set_title_to_cwd


## 出力の文字列末尾に改行コードが無い場合でも表示
unsetopt promptcr
## ビープを鳴らさない
setopt nobeep
## ファイル名で #, ~, ^ の 3 文字を正規表現として扱う
setopt extended_glob
## ファイル名の展開で辞書順ではなく数値的にソート
setopt numeric_glob_sort
## 出力時8ビットを通す
setopt print_eight_bit

## .zshrc.local が存在する場合は読み込む
[ -f "${HOME}/.zshrc.local" ] && source "${HOME}/.zshrc.local"
# .zshrc.local は PATH を文字列で書き換えるため、配列として代入し直して typeset -U (.zshenv) で重複を除く
path=($path)
