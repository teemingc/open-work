# Card footer link

The way on to the rest of what a card shows, such as View full work log. Written 2026-12-01.

## Use

- A card that shows part of something, like the first days of a month's log, ends in a [`CardFooterLink`](../../src/lib/components/CardFooterLink.svelte) to the rest. It is the card's last row, under a rule.
- An optional step is not this pattern. A suggestion the card is complete without, like "Add deductions like income tax" under the take-home table, is a quiet link at the end of the card's content: `text-sm text-muted-foreground underline hover:text-foreground`. A full-width row would give it the weight of the card's main way on.
- One to a card. A card with two places to go names them in its content, as links in a sentence.
- The label says where it goes or what it does there, starting with a verb: "View full work log", not "More".
- A link inside a sentence or a note is not this pattern. It stays in the sentence, underlined at all times, as colour alone does not mark a link in serif navy text.
- A record's name that opens the record, in a table or a list, is not this pattern either. It underlines on hover.

## Layout

| Part  | Rule                                                                                        |
| ----- | ------------------------------------------------------------------------------------------- |
| Row   | The card's full width and down to its bottom edge, 56px tall, with a `border-t` above       |
| Link  | The whole row. Label at the start, lucide `ChevronRight` (16px, muted) at the end           |
| Label | `text-sm font-medium`, in the text colour                                                   |
| Count | Optional, after the label: how much the card leaves out, like "14 more entries", muted      |
| Sides | The card's padding, or `--footer-inset` on a card that pads its rows differently            |
| Hover | The row tints `bg-muted/50`. The label is not underlined, as the pointer may be far from it |

## Check

- The row is at least 40px tall at every iPhone Duo viewport and with large text.
- Nothing sits between the row and the card's bottom edge.
- Pointing anywhere in the row tints all of it, and a click anywhere in it follows the link.
