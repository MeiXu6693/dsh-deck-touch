English | [简体中文](README.md)

# dsh-deck-touch

Page-aware swipe and Back handling for DSH. Works anywhere DSH runs: Deck, other Android shells, and DSH in a browser.

## What it does

- Swipe left or right to move between pages or settings sections; it stops at the ends and never opens a sidebar by accident.
- Back closes Settings first, then walks pages back instead of leaving the app.
- When the host has no gesture handling (for example a browser), the plugin takes over touch swipes itself.

It only decides what happens after a swipe or Back; it does not change DSH itself.

## Install

Deck and other DSH shells (npm):

    dsh plugin add dsh-deck-touch

DSH web in a browser (web profile):

    dsh plugin --profile web add dsh-deck-touch

Reload the page afterwards. Deck only needs the 0.2.0 upgrade; no host changes.

## Compatibility

| Environment | Swipe | Back |
|---|---|---|
| Deck | Native gestures call the plugin | Native Back calls the plugin |
| dsh-mobile-apk and similar shells | Left to their own drawer gestures | Wraps their page back contract |
| Browser (touch devices) | Plugin handles touch swipes | Off by default, opt-in |
| Other shells with their own gestures | Steps aside | Wraps a page back contract when present |

## Configuration

Set this before the page loads (host injection script or plugin init):

    window.__deckTouchConfig = {
      gestures: 'auto',   // 'auto' | true | false
      back: true,         // wrap the host __dshNavigationBack
      browserBack: 'off', // 'off' | 'trap'
      selectors: {        // override when upstream DOM changes
        tabs: '[role="tablist"]',
        settings: '[data-shortcut-modal="settings"]',
      },
    }

You can also disable self-managed gestures with data-deck-touch-gestures="off" on <html>.

## Known limits

- dsh-mobile-apk keeps its own drawer gestures; the plugin steps aside and only wraps Back. Drags inside its settings sheet are still handled by that shell.
- Trackpad two-finger swipes in desktop browsers are browser back/forward; not taken over by default. Set gestures: true to use mouse drags.
- Browser back interception (browserBack: 'trap') is off by default; when enabled it consumes one back and closes the current layer.
- Inside Android WebViews (UA containing `wv`) the plugin leaves gestures to the host shell and only exposes `DeckShellNav`/`__deckTouch`; use `tabs: false` or `gestures: true` to override.

## Release

    npm version patch   # or minor / major; bumps package.json and creates the tag
    git push origin main --follow-tags

Pushing the tag runs tests, checks that the tag matches package.json, publishes to npm with provenance, and creates a GitHub release.

With npm staged publishing enabled, the version waits in the stage queue for a 2FA approval:

    npm stage list
    npm stage approve <stage-id>

Turn staged publishing off for the package to publish directly; npm is removing 2FA-bypass tokens for direct publishing, so this repo uses a Trusted Publisher (OIDC) setup.

## Development
    npm test

Apache-2.0