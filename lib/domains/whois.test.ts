import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { lookupDomain, parseRdap, parseWhois, resetBootstrap, type Transport } from './whois';

const PL = `
DOMAIN NAME:           klient.pl
registrant type:       organization
nameservers:           dns1.example.net.
                       dns2.example.net.
created:               2019.03.12 13:00:00
last modified:         2026.02.20 10:29:09
renewal date:          2027.03.12 13:00:00

option created:        2025.01.01 10:00:00
option expiration date:       2028.01.01 10:00:00

dnssec:                Unsigned

REGISTRAR:
OVH SAS
2 Rue Kellermann
`;

const GTLD = `   Domain Name: WOJTOTEKA.OVH
   Registry Expiry Date: 2027-09-14T22:30:00Z
   Registrar: OVH sas
   Domain Status: clientTransferProhibited https://icann.org/epp#clientTransferProhibited
`;

const rdapBody = (date: string | null, status = ['active']) => ({
    objectClassName: 'domain',
    status,
    events: [
        { eventAction: 'registration', eventDate: '2019-03-12T12:00:00Z' },
        { eventAction: 'registrar expiration', eventDate: '2031-01-01T00:00:00Z' },
        ...(date ? [{ eventAction: 'expiration', eventDate: date }] : [])
    ],
    entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'OVH sas']]] }]
});

const IANA = { services: [[['pl'], ['https://rdap.dns.pl']], [['com', 'net'], ['http://stare/', 'https://rdap.example/v1/']]] };

function transport(rdap: (url: string) => { status: number; body: unknown }, whois: Record<string, string> = {}): Transport & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        async json(url) {
            asked.push(url);
            return url.includes('data.iana.org') ? { status: 200, body: IANA } : rdap(url);
        },
        async whois(server, query) {
            asked.push(`${server} ${query}`);
            if (!(server in whois)) throw new Error('odmowa połączenia');
            return whois[server];
        }
    };
}

beforeEach(resetBootstrap);

test('WHOIS .pl: data odnowienia, a nie data opcji, i rejestrator z wiersza niżej', () => {
    assert.deepEqual(parseWhois(PL), { status: 'ok', expiresOn: '2027-03-12', registrar: 'OVH SAS' });
    assert.deepEqual(parseWhois(PL.replace(/\n/g, '\r\n')), { status: 'ok', expiresOn: '2027-03-12', registrar: 'OVH SAS' });
    assert.deepEqual(parseWhois('No information available about domain name nie-ma.pl in the Registry NASK database.'), { status: 'not-found' });
});

test('WHOIS innych końcówek: godzina UTC przeliczona na polski dzień, brak daty to nie błąd', () => {
    assert.deepEqual(parseWhois(GTLD), { status: 'ok', expiresOn: '2027-09-15', registrar: 'OVH sas' });
    assert.deepEqual(parseWhois('expires:            14.09.2027\n'), { status: 'ok', expiresOn: '2027-09-14', registrar: null });
    assert.deepEqual(parseWhois('Domain: klient.eu\nRegistrar:\n        Name: OVH\n'), { status: 'no-date', registrar: 'OVH' });
    assert.equal(parseWhois('  ').status, 'error');
});

test('RDAP: bierze wygaśnięcie z rejestru, nie datę sprzedawcy', () => {
    assert.deepEqual(parseRdap(rdapBody('2027-03-12T12:00:00Z')), { status: 'ok', expiresOn: '2027-03-12', registrar: 'OVH sas' });
    assert.deepEqual(parseRdap(rdapBody(null)), { status: 'no-date', registrar: 'OVH sas' });
    assert.deepEqual(parseRdap({}), { status: 'no-date', registrar: null });
});

test('rok dopisany przez rejestr na próbę nie udaje przedłużenia', () => {
    const expected = { status: 'auto-renew', expiresOn: '2027-01-05', registrar: 'OVH sas' };
    assert.deepEqual(parseRdap(rdapBody('2028-01-05T12:00:00Z', ['active', 'auto renew period'])), expected);
    assert.equal(parseWhois(`${GTLD}   Domain Status: autoRenewPeriod https://icann.org/epp#autoRenewPeriod\n`).status, 'auto-renew');
});

test('lookup: RDAP wystarcza, a listę IANA pobiera raz', async () => {
    const t = transport(() => ({ status: 200, body: rdapBody('2027-03-12T12:00:00Z') }));
    assert.equal((await lookupDomain('klient.pl', t)).status, 'ok');
    await lookupDomain('klient.com', t);
    assert.deepEqual(t.asked, ['https://data.iana.org/rdap/dns.json', 'https://rdap.dns.pl/domain/klient.pl', 'https://rdap.example/v1/domain/klient.com']);
});

test('lookup: awaria, 404 albo brak daty w RDAP przechodzi na WHOIS', async () => {
    for (const reply of [{ status: 503, body: null }, { status: 404, body: null }, { status: 200, body: rdapBody(null) }]) {
        const result = await lookupDomain('klient.pl', transport(() => reply, { 'whois.dns.pl': PL }));
        assert.deepEqual(result, { status: 'ok', expiresOn: '2027-03-12', registrar: 'OVH SAS' });
    }
});

test('lookup: końcówka spoza listy RDAP znajduje serwer WHOIS przez IANA', async () => {
    const t = transport(() => ({ status: 500, body: null }), { 'whois.iana.org': 'domain:  EU\nwhois:        whois.eu\n', 'whois.eu': 'Domain: klient.eu\n' });
    assert.deepEqual(await lookupDomain('klient.eu', t), { status: 'no-date', registrar: null });
    assert.deepEqual(t.asked.slice(1), ['whois.iana.org eu', 'whois.eu klient.eu']);
});

test('lookup: obie drogi zawodzą, więc wynik to błąd albo to, co wiadomo z RDAP', async () => {
    assert.deepEqual(await lookupDomain('klient.pl', transport(() => ({ status: 503, body: null }))), { status: 'error', message: 'rejestr odpowiedział kodem 503' });
    assert.deepEqual(await lookupDomain('klient.pl', transport(() => ({ status: 404, body: null }))), { status: 'not-found' });
});
