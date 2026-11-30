# Complete button on Day rows (design)

## Intent

In the Day view, a ticket in "Up next" (today) or "Planned" (future days) can only be started from its row. To finish it you have to make it Now or open the focus view. A one-click **Complete** button on the row lets you finish any open ticket in place.

## Goals, non-goals, anti-goals

- **Goals:**
    - A Complete button on every open Day row: pending rows show Start + Complete, in-progress rows show Complete.
    - Clicking it sets `status: 'completed'`. The row moves to the top of Done (existing `sinkCompleted` order) with a short green flash so you can see where it went.
- **Non-goals:**
    - Changing the Now block (it already has "Done → next").
    - Week-view cards, the backlog, undo.
- **Anti-goals:**
    - A Complete button on Done rows or on past days (they're read-only).
    - Any change to the data shape (no migration).

## Approaches

Picked in the browser mockup:

- **B: a round ✓ icon button. Picked.** Easy to tell apart from Start at a glance, and keeps the row quiet.
- A: a "Complete" text button styled like Start. Works, but makes the row busier.

## Decisions

- `DayRow` gets a `showComplete` input and a `complete` output, like `showStart`/`start`. `DayPage` sets `showComplete` on Up next / Planned rows only.
- The button is `.day-row-complete`: 28px round, transparent, muted ✓ with a muted ring. On hover it turns `--color-success` (ring, icon, 12% tint). It's an inline SVG with `class="icon"` and `aria-hidden`, and the button has `aria-label="Complete"` plus a `title` (style guide rule 6). The global focus ring applies.
- Flash: `DayPage` remembers the last-completed id. That Done row gets `.is-just-completed`, which runs a 600ms success-tint animation, turned off under `prefers-reduced-motion`.
- Tests: e2e in `e2e/day-view.spec.ts`. Complete moves an Up next row (pending and in-progress) to Done; Done rows have no Complete button. No domain change, so no unit tests.
- Docs: add the new component to the style guide's component table.
