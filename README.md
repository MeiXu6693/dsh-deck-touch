[English](README.en.md) | 简体中文

# dsh-deck-touch

让 DSH 里的左右滑动和系统返回键按页面层级工作。装在任何 DSH 上都能用：Deck、其它 Android 壳、浏览器里的 DSH。

## 它能做什么

- 导航始终只作用于当前最上层：弹窗、菜单、抽屉盖住主页面时，不会操作下层的主页面 tab、返回控件或左右侧栏；侧栏展开时，不会操作被侧栏盖住的主页面元素。
- 左右滑动：在页面之间切换、在设置分区之间切换；切到头后只在对应半区起手才打开侧栏：左半区右滑打开左侧栏、右半区右滑不打开；右半区左滑打开右侧面板、左半区左滑不打开。任一侧栏已打开时，滑动只收起当前侧栏。
- 在搜索框、文本框和编辑区横向拖动时，可以移动光标或选择文字。未聚焦的空白会话输入框仍可用来滑动导航。
- 系统返回优先关闭弹窗、菜单、抽屉和侧栏，其次返回上一级。插件、自动化任务和第三方侧栏面板的顶层会回到默认工作区的新会话。默认工作区已删除时，沿用 DSH 的新会话选择。普通对话页保留原有退出行为。
- 浏览器里没有可关的层时，第一次返回弹「再次点击返回上一页」，第二次才走浏览器原生返回。
- 没有宿主手势的环境（比如浏览器）：插件自己接管触摸滑动。

它只决定“滑一下、按返回”之后发生什么，不改变 DSH 本身的功能。

## 用的都是 DSH 原生机制

| 动作 | 机制 |
|---|---|
| 左侧栏开/关 | `ctx.layout.toggleSidebar()`（状态读 AppFrame 的 `data-sidebar-collapsed`） |
| 右侧面板开/关 | `ctx.sidebarRight.toggleExpanded()` / `isExpanded()` |
| 设置、确认框、抽屉、菜单 | primitives `closeTopModal()`（`useModalLayer` 的模态层栈） |
| 返回提示 | primitives `<Toast>`，注册在 `shell.overlay` 插槽 |
| 浏览器返回 | History API 哨兵 + `popstate` |

任何原生服务/依赖不可用时，插件会 `console.error` 并记录到 `window.__deckTouch.errors`（最多 10 条），不会悄悄改用其它实现。

顶层按 DSH 自己的模态层（`primitives.modalSelector` / `closeTopModal`）、右侧面板状态和 AppFrame 的左侧栏状态判断；被 `aria-hidden`、`inert` 或折叠侧栏隐藏的元素不参与目标探测。

## 安装

Deck 已通过 Android Use 组合包提供 Touch，在插件页启用即可。其他独立 DSH 宿主可单独安装。

    dsh plugin add dsh-deck-touch

浏览器里的 DSH web（装进 web profile）：

    dsh plugin --profile web add dsh-deck-touch

装完重启 DSH（更新已装插件需要重启），然后刷新页面。

## 兼容性

| 环境 | 滑动切 tab / 分区 | 系统返回 |
|---|---|---|
| Deck | 原生手势调用插件 | 原生返回调用插件 |
| dsh-mobile-apk / 类似壳 | 让给它自己的抽屉手势 | 接管它的页面返回契约 |
| 浏览器（触摸设备） | 插件自己接管 | 默认接管（History 哨兵 + Toast 确认） |
| 其它带宿主手势的壳 | 自动让路 | 有 page-back 契约时接管 |

## 配置

在页面加载前（宿主注入脚本或插件 init 里）设置：

    window.__deckTouchConfig = {
      gestures: 'auto',    // 'auto' | true | false
      back: true,          // 是否接管宿主的 __dshNavigationBack
      browserBack: 'auto', // 'auto' | 'off' | 'trap'
      backToast: '',       // 覆盖“再次点击返回上一页”的文案
      selectors: {         // 上游 DOM 变化时可覆盖
        tabs: '[role="tablist"]',
        settings: '[data-shortcut-modal="settings"]',
      },
    }

- `browserBack: 'auto'`：检测到 `__dshNavigationBack` / `DeckShellBridge.captureHorizontal` / Android WebView 等宿主返回契约时不接管；纯浏览器里接管。
- `browserBack: 'off'`：完全不接管浏览器返回。
- `browserBack: 'trap'`：强制接管（即使有宿主契约）。
- 也可以在 `<html>` 上加 `data-deck-touch-gestures="off"` 关掉自持手势。

## 标签页约定

插件只切换标准 ARIA 标签页：容器 `role="tablist"`，子项 `role="tab"` + `aria-selected`（设置页的 `nav` 按钮是唯一例外）。
不符合这个写法的自定义标签条（例如 `nav` 里放普通按钮、只标 `aria-pressed`）不做猜测、也不做兜底：在那种页面上滑动会按侧栏规则处理。需要支持时，请让该页面补上 ARIA tab 语义。

## 已知限制

- 浏览器返回接管会补一条历史条目；根页面第一次返回只弹提示，第二次才离开。
- 桌面浏览器的双指手势是浏览器前进/后退，默认不接管；需要时设 `gestures: true` 用鼠标拖动。
- Android WebView 壳（UA 含 `wv`）里插件会把手势让给宿主，自己只提供 `DeckShellNav`/`__deckTouch` 接口；需要时可以设 `tabs: false` 或 `gestures: true`。
- 页面级返回（插件详情、设置子页）用的是页面自己渲染的返回控件；DSH 没有页面返回服务。

## 调试

控制台里：

    window.__deckTouch.contract     // DeckShellNav 接口版本
    window.__deckTouch.capabilities // layout / sidebarRight / toast / browserBack
    window.__deckTouch.errors       // 最近的错误（最多 10 条）

## 开发

使用 Node.js 和 npm 执行 `npm test`，覆盖浏览器与宿主返回、手势取消、卸载清理及打包内容。包版本见 [package.json](package.json)，检查和发布过程见 [.github/workflows](.github/workflows)。

Apache-2.0
