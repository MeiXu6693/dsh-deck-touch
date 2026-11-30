[English](README.en.md) | 简体中文

# dsh-deck-touch

DSH Deck WebShell 的触摸导航插件。原生只识别横向滑动，切 tab、返回还是开侧栏由它决定；
对外安装 `window.DeckShellNav`（契约 v1）。

## 行为

| 输入 | 动作 |
| --- | --- |
| 右滑 | 左边一个 tab → 页面返回 → 左侧栏 |
| 左滑 | 右边一个 tab → 右侧栏 |
| 返回键（设置页） | 关闭设置，不退出 App |
| 返回键（其它页） | 页面返回 → 关闭侧栏 |

设置页是隔离的：只切设置自己的 nav，滑到两端就停；不会打开侧栏，也不会动背后的页面。

## 契约

```js
window.DeckShellNav = { version: "1", ready: true, swipe(direction), back() }
```

`swipe()` 和 `back()` 只返回 `handled`、`none` 或 `error`。

## 开发

```sh
npm test
```

Apache-2.0
