# Changelog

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
