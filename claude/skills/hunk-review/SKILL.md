---
name: hunk-review
description: hunk (ターミナルの差分ビューア) で開いている差分を、hunk session コマンドで読む・移動する・コメントを読む・返信する・ハイライトするときに使う。ユーザーが hunk で差分を見ている、hunk にコメントを付けた、hunk でレビューしたいと言ったとき。
---

# hunk-review

本文は hunk に同梱の公式 skill で、インストールしている版に合わせてバイナリが出力する。最初に読み、その指示に従う。

```sh
hunk skill show hunk-review
```

セッションが無いときは、herdr の `prefix+ctrl+h` か herdr-app の `LEADER ctrl-h` で `hunk diff --watch` を開くようユーザーに頼む。
