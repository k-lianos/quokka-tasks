import { dataFile, day, editor, expect, goTo, list, test, ticket } from './app';

const now = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Now' });
const row = (scope: import('@playwright/test').Locator, title: string) => scope.locator('app-day-row', { hasText: title });

test.describe('with an in-progress ticket', () => {
    test.use({
        seed: dataFile([
            ticket({ id: 'a', title: 'Alpha', date: day(0), position: 0 }),
            ticket({ id: 'b', title: 'Bravo', date: day(0), position: 1 }),
            ticket({ id: 'c', title: 'Charlie', date: day(0), position: 2, status: 'in_progress' }),
        ]),
    });

    test('Now is the in-progress ticket', async ({ quokka: { page } }) => {
        await expect(now(page)).toContainText('Charlie');
        const upNext = list(page, 'Up next');
        await expect(upNext).toContainText('Alpha');
        await expect(upNext).toContainText('Bravo');
        await expect(upNext).not.toContainText('Charlie');
        await expect(upNext.getByRole('button', { name: 'Start' })).toHaveCount(2);
    });

    test('Complete moves an Up next ticket to Done', async ({ quokka: { page } }) => {
        await row(list(page, 'Up next'), 'Bravo').getByRole('button', { name: 'Complete' }).click();
        await expect(list(page, 'Done')).toContainText('Bravo');
        await expect(list(page, 'Up next')).not.toContainText('Bravo');
        await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    test('Delete removes an Up next ticket without asking', async ({ quokka: { page, readData } }) => {
        await expect(now(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
        await row(list(page, 'Up next'), 'Bravo').getByRole('button', { name: 'Delete' }).click();
        await expect(list(page, 'Up next')).not.toContainText('Bravo');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect.poll(async () => (await readData()).tickets.map(t => t.id)).not.toContain('b');
    });

    test('deleting the Now ticket re-picks Now', async ({ quokka: { page } }) => {
        await now(page).getByRole('button', { name: 'Open' }).click();
        await editor(page).getByRole('button', { name: 'Delete' }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
        await expect(now(page)).toContainText('Alpha');
    });
});

test.describe('with two in-progress tickets', () => {
    test.use({
        seed: dataFile([
            ticket({ id: 'a', title: 'Alpha', date: day(0), position: 0 }),
            ticket({ id: 'b', title: 'Bravo', date: day(0), position: 1, status: 'in_progress' }),
            ticket({ id: 'c', title: 'Charlie', date: day(0), position: 2, status: 'in_progress' }),
        ]),
    });

    test('an in-progress Up next row shows Complete but not Start', async ({ quokka: { page } }) => {
        const charlie = row(list(page, 'Up next'), 'Charlie');
        await expect(charlie.getByRole('button', { name: 'Start' })).toHaveCount(0);
        await charlie.getByRole('button', { name: 'Complete' }).click();
        await expect(list(page, 'Done')).toContainText('Charlie');
    });

    test('Delete removes an in-progress Up next ticket', async ({ quokka: { page } }) => {
        await row(list(page, 'Up next'), 'Charlie').getByRole('button', { name: 'Delete' }).click();
        await expect(list(page, 'Up next')).not.toContainText('Charlie');
    });
});

test.describe('with pending and completed tickets', () => {
    test.use({
        seed: dataFile([
            ticket({ id: 'a', title: 'Alpha', date: day(0), position: 0 }),
            ticket({ id: 'b', title: 'Bravo', date: day(0), position: 1 }),
            ticket({ id: 'd', title: 'Delta', date: day(0), position: 2, status: 'completed' }),
            ticket({ id: 'p', title: 'Past done', date: day(-1), position: 0, status: 'completed' }),
        ]),
    });

    test('Now is the first open ticket when none is in progress', async ({ quokka: { page } }) => {
        await expect(now(page)).toContainText('Alpha');
    });

    test('completed tickets show under Done', async ({ quokka: { page } }) => {
        await expect(list(page, 'Done')).toContainText('Delta');
        await expect(list(page, 'Up next')).not.toContainText('Delta');
        await expect(list(page, 'Done').getByRole('button', { name: 'Complete' })).toHaveCount(0);
    });

    test('Delete removes a Done ticket', async ({ quokka: { page } }) => {
        await row(list(page, 'Done'), 'Delta').getByRole('button', { name: 'Delete' }).click();
        await expect(list(page, 'Done')).toHaveCount(0);
    });

    test('a past day is read-only', async ({ quokka: { page } }) => {
        await goTo(page, `#/day/${day(-1)}`);
        await expect(list(page, 'Done')).toContainText('Past done');
        await expect(list(page, 'Done').getByRole('button', { name: 'Delete' })).toHaveCount(0);
        await expect(list(page, 'Up next')).toHaveCount(0);
        await expect(list(page, 'Planned')).toHaveCount(0);
        await expect(page.getByRole('main').getByRole('region', { name: 'Done' }).getByRole('button', { name: '+ add' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: '+ add' })).toHaveCount(1); // the backlog's only
    });
});

test('a future day shows Planned', async ({ quokka: { page } }) => {
    await goTo(page, `#/day/${day(1)}`);
    await expect(list(page, 'Planned')).toBeVisible();
    await expect(list(page, 'Up next')).toHaveCount(0);
});

test.describe('with a ticket tomorrow', () => {
    test.use({ seed: dataFile([ticket({ id: 'f', title: 'Foxtrot', date: day(1), position: 0 })]) });

    test('a planned ticket can be completed', async ({ quokka: { page } }) => {
        await goTo(page, `#/day/${day(1)}`);
        await row(list(page, 'Planned'), 'Foxtrot').getByRole('button', { name: 'Complete' }).click();
        await expect(list(page, 'Done')).toContainText('Foxtrot');
        await expect(list(page, 'Planned')).not.toContainText('Foxtrot');
    });

    test('a planned ticket can be deleted', async ({ quokka: { page } }) => {
        await goTo(page, `#/day/${day(1)}`);
        await row(list(page, 'Planned'), 'Foxtrot').getByRole('button', { name: 'Delete' }).click();
        await expect(list(page, 'Planned')).not.toContainText('Foxtrot');
        await expect(list(page, 'Planned')).toContainText('Drag tickets here from the backlog');
    });
});
