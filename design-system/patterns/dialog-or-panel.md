# Dialog or panel

What opens over the page, and which of the two it is. Written 2026-12-11.

## Use

- A **dialog** asks one question before something happens: "Delete this entry?", "Submit this expense?", "Leave this invoice unsaved?". It has a sentence or two, and buttons that answer it. It may hold the one field its question needs, like the day to move entries to. Nothing in it scrolls, lists records or is worked in.
- A **panel** is everything else that opens over the page: a record's detail, a list that is added to and edited, a form of more than a field or two, figures that are read. It is a drawer from the bottom on a phone and a side panel from `md` (AGENTS.md, Layout rules), through [`DetailPanel`](../../src/lib/components/DetailPanel.svelte).
- A panel has enough in it to use the height it takes. A short list about the same thing as another panel goes into that panel as a section, rather than into one of its own: a client's rate history is the last section of the panel its raise is planned in, because a list of one rate left a side panel empty.
- The link that opens a panel sits by what it is about and ends in a lucide `ChevronRight`. Its label names what opens, as a noun or with a verb: "Rates".

### Why

A dialog covers the middle of the page and takes the buttons as its only way out, which suits a question and cramps a list or a chart, most of all on a phone, where it is a short box in the middle of a short screen. A panel has the screen's height and scrolls, and on a wide screen leaves the page it came from in view beside it.

## Layout

| Part       | Rule                                                                                                                                                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title      | What is open. The description is for what the title leaves out, like whose record it is, with that client's logo or colour before the two as `mark`                                                                                                                                |
| Body       | Scrolls inside the panel, `px-4 pb-4`, sections `gap-6` apart                                                                                                                                                                                                                      |
| Form       | Its buttons end the form, the main action first and full width on a phone (AGENTS.md)                                                                                                                                                                                              |
| Side panel | `sm:max-w-md`, from the right. `wide` gives it `sm:max-w-3xl` for two things to compare, side by side from `@xl/panel`, with one part under them that takes the height to spare, like a chart, so a laptop shows it all without scrolling and a tall window is not left half empty |
| Drawer     | At most 97% of the height, so the page shows above it                                                                                                                                                                                                                              |

## Check

- At 594 × 368, the panel's first control is in view without scrolling.
- With large text, nothing in the panel scrolls sideways.
- A wide panel's content fits a 1280 × 730 window without scrolling, and fills a taller one.
- Escape, the close button and a tap outside close a side panel; a drawer is also dragged down.
