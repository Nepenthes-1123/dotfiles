# safty
alias cp='cp -i'
alias mv='mv -i'
alias rm='rm -i'

# ls 系
alias ls='ls --color=auto'
alias ll='ls -alF'
alias la='ls -A'

# cd 系
alias c~='cd ~'
alias ..2='cd ../..'
alias ..3='cd ../../..'
alias ..4='cd ../../../..'

# git 系
alias g='git'
alias ga='git add'
alias gd='git diff'
alias gs='git status'
alias gph='git push'
alias gpl='git pull'
alias gco='git checkout'
alias gf='git fetch'
alias gl='git log'
alias gc='git commit'
alias gwt='git worktree'

# git wt <branch> で worktree に移る (無ければ <repo>/.wt/<branch> に作る)。git() 関数で git wt だけを横取りして cd する。
# compdef を使うので completion.zsh の compinit より後に読む
if command -v git-wt >/dev/null 2>&1; then
  eval "$(git-wt --init zsh)"
fi

