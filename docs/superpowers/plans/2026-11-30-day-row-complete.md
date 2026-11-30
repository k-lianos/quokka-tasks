# Complete button on Day rows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A round ✓ Complete button on every open Day row. It marks the ticket completed, and the row flashes green as it lands in Done.

**Architecture:** `DayRow` gets a `showComplete` input and a `complete` output, mirroring Start. `DayPage` wires them to `updateTicket(..., { status: 'completed' })` and remembers the last-completed id so the flash runs on that Done row. Styles go in `src/styles.css`.

**Tech Stack:** Angular (signals, standalone components), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-11-30-day-row-complete-design.md`

## Global Constraints

- All styles live in `src/styles.css`. Tokens only, no raw colours.
- Icon: inline SVG, `class="icon"`, `aria-hidden="true"`; the button carries `aria-label="Complete"`.
- Template event bindings call a method that returns `void`.
- No data-shape change, no migration.

## Review Focus

- Done rows and past days show no Complete button.
- An in-progress row in Up next (not Now) shows Complete but no Start.
- A Planned row on a future day can be completed, and it moves to that day's Done.
- Clicking Complete doesn't also open the focus view (it's a separate button from `.day-row-main`).
- Under `prefers-reduced-motion`, no flash.

---

### Task 1: Complete button on Day rows

**Files:**

- Modify: `src/app/day-row.ts`, `src/app/day-page.ts`, `src/styles.css`, `docs/style-guide.md`
- Test: `e2e/day-view.spec.ts`

- [ ] **Step 1: Write failing e2e tests** in `e2e/day-view.spec.ts`:
    - In "with an in-progress ticket": `'Complete moves an Up next ticket to Done'`. Click `list(page,'Up next')` → row "Bravo" → button `Complete`. Expect Done to contain Bravo and Up next not to. Then check `dataFile` on disk is not needed; UI is enough.
    - New describe seeding Alpha (pending, pos 0), Bravo (in_progress, pos 1), Charlie (in_progress, pos 2): Charlie is in Up next. Expect `Complete` count 2 in Up next and `Start` count 0. Complete Charlie and it moves to Done.
    - In "with pending and completed tickets": Done has no `Complete` button.
    - `'a future ticket can be completed'`: seed a ticket on `day(1)`, go to it, click Complete, and Planned → Done.
- [ ] **Step 2:** `npm run build && npx playwright test e2e/day-view.spec.ts`. The new tests should FAIL (no Complete button).
- [ ] **Step 3: Implement.**
    - `DayRow`: `readonly showComplete = input(false)`, `readonly complete = output<void>()`. Render `<button type="button" class="day-row-complete" aria-label="Complete" title="Complete" (click)="complete.emit()">` with the check SVG (`viewBox="0 0 24 24"`, path `M5 12.5l4.5 4.5L19 7`, stroke 2.5).
    - `DayPage`: Up next / Planned rows get `[showComplete]="true"` and `(complete)="complete(t.id)"`. Add `protected readonly justCompleted = signal<string | null>(null)` and `complete(id: string): void`, which sets it and stores the `completed` status. Done rows get `[class.is-just-completed]="t.id === justCompleted()"`.
    - `styles.css`: `.day-row-complete` (28px round, transparent, muted icon, inset ring of muted at 40%; on hover `--color-success` with a 12% tint), `app-day-row.is-just-completed .day-row` with a 600ms keyframe from a success tint and ring, and a `prefers-reduced-motion` reset.
    - `docs/style-guide.md`: add a "Day row" component-table entry for `.day-row-start`, `.day-row-complete` and `.is-just-completed`.
- [ ] **Step 4:** `npm test && npm run build && npm run test:e2e`. All pass. Run `npm run format:check` too.
- [ ] **Step 5: Commit** `feat: complete button on Day rows`.
