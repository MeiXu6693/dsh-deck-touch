English | [简体中文](README.md)

# dsh-deck-touch

Swipe and system-back navigation for the DSH Deck WebShell. The Android host only
detects a horizontal gesture; this plugin decides whether it switches a tab, goes
back, or opens a sidebar, and exposes `window.DeckShellNav` (contract v1).

## Behavior

| Input | Action |
| --- | --- |
| Swipe right | Previous (left) tab → page back → left sidebar |
| Swipe left | Next (right) tab → right sidebar |
| Back, settings open | Close settings; never leaves the app |
| Back, elsewhere | Page back → close sidebar |

Settings is isolated: swipes only move through its nav and stop at either end;
they never open a sidebar or touch the page behind it.

## Contract

```js
window.DeckShellNav = { version: "1", ready: true, swipe(direction), back() }
```

`swipe()` and `back()` return `handled`, `none`, or `error`.

## Development

```sh
npm test
```

Apache-2.0
