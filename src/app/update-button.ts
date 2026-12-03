import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import type { UpdateState } from '../shared/updates';

/** The title bar's update button: shown only while a newer release is available or being downloaded. */
@Component({
    selector: 'app-update-button',
    template: `
        @if (label(); as text) {
            <button
                type="button"
                class="pill-button update-button"
                [class.is-failed]="state().kind === 'failed'"
                [disabled]="state().kind === 'downloading'"
                [attr.title]="path()"
                (click)="onClick()"
            >
                {{ text }}
            </button>
        }
    `,
})
export class UpdateButton {
    private readonly api = window.api.updates;
    protected readonly state = signal<UpdateState>({ kind: 'none' });

    protected readonly label = computed(() => {
        const s = this.state();
        switch (s.kind) {
            case 'none':
                return null;
            case 'available':
            case 'available-page':
                return `Update to ${s.version}`;
            case 'downloading':
                return s.percent === null ? 'Downloading…' : `Downloading ${Math.round(s.percent)}%`;
            case 'downloaded':
                return `Show ${s.version} in folder`;
            case 'failed':
                return 'Download failed · Retry';
        }
    });

    protected readonly path = computed(() => {
        const s = this.state();
        return s.kind === 'downloaded' ? s.path : null;
    });

    constructor() {
        const unsubscribe = this.api.onState(s => this.state.set(s));
        inject(DestroyRef).onDestroy(unsubscribe);
        void this.api.getState().then(s => this.state.set(s));
    }

    protected onClick(): void {
        this.api.act();
    }
}
