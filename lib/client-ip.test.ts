import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientIp } from './client-ip';

const NGINX = '127.0.0.1';

test('zwykły nginx: liczy się adres dopisany na końcu', () => {
    assert.equal(clientIp({ 'x-forwarded-for': '203.0.113.186' }, NGINX), '203.0.113.186');
    assert.equal(clientIp({ 'x-forwarded-for': '1.2.3.4, 203.0.113.186' }, NGINX), '203.0.113.186');
    assert.equal(clientIp({ 'x-forwarded-for': '1.2.3.4, 203.0.113.186' }, '::ffff:127.0.0.1'), '203.0.113.186');
});

test('zmyślone nagłówki nie zmieniają adresu', () => {
    for (const fake of ['1.1.1.1', '<script>', '', '9.9.9.9, 8.8.8.8', '104.16.0.1']) {
        const headers = { 'x-forwarded-for': `${fake}, 203.0.113.186`, 'cf-connecting-ip': '6.6.6.6', 'x-real-ip': '203.0.113.186' };
        assert.equal(clientIp(headers, NGINX), '203.0.113.186', fake);
    }
});

test('Cloudflare przed nginx: adres z CF-Connecting-IP', () => {
    assert.equal(clientIp({ 'x-forwarded-for': '203.0.113.186, 172.70.1.2', 'cf-connecting-ip': '203.0.113.186' }, NGINX), '203.0.113.186');
    assert.equal(clientIp({ 'x-forwarded-for': '1.2.3.4, 203.0.113.186, 2a06:98c0::5', 'cf-connecting-ip': '2001:db8::7' }, NGINX), '2001:db8::7');
    assert.equal(clientIp({ 'x-real-ip': '104.17.3.4', 'cf-connecting-ip': '203.0.113.186' }, NGINX), '203.0.113.186');
    // WARP (sieć Cloudflare dla zwykłych użytkowników) to klient, a nie serwer pośredni.
    assert.equal(clientIp({ 'x-forwarded-for': '104.28.5.5', 'cf-connecting-ip': '6.6.6.6' }, NGINX), '104.28.5.5');
});

test('połączenie prosto z internetu: nagłówki się nie liczą', () => {
    assert.equal(clientIp({ 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '1.2.3.4', 'cf-connecting-ip': '1.2.3.4' }, '203.0.113.186'), '203.0.113.186');
});

test('sieć lokalna i brak nagłówków', () => {
    assert.equal(clientIp({}, NGINX), '127.0.0.1');
    assert.equal(clientIp({}, '::1'), '::1');
    assert.equal(clientIp({ 'x-forwarded-for': '192.168.1.20' }, NGINX), '192.168.1.20');
    assert.equal(clientIp({ 'x-forwarded-for': '203.0.113.186, 10.0.0.4' }, NGINX), '203.0.113.186');
    assert.equal(clientIp({}, undefined), null);
});

test('port i nawiasy przy adresie', () => {
    assert.equal(clientIp({ 'x-forwarded-for': '203.0.113.186:51234' }, NGINX), '203.0.113.186');
    assert.equal(clientIp({ 'x-forwarded-for': '[2001:db8::7]:443' }, NGINX), '2001:db8::7');
});
