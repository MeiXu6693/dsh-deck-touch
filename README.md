English | 简体中文

# dsh-deck-touch

让 DSH 里的左右滑动和系统返回键按页面层级工作。装在任何 DSH 上都能用：Deck、其它 Android 壳、浏览器里的 DSH。

## 它能做什么

- 左右滑动：在页面之间切换、在设置分区之间切换；滑到头就停，不会误开侧栏。
- 系统返回：先关设置、再退页面，不会直接退出应用。
- 没有宿主手势的环境（比如浏览器）：插件自己接管触摸滑动。

它只决定“滑一下、按返回”之后发生什么，不改变 DSH 本身的功能。

## 安装

Deck 与其它 DSH 壳（走 npm）：

    dsh plugin add dsh-deck-touch

浏览器里的 DSH web（装进 web profile）：

    dsh plugin --profile web add dsh-deck-touch

装完刷新页面。Deck 升级到 0.2.0 即可，不需要改动宿主代码。

## 兼容性

| 环境 | 滑动切 tab / 分区 | 系统返回 |
|---|---|---|
| Deck | 原生手势调用插件 | 原生返回调用插件 |
| dsh-mobile-apk / 类似壳 | 让给它自己的抽屉手势 | 接管它的页面返回契约 |
| 浏览器（触摸设备） | 插件自己接管 | 默认不接管，可配置开启 |
| 其它带宿主手势的壳 | 自动让路 | 有 page-back 契约时接管 |

## 配置

在页面加载前（宿主注入脚本或插件 init 里）设置：

    window.__deckTouchConfig = {
      gestures: 'auto',   // 'auto' | true | false
      back: true,         // 是否接管宿主的 __dshNavigationBack
      browserBack: 'off', // 'off' | 'trap'
      selectors: {        // 上游 DOM 变化时可覆盖
        tabs: '[role="tablist"]',
        settings: '[data-shortcut-modal="settings"]',
      },
    }

也可以在 <html> 上加 data-deck-touch-gestures="off" 关掉自持手势。

## 已知限制

- dsh-mobile-apk 自带抽屉手势，插件会让路，只接管返回键；设置弹窗内的拖动仍由它处理。
- 桌面浏览器的双指手势是浏览器前进/后退，默认不接管；需要时设 gestures: true 用鼠标拖动。
- 浏览器返回键拦截（browserBack: 'trap'）默认关闭，开启后会吞掉一次返回并关闭当前层。
- Android WebView 壳（UA 含 `wv`）里插件会把手势让给宿主，自己只提供 `DeckShellNav`/`__deckTouch` 接口；需要时可以设 `tabs: false` 或 `gestures: true`。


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