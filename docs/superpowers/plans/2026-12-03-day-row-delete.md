# Delete button on Day rows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A round trash-can Delete button on Day rows (Up next, Planned and Done, on today and future days). One click deletes the ticket for good, with no confirmation.

**Architecture:** `DayRow` gets a `showDelete` input and a `delete` output, mirroring Complete. `DayPage` turns it on for every row unless the day is past, and calls the existing `deleteTicket` from `src/domain/tickets.ts`. Styles go in `src/styles.css`, sharing one base rule with `.day-row-complete`.

**Tech Stack:** Angular (signals, standalone components), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-03-day-row-delete-design.md`

## Global Constraints

- All styles live in `src/styles.css`. Tokens only, no raw colours. Hover colour: `--color-danger`.
- Icon: inline SVG, `class="icon"`, `aria-hidden="true"`; the button carries `aria-label="Delete"` and `title="Delete"`.
- Template event bindings call a method that returns `void`.
- No data-shape change, no migration. No new dependencies.
- No confirmation dialog.

## Review Focus

- Clicking Delete must not also open the focus view (no `dialog` afterwards). This is covered in the Up next test.
- Deleting an in-progress Up next row (not just a pending one) works. This is covered by the in-progress test.
- Deleting the last Up next row leaves the "Drag tickets here from the backlog" hint. This is covered in the Planned test.
- The Now block gets no Delete button. This is covered in the Up next test.
- Past-day Done rows have no Delete button. This is covered in the past-day test.

---

### Task 1: Delete button on Day rows

**Files:**

- Modify: `src/app/day-row.ts`, `src/app/day-page.ts`, `src/styles.css`, `docs/style-guide.md`
- Test: `e2e/day-view.spec.ts`

**Interfaces:**

- Consumes: `deleteTicket(tickets: Ticket[], id: string): Ticket[]` from `src/domain/tickets.ts`; `TasksStore.change(fn)`.
- Produces: `DayRow.showDelete = input(false)`, `DayRow.delete = output<void>()`; `DayPage.remove(id: string): void`.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/day-view.spec.ts`, using the existing `row`, `list`, `now` helpers and the `readData` fixture:
    - In "with an in-progress ticket": `'Delete removes an Up next ticket without asking'`. Click `row(list(page,'Up next'),'Bravo')` → button `Delete`. Then expect:
        - `list(page,'Up next')` does not contain Bravo
        - `page.getByRole('dialog')` has count 0
        - `now(page).getByRole('button', { name: 'Delete' })` has count 0
        - `expect.poll(async () => (await readData()).tickets.map(t => t.id))` does not contain Bravo's id
    - In "with two in-progress tickets": `'Delete removes an in-progress Up next ticket'`. Delete Charlie, and Up next no longer contains Charlie.
    - In "with pending and completed tickets":
        - `'Delete removes a Done ticket'`. Delete Delta, and `list(page,'Done')` has count 0 (the section hides when it's empty).
        - Extend `'a past day is read-only'`: `list(page,'Done').getByRole('button', { name: 'Delete' })` has count 0.
    - In "with a ticket tomorrow": `'a planned ticket can be deleted'`. Go to `#/day/${day(1)}` and delete Foxtrot. Then expect `list(page,'Planned')` not to contain Foxtrot and to contain `Drag tickets here from the backlog`.
- [ ] **Step 2:** `npm run build && npx playwright test e2e/day-view.spec.ts`. The new tests should FAIL (there's no Delete button yet). The existing tests should still pass.
- [ ] **Step 3: Implement.**
    - `DayRow`: add `readonly showDelete = input(false)` and `readonly delete = output<void>()`. After the Complete button, render `<button type="button" class="day-row-delete" aria-label="Delete" title="Delete" (click)="delete.emit()">` holding a stroke trash-can SVG (`viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="2"`, round caps and joins). Paths: `M4 7h16`, `M10 11v6`, `M14 11v6`, `M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12`, `M9 7V4h6v3`. Update the class doc comment to mention Delete.
    - `DayPage`: Up next / Planned rows and Done rows get `[showDelete]="!isPast()"` and `(delete)="remove(t.id)"`. Add `protected remove(id: string): void` that calls `void this.store.change(t => deleteTicket(t, id))`, and import `deleteTicket`.
    - `styles.css`: move the shared part of `.day-row-complete` into a combined `.day-row-complete, .day-row-delete` rule (size, shape, muted ring, transition, focus-visible ring). Keep `.day-row-complete:hover` as it is. Add `.day-row-delete:hover` with `--color-danger` for the colour and ring, plus a `color-mix(in srgb, var(--color-danger) 12%, transparent)` background. Check that the locked Done row styles don't change the button.
    - `docs/style-guide.md`: in the "Day row" component-table entry, add `.day-row-delete` to the classes. Add a sentence saying Delete shows on Up next, Planned and Done rows (not past days) as a 28px round trash can like Complete, turning danger-red (ring, icon, 12% tint) on hover. It deletes at once, with no confirmation.
- [ ] **Step 4:** `npm test && npm run build && npm run test:e2e && npm run format:check`. Everything passes.
- [ ] **Step 5: Commit** the spec, the plan and the code as `feat: delete button on Day rows`.
