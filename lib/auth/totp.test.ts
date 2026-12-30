import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base32Decode, base32Encode, cleanCode, codeFor, currentStep, matchStep, newBackupCode, newSecret, otpauthUri } from './totp';

// Sekret i wyniki z RFC 6238 (dodatek B, SHA-1), ostatnie 6 z 8 cyfr.
const SECRET = base32Encode(Buffer.from('12345678901234567890'));

test('base32 w obie strony', () => {
    assert.equal(SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    assert.equal(base32Decode(SECRET).toString(), '12345678901234567890');
    for (const text of ['', 'f', 'fo', 'foo', 'foob', 'fooba']) assert.equal(base32Decode(base32Encode(Buffer.from(text))).toString(), text);
    assert.throws(() => base32Decode('ABC1'));
});

test('kody zgodne z RFC 6238', () => {
    const cases: [number, string][] = [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']];
    for (const [seconds, code] of cases) assert.equal(codeFor(SECRET, currentStep(seconds * 1000)), code);
});

test('okno ±30 s i jednorazowość', () => {
    const now = 1234567890 * 1000;
    const step = currentStep(now);
    assert.equal(matchStep(SECRET, '005924', null, now), step);
    assert.equal(matchStep(SECRET, '005924', null, now + 30_000), step);
    assert.equal(matchStep(SECRET, '005924', null, now - 30_000), step);
    assert.equal(matchStep(SECRET, '005924', null, now + 60_000), null);
    assert.equal(matchStep(SECRET, '005924', step, now), null, 'ten sam kod drugi raz');
    assert.equal(matchStep(SECRET, '005924', step - 1, now), step);
    for (const bad of ['', '5924', '0059240', '005925', 'ABCDEF']) assert.equal(matchStep(SECRET, bad, null, now), null, bad);
});

test('nowy sekret, kody zapasowe i adres do QR', () => {
    assert.match(newSecret(), /^[A-Z2-7]{32}$/);
    assert.notEqual(newSecret(), newSecret());
    assert.match(newBackupCode(), /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/);
    assert.equal(cleanCode(' abcde-fghjk '), 'ABCDEFGHJK');
    assert.equal(cleanCode('123 456'), '123456');
    assert.equal(
        otpauthUri('ABC', 'jan@firma.pl'),
        'otpauth://totp/Wojtoteka:jan%40firma.pl?secret=ABC&issuer=Wojtoteka'
    );
});
