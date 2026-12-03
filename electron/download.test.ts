import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { downloadFile } from './download';

const BODY = Buffer.alloc(100 * 1024, 7);

let server: http.Server;
let base: string;
let dir: string;
let requests: number;
/** What the server does with a request; the default serves BODY. */
let handler: (req: http.IncomingMessage, res: http.ServerResponse) => void;

beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quokka-download-'));
    requests = 0;
    handler = (_req, res) => {
        res.writeHead(200, { 'Content-Length': BODY.length });
        res.end(BODY);
    };
    server = http.createServer((req, res) => {
        requests++;
        handler(req, res);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
});

function download(opts: Partial<Parameters<typeof downloadFile>[0]> = {}, progress: (number | null)[] = []): Promise<string> {
    return downloadFile({
        url: `${base}/asset`,
        dir,
        name: 'q.deb',
        expectedSize: BODY.length,
        fetch: globalThis.fetch,
        signal: new AbortController().signal,
        allowHttp: true,
        onProgress: p => progress.push(p),
        ...opts,
    });
}

test('writes the served bytes to dir/name and reports 100% last', async () => {
    const progress: (number | null)[] = [];
    const file = await download({}, progress);
    expect(file).toBe(path.join(dir, 'q.deb'));
    expect(await fs.readFile(file)).toEqual(BODY);
    expect(await fs.readdir(dir)).toEqual(['q.deb']);
    expect(progress.at(-1)).toBe(100);
});

test('replaces a file with the same name', async () => {
    await fs.writeFile(path.join(dir, 'q.deb'), 'old');
    await download();
    expect(await fs.readFile(path.join(dir, 'q.deb'))).toEqual(BODY);
});

test('a server error rejects and leaves nothing behind', async () => {
    handler = (_req, res) => {
        res.writeHead(500);
        res.end();
    };
    await expect(download()).rejects.toThrow();
    expect(await fs.readdir(dir)).toEqual([]);
});

test('a name that is not a plain file name is refused before fetching', async () => {
    for (const name of ['../x.deb', 'a/b.zip', '']) {
        await expect(download({ name })).rejects.toThrow();
    }
    expect(requests).toBe(0);
    expect(await fs.readdir(path.dirname(dir))).not.toContain('x.deb');
});

test('http is refused unless allowed', async () => {
    await expect(download({ allowHttp: false })).rejects.toThrow();
    expect(requests).toBe(0);
    await expect(download({ url: 'file:///etc/passwd' })).rejects.toThrow();
});

test('aborting mid-download rejects and removes the partial file', async () => {
    handler = (_req, res) => {
        res.writeHead(200, { 'Content-Length': BODY.length * 2 });
        res.write(BODY); // the second half never comes
    };
    const controller = new AbortController();
    const result = download({
        signal: controller.signal,
        onProgress: p => {
            if (p !== null && p > 0) controller.abort();
        },
    });
    await expect(result).rejects.toThrow();
    expect(await fs.readdir(dir)).toEqual([]);
});
