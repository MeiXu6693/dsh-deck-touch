# 在 HyperOS 上安装第三方 APK（adb 失败时的可行路径）

记录环境：小米平板 24122RKC7C（miro，HyperOS 3 / Android 16），adb 无线连接。
2026-12-02 实测安装 `dsh-mobile-apk`（包名 `com.dsharnessmobile.shell`，DeepCode 0.15.0-preview）。

## 为什么不能直接 adb install

```
$ adb install -r -t dsh-mobile-apk-arm64.apk
Performing Streamed Install
adb: failed to install dsh-mobile-apk-arm64.apk: Failure [INSTALL_FAILED_USER_RESTRICTED: Invalid apk]
```

HyperOS 的“USB 安装/应用风险管控”会直接拒绝，换 `pm install`、`-i com.android.vending`、`--dont-kill`、`--user 0` 都一样。
不要在这上面耗时间，走系统安装器 UI。

## 可行步骤

1. 下载并校验 APK（以 GitHub Release 的 MANIFEST.txt 为准）：

```sh
curl -sSL -o dsh-mobile-apk-arm64.apk \
  https://github.com/kelai141/dsh-mobile-apk/releases/download/v0.15.0-preview/dsh-mobile-apk-v0.15.0-preview-arm64.apk
sha256sum dsh-mobile-apk-arm64.apk   # 3fd0547c2b2cf6f59419c121a8e0a327cb54b3c22a761f1c3fe9ac8b49dcd3e2
```

2. 推到设备并放到下载目录：

```sh
adb push dsh-mobile-apk-arm64.apk /data/local/tmp/dsh-mobile.apk
adb shell cp /data/local/tmp/dsh-mobile.apk /sdcard/Download/dsh-mobile.apk
```

3. 用 file:// 的 VIEW intent 拉起系统安装器（content:// 在这台机器上弹不出来）：

```sh
adb shell am start -a android.intent.action.VIEW \
  -t application/vnd.android.package-archive \
  -d "file:///sdcard/Download/dsh-mobile.apk"
```

4. 依次点掉三道拦截（用 uiautomator dump 找 bounds 再 input tap）：

```sh
adb shell uiautomator dump /sdcard/u.xml && adb shell cat /sdcard/u.xml
```

| 界面 | 按钮文案 | 说明 |
|---|---|---|
| 备案提示 | 继续安装 | “未查询到此应用的 ICP 备案信息” |
| 安全提醒 | 继续安装 | “该应用未经小米安全审核 / 开发者未验证” |
| 未验证应用 | 仍然安装 | “发布者未完成实名认证 / 签名来源不明” |

三个按钮都在屏幕底部同一位置，实测 bounds `[99,2107][523,2245]`，中点 `(311, 2176)`：

```sh
adb shell input tap 311 2176   # 每次出现拦截都点一次
```

5. 验证：

```sh
adb shell pm list packages | grep dsharness        # package:com.dsharnessmobile.shell
adb shell dumpsys package com.dsharnessmobile.shell | grep -E "versionName|versionCode"
# versionName=0.15.0-preview  versionCode=85  minSdk=26  targetSdk=34
```

## 注意

- 安装完成后 HyperOS 还会弹“已拒绝此应用获取敏感权限”，需要时点“去允许应用获取权限”逐个放开，否则部分功能（外部工作区等）不可用。
- 同一路径也适用于 `dsh-go` 等其它侧载 APK：下载 → push → `/sdcard/Download` → VIEW intent → 三道拦截。
- adb 无线端口会变（本次 33179），连不上先 `adb devices -l` 看当前串口，不要写死老端口。
- 装好后可用 `adb shell monkey -p com.dsharnessmobile.shell 1` 或 launcher 直接启动。