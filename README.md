# dsh-deck-touch

DSH client plugin that gives the **Deck WebShell** its swipe and system-back
navigation routing.

The Android host only detects a horizontal gesture. This plugin decides what the
gesture means: switch a tab, go back, or open a sidebar. It is loaded by the DSH
web profile and installs `window.DeckShellNav` (contract v1), which the native
`EdgeGestureHost` calls on every accepted swipe and on the system back button.

## Behavior

| Input | Priority 1 | Priority 2 | Priority 3 |
| --- | --- | --- | --- |
| Swipe right | Previous visible tab (left) | Page back control | `DeckShell.openLeftSidebar()` |
| Swipe left | Next visible tab (right) | `DeckShell.openRightSidebar()` | — |
| Back, settings open | Settings sub-page back | Settings close button / Escape | `handled` (never backgrounds the app) |
| Back, elsewhere | Page back control | `DeckShell.back()` (close sidebar) | `none` |

**Settings exception.** While the settings dialog (`[data-shortcut-modal="settings"]`) is
open, only its `nav` is used. Swiping at either end is a no-op; the plugin never opens
a sidebar or switches the background page's tabs. Back closes the settings dialog
instead of leaving the app.

Returns from `swipe()` / `back()` are one of `handled`, `none`, or `error`.

## Requirements

- DSH with client plugin support (`dsh.client.platform = "web"`).
- Deck WebShell (Android) exposing the `window.DeckShellNav` contract v1.
- `window.DeckShell` from `deck-shell.js` for the sidebar fallback. Without it,
  tab switching and back still work; sidebar steps return `none`.

## Install

Bundled in the Deck APK by default. To add it to an existing DSH web profile:

```sh
dsh plugin --profile web add dsh-deck-touch
```

Or add the package to the profile and a loader row:

```yaml
- id: dsh-deck-touch
  name: dsh-deck-touch
```

Restart DSH / reopen the WebShell afterwards.

## Contract

```js
window.DeckShellNav = {
  version: "1",
  ready: true,
  swipe(direction), // "right" | "left"
  back()
}
```

The native host only reads `version`, `ready`, `swipe`, and `back`. The plugin is
installed as soon as the module loads so the native early probe can find it.

## Development

```sh
npm test
```

The test runs the plugin in a `node:vm` sandbox with a fake DOM (21 cases) and
covers tab order, back priority, and the settings-dialog rules.

## License

Apache-2.0
