# dsh-deck-touch

DSH Deck WebShell 的触摸导航插件：原生只识别「横向滑动」，切 tab、页面返回、
开侧栏都由这个插件决定。它由 DSH web profile 加载，安装 `window.DeckShellNav`
（契约 v1），原生 `EdgeGestureHost` 在每次确认的滑动和系统返回键上调用它。

## 行为

| 输入 | 优先级 1 | 优先级 2 | 优先级 3 |
| --- | --- | --- | --- |
| 右滑 | 左边一个可见 tab | 页面返回控件 | `DeckShell.openLeftSidebar()` |
| 左滑 | 右边一个可见 tab | `DeckShell.openRightSidebar()` | — |
| 返回键（设置页打开） | 设置子页返回 | 设置关闭按钮 / Escape | `handled`（不退回桌面） |
| 返回键（其它页面） | 页面返回控件 | `DeckShell.back()`（关侧栏） | `none` |

**设置页例外**：设置弹窗（`[data-shortcut-modal="settings"]`）打开时只切它自己的
nav，滑到两端就停；不会打开侧栏，也不会切后台页面的 tab。返回键优先关闭设置，
不会把 App 退到后台。

`swipe()` / `back()` 的返回值只有 `handled`、`none`、`error`。

## 环境要求

- 支持客户端插件（`dsh.client.platform = "web"`）的 DSH。
- Deck WebShell（Android），提供 `window.DeckShellNav` 契约 v1。
- 侧栏兜底需要 `deck-shell.js` 注入的 `window.DeckShell`；没有它时切 tab 和
  返回仍然可用，侧栏步骤返回 `none`。

## 安装

Deck APK 默认内置。已有 DSH web profile 可单独安装：

```sh
dsh plugin --profile web add dsh-deck-touch
```

或把包加进 profile，并加一行 loader：

```yaml
- id: dsh-deck-touch
  name: dsh-deck-touch
```

重启 DSH / 重新打开 WebShell 生效。

## 契约

```js
window.DeckShellNav = {
  version: "1",
  ready: true,
  swipe(direction), // "right" | "left"
  back()
}
```

原生只读 `version`、`ready`、`swipe`、`back`。模块加载后立即安装，满足原生的
早期探测。

## 开发

```sh
npm test
```

测试用 `node:vm` + 假 DOM 跑 21 条用例，覆盖 tab 顺序、返回优先级和设置页规则。

## 许可证

Apache-2.0
