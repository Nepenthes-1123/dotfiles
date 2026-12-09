### zsh-plugins
# fzf-tab は compinit の後 (completion.zsh より後)、ウィジェットを包むプラグインより前に読み込む
# プラグインは dot.sh setup / update で ~/.zsh に入る。入れる前のシェルでもエラーを出さないよう、有るものだけ読む
[[ -r $HOME/.zsh/fzf-tab/fzf-tab.plugin.zsh ]] && source $HOME/.zsh/fzf-tab/fzf-tab.plugin.zsh
[[ -r $HOME/.zsh/zsh-autosuggestions/zsh-autosuggestions.zsh ]] && source $HOME/.zsh/zsh-autosuggestions/zsh-autosuggestions.zsh

### other-plugins
# 配色は herdr-app/DESIGN.md に合わせる。選んだ行は selected (#f0b0c830) を端末の背景に重ねた色、印は花 (U+F1885)
export FZF_DEFAULT_OPTS="--color=bg+:#45353c,fg+:#fdfaf8,hl:#f0b0c8,hl+:#f0b0c8,info:#bdb2ad,prompt:#f0b0c8,pointer:#f0b0c8,marker:#a9cf8f,spinner:#f0b0c8,header:#bdb2ad,border:#604c54,label:#bdb2ad,query:#fdfaf8,gutter:-1 --pointer="$'\U000f1885'
# fzf-tab は既定では FZF_DEFAULT_OPTS を読まない
zstyle ':fzf-tab:*' use-fzf-default-opts yes
if command -v fzf >/dev/null 2>&1; then
  source <(fzf --zsh)
fi

# zsh-syntax-highlighting は他のウィジェットをすべて定義した後、最後に読み込む
[[ -r $HOME/.zsh/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh ]] && source $HOME/.zsh/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh
