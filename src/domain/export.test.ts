import { expect, test } from 'vitest';
import { csvFileName, dayCsv } from './export';
import { makeTicket } from './testUtils';

const BOM = '﻿';

test('writes a header and yes/no per ticket, in the given order', () => {
    const t = [
        makeTicket({ id: 'a', title: 'Alpha', status: 'in_progress' }),
        makeTicket({ id: 'b', title: 'Bravo', status: 'pending' }),
        makeTicket({ id: 'c', title: 'Charlie', status: 'completed' }),
    ];
    expect(dayCsv(t)).toBe(`${BOM}Task,Done\r\nAlpha,no\r\nBravo,no\r\nCharlie,yes\r\n`);
});

test('starts with a BOM and keeps non-ASCII titles as is', () => {
    expect(dayCsv([makeTicket({ id: 'a', title: 'Καφές café' })])).toBe(`${BOM}Task,Done\r\nΚαφές café,no\r\n`);
});

test('quotes fields with commas, quotes and line breaks', () => {
    const t = [
        makeTicket({ id: 'a', title: 'Milk, eggs' }),
        makeTicket({ id: 'b', title: 'Say "hi"' }),
        makeTicket({ id: 'c', title: 'Line\nbreak' }),
        makeTicket({ id: 'd', title: 'CR\rhere' }),
    ];
    expect(dayCsv(t)).toBe(`${BOM}Task,Done\r\n"Milk, eggs",no\r\n"Say ""hi""",no\r\n"Line\nbreak",no\r\n"CR\rhere",no\r\n`);
});

test('an empty day is just the header', () => {
    expect(dayCsv([])).toBe(`${BOM}Task,Done\r\n`);
});

test('csvFileName uses the day', () => {
    expect(csvFileName('2026-12-10')).toBe('quokka-tasks-2026-12-10.csv');
});
