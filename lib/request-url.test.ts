import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMaintenanceExempt, isUnderMaintenance } from './maintenance';
import { normalizeUrl } from './request-url';

test('różne zapisy tej samej strony dają jeden adres', () => {
    for (const url of ['/gry', '/./gry', '/x/../gry', '/img/%2e%2e/gry', '/_next/.%2E/%67ry', '//gry', '/img//..//gry', '/x\\..\\gry', '/../../gry', '/%2e/gry', '/x/%2%65%2%65/gry', '/img/%2%65./%2%36%37ry'.replace('%2%36%37', '%67')]) assert.equal(normalizeUrl(url), '/gry', url);
    assert.equal(normalizeUrl('/api/auth/./callback/admin'), '/api/auth/callback/admin');
    assert.equal(normalizeUrl('/gry/..'), '/');
});

test('zwykłe adresy zostają bez zmian', () => {
    for (const url of ['/', '/gry/', '/gry?_rsc=a..b/../c', '/a%20b', '/%C5%BC', '/x%2Fy', '/0%', '/file/ab-c_d.e~f', '/img/a...b.png', '/.well-known/assetlinks.json', '/url/x?u=https://a.pl//b']) assert.equal(normalizeUrl(url), url);
});

test('podwójnie zakodowane kropki to zwykły tekst, a nie wyjście wyżej', () => {
    assert.equal(normalizeUrl('/img/%252e%252e/gry'), '/img/%252e%252e/gry');
});

test('co działa mimo przerwy', () => {
    for (const path of ['/api/v1/contact', '/_next/static/a.js', '/img/logo.png', '/admin', '/admin/domeny', '/panel', '/favicon.ico', '/robots.txt', '/.well-known/acme-challenge/token', '/budowa']) assert.equal(isMaintenanceExempt(path), true, path);
    for (const path of ['/', '/gry', '/api', '/api/status', '/administracja', '/panele', '/gry.html', '/inne/gra/index.htm', '/gry/x.y/z']) assert.equal(isMaintenanceExempt(path), false, path);
    assert.equal(isUnderMaintenance({ mode: 'paths', paths: ['/RoyalCasinoBot'] }, '/royalcasinobot/ranking'), true);
});
