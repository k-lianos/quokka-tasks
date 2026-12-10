import type { DataFile } from './types';
import type { UpdateState } from './updates';

export interface LoadResult {
    data: DataFile;
    /** Shown to the user once, e.g. when an unreadable data file was set aside. */
    notice: string | null;
}

export interface TasksApi {
    load(): Promise<LoadResult>;
    /** Rejects if the file could not be written. */
    save(data: DataFile): Promise<void>;
    /** The main process asks the UI to flush pending edits before the window closes. */
    onFlushRequest(handler: () => Promise<void>): void;
    /** Controls for the frameless window: the UI draws its own title bar buttons (except on macOS, see main.ts). */
    window: WindowApi;
    /** The operating system, as Node's process.platform: 'linux', 'darwin' (macOS) or 'win32'. */
    platform: string;
    /** Newer releases on GitHub: checked and downloaded by the main process. */
    updates: UpdatesApi;
    /** Asks where to save `content` (a Save dialog pre-filled with `fileName`) and writes it. Rejects if the file could not be written. */
    exportCsv(fileName: string, content: string): Promise<'saved' | 'cancelled'>;
}

export interface UpdatesApi {
    getState(): Promise<UpdateState>;
    /** Calls the handler whenever the state changes; returns an unsubscribe function. */
    onState(handler: (state: UpdateState) => void): () => void;
    /** The update button: the main process acts on the current state (download, retry, show the file, open the release page). */
    act(): void;
}

export interface WindowApi {
    minimize(): void;
    toggleMaximize(): void;
    /** Goes through the normal close path, so pending edits are flushed first. */
    close(): void;
    isMaximized(): Promise<boolean>;
    /** Calls the handler whenever the window is maximised or restored; returns an unsubscribe function. */
    onMaximizedChange(handler: (maximized: boolean) => void): () => void;
}

export const IPC = {
    load: 'tasks:load',
    save: 'tasks:save',
    flushRequest: 'app:flush-request',
    flushDone: 'app:flush-done',
    windowMinimize: 'window:minimize',
    windowToggleMaximize: 'window:toggle-maximize',
    windowClose: 'window:close',
    windowIsMaximized: 'window:is-maximized',
    windowMaximizedChange: 'window:maximized-change',
    updateState: 'update:state',
    updateGetState: 'update:get-state',
    updateAction: 'update:action',
    exportCsv: 'export:csv',
} as const;

declare global {
    interface Window {
        api: TasksApi;
    }
}
