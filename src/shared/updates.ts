/** Where the app is with a newer release. The main process owns it and pushes every change to the UI. */
export type UpdateState =
    | { kind: 'none' }
    /** A newer release with a file for this machine. */
    | { kind: 'available'; version: string }
    /** A newer release with no file for this machine: the button opens the release page. */
    | { kind: 'available-page'; version: string }
    /** `percent` is null when the size is unknown. */
    | { kind: 'downloading'; version: string; percent: number | null }
    | { kind: 'downloaded'; version: string; path: string }
    /** The download failed; the button retries. */
    | { kind: 'failed'; version: string };
