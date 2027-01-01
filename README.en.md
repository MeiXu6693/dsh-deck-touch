[简体中文](README.md) | English

# dsh-deck-touch

Makes left/right swipes and the system back button follow the page hierarchy in DSH. Works on any DSH: Deck, other Android shells, and DSH in a browser.

## What it does

- Navigation always acts on the topmost layer only: when a dialog, menu or drawer covers the page, it never operates the page tabs, back controls or sidebars underneath; when a sidebar is open, it never operates the page content covered by that sidebar.
- Swipe: switch pages, switch settings sections; at the end of a tab strip, sidebars open only when the swipe starts in the matching half: a right swipe from the left half opens the left sidebar (from the right half it does not), and a left swipe from the right half opens the right panel (from the left half it does not). When either sidebar is already open, a swipe only closes that sidebar.
- Drag horizontally in a search field, text box or editor to move the cursor or select text. You can still swipe to navigate from an empty, unfocused message composer.
- Back closes overlays and sidebars first, then follows the page’s own back action. At the root of a sidebar panel it starts a session in the default workspace. If that workspace was removed, DSH chooses the project. Back from a conversation keeps the usual exit behavior.
- In a browser with nothing left to close, the first back shows “Press back again to leave”; a second back uses the browser's native back.
- Where the host has no gestures (a browser), the plugin handles touch swipes itself.

It only decides what a swipe or a back press does; it does not change DSH itself.

## Built on DSH native mechanisms

| Action | Mechanism |
|---|---|
| Left sidebar | `ctx.layout.toggleSidebar()` (state from AppFrame's `data-sidebar-collapsed`) |
| Right panel | `ctx.sidebarRight.toggleExpanded()` / `isExpanded()` |
| Settings, dialogs, drawer, menus | primitives `closeTopModal()` (the `useModalLayer` stack) |
| Back hint | primitives `<Toast>` registered into the `shell.overlay` slot |
| Browser back | History API sentinel + `popstate` |

When a native service or dependency is unavailable the plugin calls `console.error` and records the failure in `window.__deckTouch.errors` (last 10); it never silently switches to another mechanism.

The top layer is resolved from DSH's own modal layer (`primitives.modalSelector` / `closeTopModal`), the right panel state and the AppFrame left sidebar state; elements hidden by `aria-hidden`, `inert` or a collapsed sidebar are excluded from target detection.

## Install

Deck ships Touch in the Android Use bundle. Enable it there. For a standalone DSH shell, run

    dsh plugin add dsh-deck-touch

DSH web in a browser (web profile):

    dsh plugin --profile web add dsh-deck-touch

Restart DSH after installing (updating an installed plugin needs a restart), then reload the page.

## Compatibility

| Environment | Swipe tabs / sections | System back |
|---|---|---|
| Deck | native gesture calls the plugin | native back calls the plugin |
| dsh-mobile-apk / similar shells | yields to their drawer gesture | takes over their page-back contract |
| Browser (touch) | plugin handles swipes itself | taken over by default (history sentinel + toast) |
| Other shells with gestures | yields automatically | takes over when a page-back contract exists |

## Configuration

Set before the page loads (host-injected script or plugin init):

    window.__deckTouchConfig = {
      gestures: 'auto',    // 'auto' | true | false
      back: true,          // wrap the host's __dshNavigationBack
      browserBack: 'auto', // 'auto' | 'off' | 'trap'
      backToast: '',       // override the “press back again” text
      selectors: {
        tabs: '[role="tablist"]',
        settings: '[data-shortcut-modal="settings"]',
      },
    }

- `browserBack: 'auto'`: does not take over when `__dshNavigationBack` / `DeckShellBridge.captureHorizontal` / Android WebView is present; takes over in a plain browser.
- `browserBack: 'off'`: never take over browser back.
- `browserBack: 'trap'`: always take over.
- `<html data-deck-touch-gestures="off">` turns the plugin's own gestures off.

## Tab convention

The plugin switches standard ARIA tabs only: a `role="tablist"` container with `role="tab"` children carrying `aria-selected` (the settings `nav` buttons are the one exception).
Custom tab strips without that semantic (for example a `nav` of plain buttons with only `aria-pressed`) are neither guessed at nor backed up: a swipe there falls through to the sidebar rules. To get swiping, give the page ARIA tab semantics.

## Known limitations

- Taking over browser back adds one history entry; at the root page the first back only shows the toast.
- Desktop trackpad two-finger swipes are the browser's back/forward; not taken over by default. Set `gestures: true` for mouse drags.
- In an Android WebView shell (UA contains `wv`) the plugin yields gestures to the host and only exposes `DeckShellNav`/`__deckTouch`; set `tabs: false` or `gestures: true` when needed.
- Page-level back (plugin detail, settings sub-pages) uses the page's own back control; DSH has no page-back service.

## Debugging

    window.__deckTouch.contract     // DeckShellNav API version
    window.__deckTouch.capabilities // layout / sidebarRight / toast / browserBack
    window.__deckTouch.errors       // recent errors (max 10)

## Development

Run `npm test` with Node.js and npm. The tests exercise navigation in the browser and in a host, gesture cancellation, disposal and the contents of the npm package. The release version lives in [package.json](package.json). Workflows in [.github/workflows](.github/workflows) define validation and publication.

Apache-2.0
