# Delete button on Day rows (design)

## Intent

In the Day view, deleting a ticket means opening its focus view, clicking Delete and confirming. A one-click Delete button on the row, with no confirmation, lets you clear tickets out in place.

## Goals, non-goals, anti-goals

- **Goals:**
    - A Delete button on every Day row in Up next (today), Planned (future days) and Done (today and future days). On open rows it sits to the right of Complete. On Done rows it sits alone at the right end.
    - One click deletes the ticket for good (existing `deleteTicket`), with no confirmation.
- **Non-goals:**
    - The Week view, the backlog and the Now block. Now is a block, not a row, and the ticket can still be deleted from its focus view.
    - Undo.
- **Anti-goals:**
    - A Delete button on past days. They stay read-only.
    - Any change to the data shape (no migration).
    - Clicking Delete also opening the focus view.

## Approaches

- **A: a row button wired like Complete. Picked.** `DayRow` gets a `showDelete` input and a `delete` output. `DayPage` handles it. This follows the existing Start/Complete pattern and keeps the row presentational.
- B: the same button, shown only when you hover over the row or it has focus. Quieter, but you can't see it until you hover.
- C: the row deletes itself through the store. It breaks the pattern that rows only emit events.

## Decisions

- `DayRow`: `readonly showDelete = input(false)` and `readonly delete = output<void>()`. The button is rendered after Complete.
- `DayPage`: Up next / Planned rows and Done rows get `[showDelete]="!isPast()"` and `(delete)="remove(t.id)"`. `remove` calls `store.change(t => deleteTicket(t, id))`. The Done section on past days gets no button.
- Look: `.day-row-delete`, built like `.day-row-complete` (a 28px round transparent button with a muted icon and a muted 1.5px inset ring). On hover the ring, icon and a 12% tint turn `--color-danger`. The global focus ring applies. The two buttons share a base rule so they stay identical apart from the hover colour.
- Icon: an inline SVG trash can, stroke-based like the other icons, with `class="icon"` and `aria-hidden="true"`. The button has `aria-label="Delete"` and `title="Delete"` (style guide rule 6).
- Tests (e2e, `e2e/day-view.spec.ts`):
    - Delete removes an Up next row, with no dialog, and the ticket is gone from the data file.
    - Delete removes a Done row.
    - Delete removes a Planned row on a future day.
    - A past day's Done rows have no Delete button.
    - No domain change, so no new unit tests.
- Docs: update the "Day row" entry in the style guide's component table.
