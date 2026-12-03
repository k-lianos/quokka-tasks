import { Component, computed, input, output } from '@angular/core';
import { STATUS_LABEL, type Ticket } from '../shared/types';

/** One ticket in the Day view: priority, title, first line of the description, status, Start, Complete and Delete. */
@Component({
    selector: 'app-day-row',
    template: `
        <div class="day-row">
            <button type="button" class="day-row-main" (click)="open.emit()">
                <span class="card-priority">{{ ticket().position + 1 }}</span>
                <span class="day-row-text">
                    <span class="day-row-title" [title]="ticket().title">{{ ticket().title }}</span>
                    @if (firstLine()) {
                        <span class="day-row-desc">{{ firstLine() }}</span>
                    }
                </span>
            </button>
            @if (ticket().dueTime; as time) {
                <span class="card-time">{{ time }}</span>
            }
            <span class="card-status" [class]="'status-' + ticket().status"> <span class="status-dot"></span>{{ statusLabel() }} </span>
            @if (showStart()) {
                <button type="button" class="button day-row-start" (click)="start.emit()">Start</button>
            }
            @if (showComplete()) {
                <button type="button" class="day-row-complete" aria-label="Complete" title="Complete" (click)="complete.emit()">
                    <svg
                        class="icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                    >
                        <path d="M5 12.5l4.5 4.5L19 7" />
                    </svg>
                </button>
            }
            @if (showDelete()) {
                <button type="button" class="day-row-delete" aria-label="Delete" title="Delete" (click)="delete.emit()">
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
                        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                    </svg>
                </button>
            }
        </div>
    `,
})
export class DayRow {
    readonly ticket = input.required<Ticket>();
    readonly showStart = input(false);
    readonly showComplete = input(false);
    readonly showDelete = input(false);
    readonly open = output<void>();
    readonly start = output<void>();
    readonly complete = output<void>();
    readonly delete = output<void>();

    protected readonly statusLabel = computed(() => STATUS_LABEL[this.ticket().status]);
    protected readonly firstLine = computed(
        () =>
            this.ticket()
                .description.split('\n')
                .find(l => l.trim()) ?? '',
    );
}
