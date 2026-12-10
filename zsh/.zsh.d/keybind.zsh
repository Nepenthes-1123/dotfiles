# キー割り当て
# 指定しないと zsh は EDITOR / VISUAL に vi が含まれるとき vi 風にするため、EDITOR=nvim でも emacs 風に固定する。
# main を切り替える前の bindkey は切り替え前の側に入るため、ほかの bindkey より先に読む (priorities.conf)
bindkey -e

# Ctrl+← / Ctrl+→ (xterm 形式)。zsh は標準では割り当てていない
bindkey '^[[1;5D' backward-word
bindkey '^[[1;5C' forward-word

# Ctrl+]: ghq で clone したリポジトリと dotfiles を fzf で選んで移る
# cd をウィジェットの中で済ませず行として実行させ、chpwd・precmd のフック (mise・プロンプト) を通常どおり走らせる
# dotfiles は ghq の外にあり、場所も bootstrap.sh の DOTFILES_DIR で変わるため、~/dotfiles と決め打ちせず ~/.zsh.d のリンク先からたどる
_ghq_cd() {
  local dot=${${:-$HOME/.zsh.d}:A:h:h} root=$(ghq root) p repo
  repo=$({
    print -r -- "${(D)dot}"$'\t'"$dot"
    ghq list --full-path | while IFS= read -r p; do print -r -- "${p#$root/}"$'\t'"$p"; done
  } | fzf --scheme=path --prompt='repo> ' --delimiter='\t' --with-nth=1 --accept-nth=2) || { zle reset-prompt; return; }
  BUFFER="cd -- ${(q)repo}"
  zle accept-line
}
zle -N _ghq_cd
bindkey '^]' _ghq_cd
