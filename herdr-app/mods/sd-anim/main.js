// WezTerm の背景で左下に流していた透過アニメーション (background.lua の 3 層目)。
// wez-status が枠なしのウィンドウとして開き、props で画像のパスと大きさを渡す。
// 素材は非公開の dotfiles-assets にあり、GPUI は APNG を動かさないためアニメーション WebP を使う。
// 押してもクリックを止めないので、ドラッグで好きな位置に動かせる (位置は herdr-app が覚える)。

import { View } from "gpui-kit";
import { image } from "gpui-kit";
import { props } from "herdr";

export default class SdAnim extends View {
  render() {
    const p = props() ?? {};
    return image(p.path).w(p.width).h(p.height).opacity(p.opacity ?? 0.4);
  }
}
