import { CdkDrag, CdkDragDrop, CdkDragPlaceholder, CdkDropList } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { nowTicket, upNextToIndex } from '../domain/day';
import { canDropInto } from '../domain/drop';
import { csvFileName, dayCsv } from '../domain/export';
import { deleteTicket, listOf, updateTicket } from '../domain/tickets';
import { AddTicket } from './add-ticket';
import { Board } from './board';
import { DayRow } from './day-row';
import { NowBlock } from './now-block';
import { TasksStore } from './tasks.store';

/** Ignore a click that arrives this soon after a drag ends (the drop itself can produce one). */
const CLICK_AFTER_DRAG_MS = 150;

/** One day: on today, the Now ticket, then Up next and Done. Other days: Planned and Done. Past days are read-only. */
@Component({
    selector: 'app-day-page',
    imports: [NowBlock, DayRow, AddTicket, CdkDropList, CdkDrag, CdkDragPlaceholder, CdkScrollable],
    template: `
        <!-- cdkScrollable: the page (not the drop list) scrolls, and drag and drop must know to keep drops accurate. -->
        <div class="day-page" cdkScrollable>
            <div class="day-toolbar">
                <button type="button" class="button button-with-icon" [disabled]="!tickets().length" (click)="exportCsv()">
                    <svg
                        class="icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                    >
                        <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                    </svg>
                    Export CSV
                </button>
            </div>
            @if (exportError()) {
                <div class="banner banner-error" role="alert">Couldn't export: the file was not saved</div>
            }

            @if (isToday()) {
                <app-now-block [ticket]="now()" [emptyMessage]="tickets().length ? 'All done for today' : 'Nothing planned for today'" />
            }

            @if (!isPast()) {
                <section class="day-section" [attr.aria-label]="isToday() ? 'Up next' : 'Planned'">
                    <h2 class="day-section-heading">{{ isToday() ? 'Up next' : 'Planned' }}</h2>
                    <!-- Now is shown above, not in this list, so drop indexes are mapped with upNextToIndex. -->
                    <div
                        class="day-cards"
                        cdkDropList
                        [cdkDropListData]="listKey()"
                        [cdkDropListEnterPredicate]="acceptsDrop"
                        (cdkDropListDropped)="onDrop($event)"
                    >
                        @for (t of upNext(); track t.id) {
                            <app-day-row
                                cdkDrag
                                [cdkDragData]="t.id"
                                [ticket]="t"
                                [showStart]="t.status === 'pending'"
                                [showComplete]="true"
                                [showDelete]="true"
                                (cdkDragEnded)="lastDragEnd = nowMs()"
                                (open)="onOpen(t.id)"
                                (start)="start(t.id)"
                                (complete)="complete(t.id)"
                                (delete)="remove(t.id)"
                            >
                                <div *cdkDragPlaceholder class="card-placeholder"></div>
                            </app-day-row>
                        } @empty {
                            <p class="drop-hint">Drag tickets here from the backlog</p>
                        }
                    </div>
                    <app-add-ticket [date]="date()" />
                </section>
            }

            @if (done().length) {
                <section class="day-section" aria-label="Done">
                    <h2 class="day-section-heading">Done</h2>
                    @for (t of done(); track t.id) {
                        <app-day-row
                            class="is-locked"
                            [class.is-just-completed]="t.id === justCompleted()"
                            [ticket]="t"
                            [showDelete]="!isPast()"
                            (open)="board.open(t.id)"
                            (delete)="remove(t.id)"
                        />
                    }
                </section>
            } @else if (isPast()) {
                <p class="day-empty">Nothing was planned for this day.</p>
            }
        </div>
    `,
})
export class DayPage {
    readonly date = input.required<string>();

    protected readonly board = inject(Board);
    private readonly store = inject(TasksStore);

    /** Drop-list data shares the backlog's type (null = backlog), so Board.drop can take drops from either. */
    protected readonly listKey = computed<string | null>(() => this.date());
    protected readonly isToday = computed(() => this.date() === this.store.today());
    protected readonly isPast = computed(() => this.date() < this.store.today());
    protected readonly tickets = computed(() => listOf(this.store.tickets(), this.date()));
    private readonly open = computed(() => this.tickets().filter(t => t.status !== 'completed'));
    protected readonly now = computed(() => (this.isToday() ? nowTicket(this.store.tickets(), this.date()) : null));
    protected readonly upNext = computed(() => this.open().filter(t => t.id !== this.now()?.id));
    protected readonly done = computed(() => this.tickets().filter(t => t.status === 'completed'));

    /** The ticket last completed from a row here; its Done row flashes so you can see where it went. */
    protected readonly justCompleted = signal<string | null>(null);

    /** The last export failed to write; cleared on the next export or another day. */
    protected readonly exportError = signal(false);

    constructor() {
        effect(() => {
            this.date();
            this.exportError.set(false);
        });
    }

    protected lastDragEnd = 0;
    protected readonly nowMs = Date.now;

    protected readonly acceptsDrop = (): boolean => canDropInto(this.date(), this.store.today());

    protected onDrop(e: CdkDragDrop<string | null>): void {
        const others = this.open()
            .map(t => t.id)
            .filter(id => id !== e.item.data);
        this.board.drop(e, upNextToIndex(others, this.now()?.id ?? null, e.currentIndex));
    }

    /** Save the day as CSV, rows in on-screen order (Now, Up next or Planned, Done). Cancelling the dialog is not an error. */
    protected exportCsv(): void {
        this.exportError.set(false);
        const now = this.now();
        const rows = [...(now ? [now] : []), ...this.upNext(), ...this.done()];
        void window.api.exportCsv(csvFileName(this.date()), dayCsv(rows)).catch(() => this.exportError.set(true));
    }

    protected onOpen(id: string): void {
        if (Date.now() - this.lastDragEnd < CLICK_AFTER_DRAG_MS) return;
        this.board.open(id);
    }

    protected start(id: string): void {
        void this.store.change(t => updateTicket(t, id, { status: 'in_progress' }, new Date().toISOString()));
    }

    protected complete(id: string): void {
        this.justCompleted.set(id);
        void this.store.change(t => updateTicket(t, id, { status: 'completed' }, new Date().toISOString()));
    }

    protected remove(id: string): void {
        void this.store.change(t => deleteTicket(t, id));
    }
}
