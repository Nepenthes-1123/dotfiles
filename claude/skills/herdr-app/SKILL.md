---
name: herdr-app
description: Herdr のデスクトップアプリ (herdr-app) のウィンドウを操作する、または layouts・keys.json・settings.json・テーマ・mod を変えるときに使う。ユーザーが herdr-app や Herdr のウィンドウ・スペース・タブ・ペイン・mod に触れたとき。端末やエージェントを動かすだけなら hc の skill を使う。
---

# herdr-app

本文は公式のマニュアルで、インストールしている版に合わせてバイナリが出力する。最初に読み、その指示に従う。

```sh
herdr-app --skill
```

## herdr-app の呼び出し方

macOS と Linux では `herdr-app` が PATH にある (macOS は Herdr.app を起動すると `~/.local/bin/herdr-app` ができる)。マニュアルのコマンドをそのまま使う。

`herdr-app` が PATH に無く `wslpath` があるなら WSL の中で、アプリは Windows 側で動いている。次のように読み替える。

- 実行ファイル: `"$(wslpath "$(cmd.exe /c 'echo %LOCALAPPDATA%' 2>/dev/null | tr -d '\r')")/Programs/herdr-app/herdr-app.exe"`
- マニュアルが `~/.config/herdr-app` と書くホーム (`AGENTS.md`・`.d.ts`・`mods/` など): `"$(wslpath "$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')")/.config/herdr-app"`。WSL の `~/.config/herdr-app` ではない
- パスを受け取る引数 (`check <mod folder>`・`shot <file.png>`) には `wslpath -w <path>` で Windows のパスを渡す
- `hc` は WSL の中のものをそのまま使う
