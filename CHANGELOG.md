# Changelog

## 0.2.11

- 在搜索框、文本框和编辑区横向拖动时，可以移动光标或选择文字，侧栏保持原状。未聚焦的空白会话输入框仍可用来滑动导航。
- 浏览器只提供触点数时也能自动识别触屏。宿主已接管手势或已手动关闭时，插件不会重复处理。

## 0.2.11-dev.1

- 在搜索框、文本框和纯文本编辑区中横向拖动时保留光标和选区，避免误开或误关侧栏。空闲会话输入框仍可滑动导航。
- 在只报告触点数的浏览器中也能自动启用触摸手势，继续尊重宿主接管和手动关闭设置。

## 0.2.10

- 新会话可以从未编辑的空白输入框左半区右滑打开侧栏。编辑、选取文字或拖动附件时保留原手势。
- 在插件和自动化任务等侧栏面板顶层返回，会回到默认工作区的新会话。已有弹窗或详情页时先关闭当前层。

## 0.2.10-dev.2

- 新会话的空白输入框未聚焦时也能从左半区右滑展开侧栏。输入文字、选择内容和拖动附件时保留编辑手势。

## 0.2.10-dev.1

- 在插件、自动化任务或第三方侧栏面板顶层按返回键，会打开默认工作区的新会话。弹窗和详情页仍先返回一层。工作区读取期间切换到别处时，不再跳回。

## 0.2.9

- 打开左右侧栏按起手半区判断：左半区起手右滑打开左侧栏、右半区起手右滑不打开；右半区起手左滑打开右侧面板、左半区起手左滑不打开。以视口中线分半，右半区含中线；切 tab 与已展开侧栏的收起行为不变。
- 原生宿主调用 `DeckShellNav.swipe(direction)` 不带坐标时，用本次触摸 `pointerdown` 的起手横坐标判断半区；插件自持手势直接带上起手坐标。拿不到起手坐标时保留旧行为。

## 0.2.8

- 修复 DSH 0.4.0-alpha.1 手机上从「我的插件」打开详情后，系统返回键无法回到插件列表的问题。弹窗和侧栏仍优先处理返回。

## 0.2.7

- 遵循 WebView 导航归属：宿主或页面自身接管手势/返回时不重复触发 Deck 导航；离开页面时释放手势监听，销毁后不再响应滑动或返回。

## 0.2.6

- 导航始终只作用于当前最上层：弹窗、菜单、左侧栏抽屉打开时，滑动/返回不再操作被盖住的主页面 tab、返回控件或左右侧栏；只有顶层弹窗内部的 tab / 设置导航可切换。
- 左侧栏或右侧面板展开时，滑动与返回只收起当前侧栏，不再先切主页面 tab 或点主页面返回控件。
- 顶层模态关不掉时返回 `error` 并记录，不再继续穿透操作下层。
- 可见性判定支持固定定位与 portal 弹层（菜单、设置面板），并排除 `aria-hidden`、`inert` 与折叠右侧面板中的元素。

## 0.2.5

- 声明 `slots` 依赖（`inject = ['slots']`）：Deck 的运行时里未声明时插件上下文不暴露 `ctx.slots`，返回提示的 Toast 注册不到 `shell.overlay`，根页面「再次点击返回上一页」不显示；浏览器里运行时较新，之前没有暴露。

## 0.2.4

- 手势归属：pointerdown 时通过 DeckShellBridge.captureHorizontal 上报「这次横向拖动归页面」（从 App 的 deck-shell.js 迁入插件）。
- 移除宿主标记依赖：不再检查 window.__DECK_SHELL_PORT__ / window.DeckShell（Deck 已不再注入）。
- 清理 window.DeckDeckTouch 别名。
- 侧栏已打开时，横向滑动优先收起该侧栏；两侧都关着时右滑开左栏、左滑开右侧面板。
- 文档补充标签页约定：只切标准 ARIA 标签页，非标准写法不猜测、不做兜底。
- 浏览器/任意 DSH 壳改用 DSH 原生机制，删除 DOM 点击与文案猜测兜底：
  - 左栏：`ctx.layout.toggleSidebar()`，状态读 AppFrame 发布的 `data-sidebar-collapsed`。
  - 右侧面板：`ctx.sidebarRight.toggleExpanded()` / `isExpanded()`。
  - 设置、确认框、抽屉、菜单：primitives `closeTopModal()`（`useModalLayer` 的模态层栈）。
  - 返回提示：primitives `<Toast>`，注册在 `shell.overlay` 插槽；根页面第一次返回提示「再次点击返回上一页」。
  - 浏览器返回默认接管（`browserBack: 'auto'`）：有宿主返回契约/DeckShell 时不接管。
  - 原生服务或依赖不可用：`console.error` + `window.__deckTouch.errors`，不再静默换实现。
- `dsh.client.inject` 增加 UI primitives 与 renderer 依赖。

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
