import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contactMail, mailText, newAccountMail } from './mail-templates';

/** Pary [adres linku, tekst linku]. */
const links = (html: string) => [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(m => [m[1], m[2]]);

test('adresy w treści dostają własny link, a kropka po nich zostaje w tekście', () => {
    const html = mailText('Pisz na jan@firma.pl. Strona: https://a.example.org/x?y=1&z=2, stara (www.firma-jan.pl) i sklep.eu!');
    assert.deepEqual(links(html), [
        ['mailto:jan@firma.pl', 'jan@firma.pl'],
        ['https://a.example.org/x?y=1&amp;z=2', 'https://a.example.org/x?y=1&amp;z=2'],
        ['https://www.firma-jan.pl', 'www.firma-jan.pl'],
        ['https://sklep.eu', 'sklep.eu']
    ]);
    assert.equal(html.replace(/<[^>]+>/g, ''), 'Pisz na jan@firma.pl. Strona: https://a.example.org/x?y=1&amp;z=2, stara (www.firma-jan.pl) i sklep.eu!');
});

test('zwykły tekst zostaje bez linków', () => {
    for (const text of ['Dzień dobry.Zależy mi na cenie', 'wersja 1.2.3 za 1500.00 zł', '79.185.29.1', '', 'np.plan', 'ala@kot']) assert.deepEqual(links(mailText(text)), [], text);
    assert.equal(mailText(null), '');
});

test('treść od obcych nie wstrzyknie HTML', () => {
    const html = mailText('<img src=x onerror=alert(1)> https://a.pl/"onmouseover="alert(1) javascript:alert(1) x@y.pl"><script>');
    assert.doesNotMatch(html, /<(?!\/?a[ >])/);
    for (const [href] of links(html)) assert.match(href, /^(https?:\/\/|mailto:)/);
    assert.doesNotMatch(html.replace(/ style="[^"]*"/g, '').replace(/ href="[^"]*"/g, ''), /<a [^>]/);
});

test('bardzo długi tekst nie zajmuje serwera', () => {
    const start = performance.now();
    for (const piece of ['a', 'a.', 'a@', ')', 'a-', 'www.', '@a.']) mailText(`https://${piece.repeat(100_000)} ${piece.repeat(100_000)}x`);
    assert.ok(performance.now() - start < 5000);
});

test('w danych do logowania adres nie zostaje do przerobienia przez Gmaila', () => {
    const html = newAccountMail('jan@example.org', 'jan', 'Haslo123', 'skrzynka').html;
    assert.match(html, /<a href="mailto:jan@example\.org" style="color: inherit[^"]*">jan@example\.org<\/a>/);
    assert.match(contactMail({ name: 'Jan', email: 'jan@example.org', subject: 'firma.pl', message: 'x\ny' }).html, /x<br>y/);
});
