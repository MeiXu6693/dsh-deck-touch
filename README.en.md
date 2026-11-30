English | [简体中文](README.md)

# dsh-deck-touch

Makes swiping and the system Back button feel right in DSH Deck.

## What it does

- Swipe left or right in DSH to move between pages or open the sidebars.
- In Settings, swipes only move between settings sections and stop at the ends;
  they never open a sidebar by accident.
- Back in Settings closes Settings and returns to the conversation instead of
  leaving the app.
- Back anywhere else goes to the previous page, then closes a sidebar.

It only decides what happens after a swipe or Back; it does not change DSH itself.

## Install

Included in Deck; no separate install needed. Other DSH setups can use it as a
web client plugin.

## Development

```sh
npm test
```

Apache-2.0
