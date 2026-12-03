import { createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

const PROGRESS_INTERVAL_MS = 250;

export interface DownloadOptions {
    url: string;
    /** The folder to save into. */
    dir: string;
    /** The file name: a plain name, no folders. */
    name: string;
    /** The size GitHub reports, used when the response has no Content-Length. */
    expectedSize: number;
    fetch: typeof globalThis.fetch;
    signal: AbortSignal;
    /** Only the e2e test server needs http. */
    allowHttp: boolean;
    /** Whole percent, or null when the size is unknown. Throttled; 100 is always reported at the end. */
    onProgress: (percent: number | null) => void;
}

/**
 * Downloads `url` to `<dir>/<name>`: streams to `<name>.part` and renames it over `<name>` when done,
 * so a failed or aborted download never leaves a half file under the real name. Resolves to the path.
 */
export async function downloadFile(opts: DownloadOptions): Promise<string> {
    const { name, dir } = opts;
    if (name === '' || path.basename(name) !== name) throw new Error(`Refusing to save as ${JSON.stringify(name)}`);
    const protocol = new URL(opts.url).protocol;
    if (protocol !== 'https:' && !(opts.allowHttp && protocol === 'http:')) throw new Error(`Refusing to download ${opts.url}`);

    const file = path.join(dir, name);
    const part = `${file}.part`;
    try {
        const res = await opts.fetch(opts.url, { signal: opts.signal });
        if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
        const total = Number(res.headers.get('content-length')) || opts.expectedSize || 0;

        let received = 0;
        let lastPercent = -1;
        let lastTime = 0;
        const counter = new Transform({
            transform(chunk: Buffer, _enc, done) {
                received += chunk.length;
                const now = Date.now();
                if (now - lastTime >= PROGRESS_INTERVAL_MS) {
                    const percent = total ? Math.min(99, Math.floor((received / total) * 100)) : null;
                    if (percent !== lastPercent) {
                        lastPercent = percent ?? -1;
                        lastTime = now;
                        opts.onProgress(percent);
                    }
                }
                done(null, chunk);
            },
        });
        await pipeline(Readable.fromWeb(res.body as WebReadableStream), counter, createWriteStream(part), { signal: opts.signal });
        await fs.rename(part, file);
        opts.onProgress(100);
        return file;
    } catch (e) {
        await fs.rm(part, { force: true });
        throw e;
    }
}
