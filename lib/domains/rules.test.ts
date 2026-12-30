import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addYears,
    applyRegistry,
    clientInput,
    contactLinks,
    daysBetween,
    domainInput,
    domainState,
    expiryText,
    isDay,
    normalizeDomain,
    parseDay,
    parseNotes,
    parsePrice,
    parseThresholds,
    paymentState,
    reminderStage,
    splitDomains,
    suggestPaidUntil,
    warsawDay,
    warsawHour
} from './rules';

test('daty: różnica dni nie gubi się przy zmianie czasu, a lata przy 29 lutego', () => {
    assert.equal(daysBetween('2027-03-01', '2027-04-01'), 31);
    assert.equal(daysBetween('2027-10-01', '2027-11-01'), 31);
    assert.equal(daysBetween('2027-01-10', '2027-01-07'), -3);
    assert.equal(addYears('2027-03-12', 1), '2028-03-12');
    assert.equal(addYears('2028-02-29', 1), '2029-02-28');
    assert.equal(addYears('2028-02-29', 4), '2032-02-29');
    assert.equal(isDay('2027-02-30'), false);
    assert.equal(isDay('2027-2-3'), false);
});

test('„dziś” liczy się po polsku, także tuż po północy i w czasie letnim', () => {
    assert.equal(warsawDay(Date.parse('2026-12-30T23:30:00Z')), '2026-12-31');
    assert.equal(warsawDay(Date.parse('2026-07-01T21:59:00Z')), '2026-07-01');
    assert.equal(warsawDay(Date.parse('2026-07-01T22:00:00Z')), '2026-07-02');
    assert.equal(warsawHour(Date.parse('2026-07-01T22:00:00Z')), 0);
    assert.equal(warsawHour(Date.parse('2026-12-30T07:00:00Z')), 8);
});

test('parseDay czyta zapisy z rejestrów i z notatnika', () => {
    for (const text of ['2027-03-12', '2027.03.12 14:00:00', '12.03.2027', '12/3/2027', '12.03.27', '12-Mar-2027', '12 marca 2027', '20270312'])
        assert.equal(parseDay(text), '2027-03-12', text);
    for (const text of ['', 'jutro', '31.02.2027', '600100200', '12 foo 2027', '120']) assert.equal(parseDay(text), null, text);
});

test('stan i opis domeny', () => {
    const today = '2027-01-10';
    assert.equal(domainState(null, today), 'unknown');
    assert.equal(domainState('2027-01-09', today), 'expired');
    assert.equal(domainState('2027-01-10', today), 'urgent');
    assert.equal(domainState('2027-01-24', today), 'urgent');
    assert.equal(domainState('2027-02-09', today), 'soon');
    assert.equal(domainState('2027-02-10', today), 'ok');
    assert.deepEqual([14, 1, 0, -1, -5].map(expiryText), ['wygasa za 14 dni', 'wygasa jutro', 'wygasa dziś', 'wygasła wczoraj', 'wygasła 5 dni temu']);
});

test('próg przypomnienia nie przepada, gdy serwer nie działał w danym dniu', () => {
    const days = [30, 14, 0];
    assert.deepEqual([31, 30, 20, 14, 13, 1, 0, -4].map(d => reminderStage(days, d)), [null, 30, 30, 14, 14, 14, 0, 0]);
    assert.deepEqual(parseThresholds('0, 14 30;14'), [30, 14, 0]);
    for (const bad of ['', '-1', '400', 'tydzień', '1.5']) assert.equal(parseThresholds(bad), null, bad);
});

test('rejestr: brak daty i data z rejestru idą za rejestrem', () => {
    const today = '2027-01-10';
    assert.deepEqual(applyRegistry({ expires_on: null, date_source: 'manual', registry_expires_on: null }, '2027-05-01', today), {
        expires_on: '2027-05-01', date_source: 'whois', outcome: 'first'
    });
    const follow = { expires_on: '2027-01-20', date_source: 'whois', registry_expires_on: '2027-01-20' } as const;
    assert.deepEqual(applyRegistry(follow, '2028-01-20', today), { expires_on: '2028-01-20', date_source: 'whois', outcome: 'renewed' });
    // Dzień różnicy między RDAP a WHOIS to nie przedłużenie.
    assert.equal(applyRegistry(follow, '2027-01-21', today).outcome, 'same');
    assert.equal(applyRegistry(follow, '2027-01-21', today).expires_on, '2027-01-20');
    assert.equal(applyRegistry(follow, '2026-11-01', today).outcome, 'changed');
});

test('rejestr: data wpisana ręcznie zostaje, dopóki domena nie zostanie przedłużona', () => {
    const today = '2027-01-10';
    const manual = { expires_on: '2027-06-01', date_source: 'manual', registry_expires_on: null } as const;
    // Domena opłacona na kilka lat, a klient rozlicza się co rok.
    assert.deepEqual(applyRegistry(manual, '2029-06-01', today), { expires_on: '2027-06-01', date_source: 'manual', outcome: 'same' });
    assert.deepEqual(applyRegistry({ ...manual, registry_expires_on: '2027-06-01' }, '2028-06-01', today), {
        expires_on: '2028-06-01', date_source: 'whois', outcome: 'renewed'
    });
    // „+1 rok” kliknięte, zanim domenę przedłużono w rejestrze: starsza data z rejestru nic nie cofa...
    const ahead = { expires_on: '2028-06-01', date_source: 'manual', registry_expires_on: '2027-06-01' } as const;
    assert.deepEqual(applyRegistry(ahead, '2027-06-01', today), { expires_on: '2028-06-01', date_source: 'manual', outcome: 'same' });
    // ...a gdy rejestr ją dogoni, potwierdza przedłużenie i panel znów za nim idzie.
    assert.deepEqual(applyRegistry(ahead, '2028-06-01', today), { expires_on: '2028-06-01', date_source: 'whois', outcome: 'renewed' });
    // „+2 lata” w panelu, a rok w rejestrze: przedłużenie jest, data z panelu zostaje.
    assert.deepEqual(applyRegistry({ ...ahead, expires_on: '2029-06-01' }, '2028-06-01', today), {
        expires_on: '2029-06-01', date_source: 'manual', outcome: 'renewed'
    });
});

test('rejestr: wpisana data minęła bez reakcji, więc decyduje rejestr', () => {
    const today = '2027-01-10';
    const missed = { expires_on: '2027-01-05', date_source: 'manual', registry_expires_on: '2028-01-05' } as const;
    assert.deepEqual(applyRegistry(missed, '2028-01-05', today), { expires_on: '2028-01-05', date_source: 'whois', outcome: 'renewed' });
    // W dniu wygaśnięcia jeszcze nie, a wygasła także w rejestrze zostaje wygasła.
    assert.equal(applyRegistry({ ...missed, expires_on: today }, '2028-01-05', today).outcome, 'same');
    assert.equal(applyRegistry({ ...missed, registry_expires_on: null }, '2027-01-08', today).expires_on, '2027-01-05');
});

test('nazwa domeny: adres, www i polskie znaki', () => {
    assert.equal(normalizeDomain(' https://www.Klient.PL/kontakt?x=1 '), 'klient.pl');
    assert.equal(normalizeDomain('żółw.pl'), 'xn--w-uga1v8h.pl');
    assert.equal(normalizeDomain('wojtoteka.ovh'), 'wojtoteka.ovh');
    for (const bad of ['', 'klient', '1.2.3.4', 'jan@klient.pl', 'a b.pl', '-x.pl', 'x..pl', 5]) assert.equal(normalizeDomain(bad), null, String(bad));
    assert.deepEqual(splitDomains('klient.pl, klient.eu  www.klient.pl'), ['klient.pl', 'klient.eu']);
    assert.equal(splitDomains('klient.pl, bzdura'), null);
    assert.equal(splitDomains(' , '), null);
});

test('formularz: ceny, kontakt i termin', () => {
    assert.deepEqual(['120', '99,50', '1 200 zł', '', null].map(parsePrice), [120, 99.5, 1200, null, null]);
    for (const bad of ['sto', '-5', '1,999', '600100200']) assert.equal(parsePrice(bad), undefined, bad);
    assert.equal(clientInput({ email: 'jan@' }).ok, false);
    assert.equal(clientInput({ phone: 'abc' }).ok, false);
    assert.deepEqual(clientInput({ name: ' Jan  Kowalski ', phone: '+48 600 100 200', channel: 'whatsapp' }), {
        ok: true, value: { name: 'Jan Kowalski', email: '', phone: '+48 600 100 200', channel: 'whatsapp' }
    });
    assert.deepEqual(clientInput({ channel: 'toString' }), { ok: true, value: { name: '', email: '', phone: '', channel: '' } });
    assert.equal(domainInput({ price: '120' }).ok, true);
    assert.equal(domainInput({ whois_enabled: false }).ok, false);
    assert.equal(domainInput({ whois_enabled: false, expires_on: '2027-03-12' }).ok, true);
    assert.equal(domainInput({ expires_on: '2027-02-31' }).ok, false);
});

test('import z notatnika: domena - data - cena - kontakt - notatka', () => {
    const [full, short, two, odd, bad] = parseNotes(
        [
            'klient-jan.pl - 12.03.2027 - 120 zł - jan@klient.pl, 600 100 200 - kontakt whatsapp',
            'firma.pl - 1.05.27 - 99,50',
            'sklep.pl, sklep.eu – 2027-06-01 – 250 – +48 700-800-900 – hosting też u mnie',
            '* wojtoteka.ovh - nie wiem - brak - Pan Marek z targów',
            'to nie jest domena'
        ].join('\n\n')
    );
    assert.deepEqual(full.domains, ['klient-jan.pl']);
    assert.deepEqual(full.client, { name: '', email: 'jan@klient.pl', phone: '600 100 200', channel: 'whatsapp' });
    assert.deepEqual(full.fields, { service: '', price: 120, note: '', expires_on: '2027-03-12', whois_enabled: true });
    assert.deepEqual([short.fields.expires_on, short.fields.price], ['2027-05-01', 99.5]);
    assert.deepEqual(two.domains, ['sklep.pl', 'sklep.eu']);
    assert.deepEqual([two.client.phone, two.fields.price, two.fields.note], ['+48 700-800-900', 250, 'hosting też u mnie']);
    assert.deepEqual([odd.domains, odd.fields.expires_on, odd.fields.note], [['wojtoteka.ovh'], null, 'nie wiem. Pan Marek z targów']);
    assert.deepEqual(bad.domains, []);
    // Puste pole w środku nie zjada następnego.
    const [gap] = parseNotes('firma.pl -  - 99,50 - biuro@firma.pl -');
    assert.deepEqual([gap.fields.expires_on, gap.fields.price, gap.client.email, gap.fields.note], [null, 99.5, 'biuro@firma.pl', '']);
});

test('wpłaty: stan i podpowiedź, do kiedy opłacone', () => {
    const today = '2027-01-10';
    assert.equal(paymentState(null, '2027-06-01'), 'none');
    assert.equal(paymentState('2027-06-01', '2027-06-03'), 'paid');
    assert.equal(paymentState('2028-06-01', '2027-06-01'), 'paid');
    assert.equal(paymentState('2027-06-01', '2028-06-01'), 'due');
    // Domena przedłużona, klient dopłaca za ten rok.
    assert.equal(suggestPaidUntil('2026-12-01', '2027-12-01', today), '2027-12-01');
    assert.equal(suggestPaidUntil(null, '2027-12-01', today), '2027-12-01');
    // Termin blisko albo rok już opłacony: płaci za następny.
    assert.equal(suggestPaidUntil(null, '2027-01-20', today), '2028-01-20');
    assert.equal(suggestPaidUntil('2027-12-01', '2027-12-01', today), '2028-12-01');
    assert.equal(suggestPaidUntil(null, null, today), '2028-01-10');
});

test('wiadomość do klienta: gotowa treść i polski numer w WhatsAppie', () => {
    const domain = { name: 'klient.pl', price: 120, expires_on: '2027-03-12', email: 'jan@klient.pl', phone: '600 100-200' };
    const links = contactLinks(domain, '2027-03-01');
    assert.equal(links.phone, 'tel:600100200');
    assert.ok(links.whatsapp?.startsWith('https://wa.me/48600100200?text='));
    const text = decodeURIComponent(links.whatsapp!.split('text=')[1]).replace(/\u00a0/g, ' ');
    assert.equal(text, 'Dzień dobry, przypominam o odnowieniu domeny klient.pl. Termin mija 12 marca 2027. Koszt na kolejny rok to 120 zł.');
    assert.ok(decodeURIComponent(contactLinks(domain, '2027-03-13').mail!).includes('Termin minął 12 marca 2027.'));
    assert.deepEqual(contactLinks({ ...domain, email: '', phone: '' }, '2027-03-01'), { mail: null, phone: null, sms: null, whatsapp: null });
    assert.ok(links.sms?.startsWith('sms:600100200?body=Dzie%C5%84'));
    const [sms] = parseNotes('klient.pl - 600 100 200 - kontakt SMS');
    assert.deepEqual([sms.client.channel, sms.client.phone, sms.fields.note], ['sms', '600 100 200', '']);
});
