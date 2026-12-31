import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillDays, scaleTop } from './visits';

test('dni bez odsłon dostają zero i zostają na swoim miejscu', () => {
    const days = fillDays([{ date: '2026-02-27', total: '4' }, { date: '2026-03-01', total: 7 }, { date: '2025-01-01', total: 99 }], '2026-03-02', 5);
    assert.deepEqual(days, [
        { date: '2026-02-26', total: 0 },
        { date: '2026-02-27', total: 4 },
        { date: '2026-02-28', total: 0 },
        { date: '2026-03-01', total: 7 },
        { date: '2026-03-02', total: 0 }
    ]);
});

test('zmiana czasu nie gubi ani nie dubluje dnia', () => {
    for (const today of ['2026-03-30', '2026-10-26', '2027-01-05']) {
        const days = fillDays([], today, 30).map(d => d.date);
        assert.equal(new Set(days).size, 30);
        assert.equal(days.at(-1), today);
    }
});

test('skala mieści największy dzień i ma całkowitą połowę', () => {
    assert.deepEqual([0, 1, 2, 3, 9, 10, 11, 57, 99, 100, 101, 1234, 80_000].map(scaleTop), [2, 2, 2, 4, 10, 10, 20, 60, 100, 100, 200, 2000, 80_000]);
    for (let n = 0; n < 5000; n++) assert.ok(scaleTop(n) >= n && scaleTop(n) % 2 === 0, String(n));
});
