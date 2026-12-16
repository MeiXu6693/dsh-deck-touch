[English](README.en.md) | 简体中文

# dsh-deck-touch

让 DSH 里的左右滑动和系统返回键按页面层级工作。装在任何 DSH 上都能用：Deck、其它 Android 壳、浏览器里的 DSH。

## 它能做什么

- 导航始终只作用于当前最上层：弹窗、菜单、抽屉盖住主页面时，不会操作下层的主页面 tab、返回控件或左右侧栏；侧栏展开时，不会操作被侧栏盖住的主页面元素。
- 左右滑动：在页面之间切换、在设置分区之间切换；切到头后右滑打开左侧栏、左滑打开右侧面板；任一侧栏已打开时，滑动只收起当前侧栏。
- 系统返回：先关最上层弹窗/菜单/抽屉，再收右侧面板、左侧栏，最后才是主页面自己的返回控件；都没有时才离开。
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

Deck 与其它 DSH 壳（走 npm）：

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

- `browserBack: 'auto'`：检测到 `__dshNavigationBack` / `DeckShell` 等宿主返回契约时不接管；纯浏览器里接管。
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

    window.__deckTouch.version      // '0.2.6'
    window.__deckTouch.capabilities // layout / sidebarRight / toast / browserBack
    window.__deckTouch.errors       // 最近的错误（最多 10 条）

## 发版

    npm version patch   # 或 minor / major，改 package.json 并打 tag
    git push origin main --follow-tags

推 tag 后 GitHub Actions 会跑测试、校验 tag 与 package.json 一致、发布 npm（带 provenance），并创建 GitHub Release。

npm 账号开启 staged publishing 时，版本先进暂存队列，需要 2FA 批准：

    npm stage list
    npm stage approve <stage-id>

在 npm 包设置里关掉 staged publishing 后即可全自动上线；npm 正在移除用绕过 2FA 的令牌直接发布的做法，推荐用 Trusted Publisher（OIDC），本仓库的 workflow 已按该方式配置。
## 开发

    npm test

Apache-2.0
