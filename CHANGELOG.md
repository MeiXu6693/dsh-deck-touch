# Changelog

## 0.2.3

- 无功能变更：随 DSH Deck 组合包重新发布一次，保持三个插件版本同步。

## 0.2.2

- 无功能变更：改由 npm 11 + OIDC Trusted Publisher 自动发布，补齐 provenance 与 GitHub Release。

## 0.2.1

- Android WebView（UA 含 `; wv)`）里不再自持手势：宿主壳通常有自己的手势/返回实现，避免两边同时接一次滑动。
- 识别 dsh-mobile-apk 一类壳的旧返回契约（`window.__dshBack` / `__dshBackDepth`），见到就让路。
- 新增 `tabs` 配置（默认 true）：设 false 可关掉“滑动切 tab”，只保留页面返回/侧栏行为。
- 新增对应单测。

## 0.2.0

- 不再只等宿主调用：新增 hostBack / history / gestures 三个输入适配器，装到任意 DSH 网页壳都能生效。
- 自持手势只在确认没有其它手势系统时启用（Deck 原生壳、dsh-mobile-apk 页面控制器都会让它自动让路）。
- 新增 window.__deckTouch（含 config/dispose）与 DeckShellNav.capabilities，向后兼容 v1 契约。
- 可用 window.__deckTouchConfig 覆盖选择器、手势开关与浏览器返回拦截；html[data-deck-touch-gestures=off] 可关掉自持手势。
- 新增适配器单测与包清单测试，测试脚本同时跑 nav / package / adapters。
- README 补全三种安装方式、兼容性与配置说明。

## 0.1.2

- README rewritten in plain language (no implementation details).

## 0.1.1

- README simplified; Chinese is now the primary README.

## 0.1.0

- Initial release: tab switching, page back, sidebar routing for the Deck WebShell.
- Right swipe goes to the previous (left) tab; left swipe goes to the next (right) tab.
- Settings dialog is isolated: only its own nav switches, ends clamp, sidebars are untouched.
- System back closes the settings dialog (close button or Escape) instead of backgrounding the app.
