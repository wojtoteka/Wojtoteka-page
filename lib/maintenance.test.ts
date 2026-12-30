import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUnderMaintenance } from './maintenance';

test('zakres konserwacji', () => {
    const paths = (...list: string[]) => ({ mode: 'paths' as const, paths: list });
    assert.equal(isUnderMaintenance({ mode: 'off', paths: ['/gry'] }, '/gry'), false);
    assert.equal(isUnderMaintenance({ mode: 'full', paths: [] }, '/cokolwiek'), true);
    for (const path of ['/gry', '/gry/', '/gry/nightdrive']) assert.equal(isUnderMaintenance(paths('/gry'), path), true, path);
    for (const path of ['/', '/gryfon', '/kontakt']) assert.equal(isUnderMaintenance(paths('/gry/'), path), false, path);
    // „/” to sama strona główna, a nie cały serwis.
    assert.equal(isUnderMaintenance(paths('/'), '/'), true);
    assert.equal(isUnderMaintenance(paths('/'), '/gry'), false);
});
