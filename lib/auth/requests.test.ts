import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAuthRequest } from './requests';

test('logowanie i wylogowanie przechodzą do Auth.js', () => {
    for (const path of ['/providers', '/csrf', '/session', '/signin', '/error']) assert.equal(isAuthRequest('GET', path), true, path);
    for (const path of ['/callback/admin', '/callback/panel', '/callback/admin/', '/signout']) assert.equal(isAuthRequest('POST', path), true, path);
});

test('skanery nie docierają do Auth.js', () => {
    for (const path of ['/', '/env.js', '/.env', '/config.json', '/csrf/x', '/session.json', '/signin/github', '/webauthn-options', '/callback', '/callback/admin', '/signout']) assert.equal(isAuthRequest('GET', path), false, path);
    for (const path of ['/env.js', '/login', '/csrf', '/signin/admin', '/callback', '/callback/github', '/callback/admin/x']) assert.equal(isAuthRequest('POST', path), false, path);
    for (const method of ['HEAD', 'PUT', 'DELETE', 'OPTIONS']) assert.equal(isAuthRequest(method, '/csrf'), false, method);
});
