import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replyDraft, replySubject } from './reply';
import { textMailHtml } from './mail-templates';

test('temat z Re:, bez podwajania', () => {
    assert.equal(replySubject('Wycena strony'), 'Re: Wycena strony');
    assert.equal(replySubject('RE: Wycena strony'), 'RE: Wycena strony');
    assert.equal(replySubject('Odp: Wycena'), 'Odp: Wycena');
    assert.equal(replySubject('Rekrutacja'), 'Re: Rekrutacja');
    assert.equal(replySubject('  a\n b '), 'Re: a b');
    assert.equal(replySubject(''), 'Re: Twoja wiadomość');
    assert.equal(replySubject(null), 'Re: Twoja wiadomość');
    assert.equal(replySubject('x'.repeat(255)).length, 255);
});

test('szkic: miejsce na odpowiedź, cytat, adres na końcu', () => {
    const draft = replyDraft({ name: 'Jan', email: 'Jan@Firma.pl', subject: '', message: 'Dzień dobry,\r\n\r\nile kosztuje strona?' }, '14 lutego 2026 14:05');
    assert.equal(draft.to, 'jan@firma.pl');
    assert.equal(
        draft.body,
        '\n\n\n14 lutego 2026 14:05, Jan:\n> Dzień dobry,\n>\n> ile kosztuje strona?\n\nProsimy odpowiadać na adres kontakt@wojtoteka.ovh'
    );
    assert.equal(replyDraft({ name: null, email: 'a@b.pl', subject: null, message: null }, 'x').body, '\n\n\nProsimy odpowiadać na adres kontakt@wojtoteka.ovh');
});

test('zwykły tekst na HTML: cytat w ramce, reszta bezpieczna', () => {
    const html = textMailHtml('Cześć <b>,\n\n14 lutego, Jan:\n> a & b\n>\n> c\n\nKoniec');
    assert.match(html, /Cześć &lt;b&gt;,<br><br>14 lutego, Jan:/);
    assert.match(html, /<blockquote[^>]*>a &amp; b<br><br>c<\/blockquote>/);
    assert.match(html, /<\/blockquote><br>Koniec/);
    assert.doesNotMatch(textMailHtml('bez cytatu\n2 > 1'), /blockquote/);
});
