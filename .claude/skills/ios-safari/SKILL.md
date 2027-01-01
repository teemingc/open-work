---
name: ios-safari
description: What this project has learned about iOS Safari and the installed Home Screen web app, mostly on an iPhone Duo - safe-area insets and the clock column, the on-screen keyboard, bottom drawers and dialogs, tap areas that make things scroll, and how to imitate the device in the container. Use it before changing or debugging anything that behaves differently on an iPhone or iPad than on a desktop - a screenshot from a phone, "on my iPhone", "installed", "standalone", "keyboard covers", "drawer jumps", "cut off by the clock", "scrolls a few pixels", viewport meta, `env(safe-area-inset-*)`, `visualViewport`, `vaul` drawers, `pointer-coarse:` - even when the user does not say iOS.
---

# iOS Safari in Open Work

Nothing here can be reproduced in the container: Playwright has Chromium only, and no browser there
emulates safe-area insets or the on-screen keyboard. So every fix so far came from the user's device
screenshots. Work the same way:

1. Read the section below that matches the symptom before forming a theory. Most of these were
   tried the obvious way first and failed.
2. Imitate the layout with `scripts/duo.mjs` (below) to check geometry.
3. For anything the keyboard or Safari itself does, ask the user for a screenshot rather than
   guessing, and say plainly that a change was only simulated until they confirm it on the device.

Safari changes with each release. Before relying on a feature or on a limit recorded here, read the
current WebKit post (https://webkit.org/blog/) for it; the two this was written from are linked
below.

## The iPhone Duo's screen

In Safari (27.1), from https://webkit.org/blog/18486/webkit-features-for-safari-27-1/:

| Posture                 | Width | Small height | Large height |
| ----------------------- | ----- | ------------ | ------------ |
| Closed, upright         | 382   | 580          | 618          |
| Closed, sideways        | 594   | 368          | 406          |
| Open, upright           | 669   | 867          | 902          |
| Open, sideways          | 951   | 585          | 620          |
| Open, two windows, each | 385   | 571          | 609          |

In Safari the page cannot reach behind the system controls at the side: "web content does not
currently extend to fill the space behind these controls". Safari fills that space with the page's
background colour.

Installed as a web app with `viewport-fit=cover`, upright and closed, the page gets the whole
screen: about 458 × 667, measured from the user's screenshots. The clock and Wi-Fi column is
reported as `env(safe-area-inset-right)`, about 83px, with no inset at the left. The inset covers
the full height, but the clock only fills about the top 150px of it, and CSS has no value for the
clock's height. The bottom inset appears to be about 34px (inferred from one screenshot).

## Insets: the three variables

All in `src/routes/layout.css` under `:root`:

- `--page-inset-right`: what `body` pads at the right.
- `--bar-inset-right`: what the header, the Work row and other rows that rest beside the clock keep
  clear. Use it (`pr-(--bar-inset-right)`, `mr-(--bar-inset-right)`) for anything that stays in the
  top 150px at the right edge.
- `--clock-clearance`: 10rem where there is such an inset, else 0. Dialogs are centred below it and
  `scroll-padding-top` uses it.

All three are 0 or the plain inset everywhere but the installed Duo, so they are safe to use
without a media query.

Why they are written the way they are:

- The clock column is recognised by an inset at the right with none at the left. A notched phone on
  its side has insets at both sides and keeps the ordinary padding.
- Do not use `(orientation: portrait)` to mean "held upright". The page above an open keyboard is
  wider than it is tall, so it counts as landscape, and focusing a field narrowed every section by
  83px.
- A media query cannot test an `env()` value. `min()`/`max()` with a large multiplier makes an
  on/off switch instead: `max(0px, env(safe-area-inset-right) - env(safe-area-inset-left) * 1000)`.
- `position: fixed` ignores `body`'s padding. Drawers, dialogs and floating controls need their own
  insets: bottom drawers pad `max(0.75rem, env(safe-area-inset-bottom))` in
  `src/lib/components/ui/drawer/drawer-content.svelte`, or their last row sits in the screen's
  rounded corner.
- Accepted limit: content at the right edge passes under the clock while it scrolls through the top
  150px. Only things that rest there need `--bar-inset-right`.

## The on-screen keyboard

State the user confirmed on the device, which should not be changed without a new screenshot
showing a problem:

- viewport meta is `width=device-width, initial-scale=1, viewport-fit=cover`, with no
  `interactive-widget` (`src/app.html`)
- `repositionInputs = false` on vaul-svelte drawers (`drawer.svelte`, `drawer-nested.svelte`)
- no script of ours scrolls to the focused field; iOS pans the view to it by itself

What was tried and why it failed:

- **vaul-svelte's own keyboard handling** (`repositionInputs`, on by default). On each
  `visualViewport` resize it sets the drawer's `height` and `bottom` in script, while iOS also pans
  the view for the focused field. The drawer is lifted twice: its top leaves the screen, and the
  `::after` vaul puts below a bottom drawer (twice its height, in its background) shows as a blank
  block between the form and the keyboard.
- **`interactive-widget=resizes-content`**, new in Safari 27.3
  (https://webkit.org/blog/18661/webkit-features-for-safari-27-3/, "On-screen keyboard adjustment";
  values `resizes-content`, `resizes-visual` (the default) and `overlays-content`). On the installed
  Duo it resized the page at every step of the keyboard opening and closing, left about 300px above
  the keyboard and its accessory bar, and left the page about 67px short after the keyboard closed.
  Safari also did not scroll a nested scroller to the focused field after the resize.
- **Scrolling the focused field into view ourselves** on `visualViewport` resize worked in
  simulation and added more movement on the device.

If `resizes-content` is tried again: every `min-height`/`max-height` media query then reacts to the
keyboard. Here that un-floats the work log's month control (`min-height: 30rem`) and switches the
edit drawer's list out of its own scrolling (`min-height: 41rem`).

For keyboard arithmetic prefer `visualViewport.height` to `window.innerHeight`. Safari 27.3's post
does not mention the VirtualKeyboard API or `env(keyboard-inset-*)`, so do not build on them
without checking a newer post.

## Tap areas that make things scroll

Controls get a 40px touch target from an absolutely positioned `::after`
(`pointer-coarse:after:absolute after:-inset-2` and similar). That pseudo-element counts as
scrollable overflow, and `overflow-x: auto` makes `overflow-y` compute to `auto` too (and the
reverse). So a container meant to scroll one way scrolls the other by the few pixels a tap area
sticks out, and only on touch screens.

When something "scrolls a few pixels" on a phone, look for a tap area at the container's edge. Set
the other axis to `hidden` (`overflow-x-auto overflow-y-hidden`, as on the leaderboard table), and
add a little padding (`pb-1`) where the tap area would otherwise be clipped. A finger cannot scroll
an `overflow: hidden` axis.

## Drawers and dialogs

- Avoid a scrolling list inside a scrolling form. The work log's edit drawer scrolls only its list
  of items when the screen is at least 41rem tall and there are more than two items (`fill` on
  `EntryForm.svelte`); shorter than that the whole form scrolls.
- Dialogs are centred below `--clock-clearance` and scroll inside when too tall
  (`dialog-content.svelte`).
- A control that floats at the screen's foot opens upwards, so its caret points up there
  (`[data-month-caret]` in `PeriodControl.svelte`).

## Imitating the installed Duo

```sh
pnpm dev &   # or pnpm preview
node .claude/skills/ios-safari/scripts/duo.mjs http://localhost:5173/worklog out.png \
  --seed .claude/skills/ios-safari/assets/fake-worklog.json
node .claude/skills/ios-safari/scripts/duo.mjs http://localhost:5173/worklog out.png --height 400
```

The script opens the page in Chromium at 458 × 667 with touch, sets `--page-inset-right: 0px` and
`--bar-inset-right: 83px` on `<html>` (the variables exist partly so this is possible), draws a box
where the clock is, and writes a screenshot. `--height` imitates the room above a keyboard, which
shows layout but not what iOS does. `--seed` puts a work log into IndexedDB first (`open-work` database, `worklog` store, key `log`);
`assets/fake-worklog.json` is a made-up one with an entry of five items on 2 December 2026. Never
seed real work-log data. `--full` captures the whole page.

The leaderboard and collective pages need Open Collective data; AGENTS.md has the rate limits.

Also check the Safari viewports in the table above with the variables left alone, since that is
what the same phone shows before the app is installed.
