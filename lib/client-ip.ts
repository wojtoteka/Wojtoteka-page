import net from 'node:net';
import type { IncomingHttpHeaders } from 'node:http';

// Prawdziwy adres odwiedzającego.
//
// Nagłówki z adresem może wpisać sobie każdy, więc wierzymy tylko temu, co dopisał
// ostatni serwer przed nami. nginx dokleja adres, z którym naprawdę rozmawia, na KOŃCU
// X-Forwarded-For. Wszystko wcześniejsze przysłał klient i może tam być dowolna wartość:
// dawniej braliśmy pierwszy wpis, przez co limity i blokady dało się ominąć jednym nagłówkiem.
//
// Gdy ten ostatni adres należy do Cloudflare, prawdziwy klient jest w CF-Connecting-IP
// (Cloudflare zawsze go nadpisuje). Działa więc tak samo z Cloudflare i bez niego.

function blockList(ranges: string[]): net.BlockList {
    const list = new net.BlockList();
    for (const range of ranges) {
        const [address, prefix] = range.split('/');
        list.addSubnet(address, Number(prefix), net.isIPv6(address) ? 'ipv6' : 'ipv4');
    }
    return list;
}

const LOCAL = blockList(['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '::1/128', 'fc00::/7', 'fe80::/10']);

// https://www.cloudflare.com/ips/ (lista nie zmieniła się od lat). Adres spoza listy
// niczego nie psuje: liczy się wtedy sam adres Cloudflare.
const CLOUDFLARE = blockList([
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20',
    '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13',
    '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'
]);

/** Sam adres: bez spacji, portu, nawiasów i przedrostka ::ffff:. Coś, co nie jest adresem, to null. */
function parse(value: string | undefined): string | null {
    let text = (value ?? '').trim();
    const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(text);
    if (bracketed) text = bracketed[1];
    else if (/^[\d.]+:\d+$/.test(text)) text = text.slice(0, text.indexOf(':'));
    text = text.replace(/^::ffff:(?=\d+\.)/i, '');
    return net.isIP(text) ? text : null;
}

const within = (list: net.BlockList, address: string) => list.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4');

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value.join(',') : value);

export function clientIp(headers: IncomingHttpHeaders, peerAddress: string | undefined): string | null {
    const peer = parse(peerAddress);
    // Połączenie prosto z internetu, bez nginx po drodze: nagłówki pisał sam klient.
    let hop = peer && !within(LOCAL, peer) ? peer : null;

    if (!hop) {
        const chain = (single(headers['x-forwarded-for']) ?? '').split(',').map(parse);
        hop = chain.filter(address => address && !within(LOCAL, address)).pop() ?? parse(single(headers['x-real-ip'])) ?? chain.pop() ?? peer;
    }
    if (hop && within(CLOUDFLARE, hop)) return parse(single(headers['cf-connecting-ip'])) ?? hop;
    return hop;
}
