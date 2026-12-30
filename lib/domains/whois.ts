import net from 'node:net';
import { describeError } from '@/lib/errors';
import { addYears, parseDay, warsawDay } from './rules';

// Data wygaśnięcia domeny prosto z rejestru, bez kluczy API.
//
// 1. RDAP (następca WHOIS, zwykły JSON po HTTPS). Adres serwera dla danej końcówki
//    podaje oficjalna lista IANA, więc .pl, .ovh, .com i reszta działają bez dopisywania ich w kodzie.
// 2. Gdy RDAP nie ma, nie odpowiada albo nie podaje daty: klasyczny WHOIS na porcie 43.
//
// Część rejestrów (np. .eu i .de) nie ujawnia daty wygaśnięcia nikomu. Wtedy wynik to „no-date”
// i datę trzeba wpisać ręcznie.

export type LookupResult =
    | { status: 'ok'; expiresOn: string; registrar: string | null }
    /** Rejestr sam dopisał rok na próbę: data w `expiresOn` to ta sprzed dopisania. */
    | { status: 'auto-renew'; expiresOn: string; registrar: string | null }
    | { status: 'no-date'; registrar: string | null }
    | { status: 'not-found' }
    | { status: 'error'; message: string };

/** Wyjście do sieci. W testach podstawiane, na serwerze zawsze `network`. */
export interface Transport {
    json(url: string): Promise<{ status: number; body: unknown }>;
    whois(server: string, query: string): Promise<string>;
}

const TIMEOUT_MS = 10_000;
const MAX_WHOIS_BYTES = 64 * 1024;

export const network: Transport = {
    async json(url) {
        const response = await fetch(url, { headers: { Accept: 'application/rdap+json, application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        return { status: response.status, body: response.ok ? await response.json() : null };
    },
    whois(server, query) {
        return new Promise((resolve, reject) => {
            let text = '';
            const socket = net.connect({ host: server, port: 43 }, () => socket.write(`${query}\r\n`));
            const timer = setTimeout(() => socket.destroy(new Error('przekroczony czas odpowiedzi')), TIMEOUT_MS);
            socket.setEncoding('utf8');
            socket.on('data', chunk => {
                text += chunk;
                if (text.length > MAX_WHOIS_BYTES) socket.destroy();
            });
            socket.on('error', reject);
            socket.on('close', () => {
                clearTimeout(timer);
                resolve(text);
            });
        });
    }
};

/** Dzień z daty rejestru. Pełny znacznik czasu ze strefą przeliczamy na czas polski. */
function registryDay(value: string): string | null {
    const text = value.trim();
    if (/T.*(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
        const ms = Date.parse(text);
        if (!Number.isNaN(ms)) return warsawDay(ms);
    }
    return parseDay(text);
}

function withDate(expiresOn: string, registrar: string | null, autoRenew: boolean): LookupResult {
    // .com, .ovh i podobne: w dniu wygaśnięcia rejestr sam dopisuje rok, a sprzedawca ma do 45 dni
    // na wycofanie się. Dopiero po tym czasie wiadomo, że domena jest naprawdę przedłużona.
    return autoRenew ? { status: 'auto-renew', expiresOn: addYears(expiresOn, -1), registrar } : { status: 'ok', expiresOn, registrar };
}

// ---------- RDAP ----------

const BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';
const BOOTSTRAP_MS = 24 * 60 * 60 * 1000;
let bootstrap: { at: number; servers: Map<string, string> } | null = null;

/** Lista IANA: końcówka -> adres RDAP. Pobierana najwyżej raz na dobę; gdy IANA milczy, zostaje poprzednia. */
async function rdapServer(tld: string, transport: Transport): Promise<string | null> {
    if (!bootstrap || Date.now() - bootstrap.at > BOOTSTRAP_MS) {
        try {
            const { body } = await transport.json(BOOTSTRAP_URL);
            const servers = new Map<string, string>();
            for (const [tlds, urls] of (body as { services: [string[], string[]][] }).services) {
                const url = urls.find(u => u.startsWith('https://'));
                if (url) for (const name of tlds) servers.set(name.toLowerCase(), url.endsWith('/') ? url : `${url}/`);
            }
            bootstrap = { at: Date.now(), servers };
        } catch (error) {
            console.warn('[DOMENY] Lista serwerów RDAP z IANA niedostępna:', describeError(error));
        }
    }
    return bootstrap?.servers.get(tld) ?? null;
}

/** Do testów: zapomnij pobraną listę serwerów. */
export function resetBootstrap(): void {
    bootstrap = null;
}

interface RdapDomain {
    events?: { eventAction?: string; eventDate?: string }[];
    status?: string[];
    entities?: { roles?: string[]; vcardArray?: [string, [string, unknown, string, unknown][]] }[];
}

export function parseRdap(body: unknown): LookupResult {
    const data = (body ?? {}) as RdapDomain;
    const registrarCard = data.entities?.find(e => e.roles?.includes('registrar'))?.vcardArray?.[1];
    const name = registrarCard?.find(field => field[0] === 'fn')?.[3];
    const registrar = typeof name === 'string' && name.trim() ? name.trim().slice(0, 255) : null;
    const event = data.events?.find(e => e.eventAction?.toLowerCase() === 'expiration');
    const day = event?.eventDate ? registryDay(event.eventDate) : null;
    if (!day) return { status: 'no-date', registrar };
    return withDate(day, registrar, !!data.status?.some(s => s.toLowerCase().replace(/\s/g, '') === 'autorenewperiod'));
}

// ---------- WHOIS ----------

// Od najpewniejszej. „renewal date” to .pl; „option expiration date” z .pl dotyczy opcji, a nie
// domeny, dlatego etykieta musi stać na początku wiersza.
const EXPIRY_LABELS = [
    'registry expiry date',
    'renewal date',
    'registrar registration expiration date',
    'domain expiration date',
    '(?:expiration|expiry|expire) (?:date|time)',
    'expires(?: on)?',
    'expire(?:-date)?',
    'paid-till',
    'valid until',
    'validity'
].map(label => new RegExp(`^[ \\t]*${label}[ \\t.]*:[ \\t]*(\\S.*)$`, 'im'));

const NOT_FOUND = /no match|not found|no information available|no entries found|no data found|no object found|nothing found|status:\s*(?:free|available)/i;

export function parseWhois(text: string): LookupResult {
    const registrar = /^[ \t]*registrar(?: name)?[ \t.]*:[ \t]*(?:\r?\n[ \t]*)?(\S.*)$/im.exec(text)?.[1].replace(/^name:\s*/i, '').trim().slice(0, 255) || null;
    for (const label of EXPIRY_LABELS) {
        const value = label.exec(text)?.[1];
        const day = value ? registryDay(value) : null;
        if (day) return withDate(day, registrar, /^[ \t]*(?:domain )?status:.*autoRenewPeriod/im.test(text));
    }
    if (!text.trim()) return { status: 'error', message: 'pusta odpowiedź WHOIS' };
    return NOT_FOUND.test(text) ? { status: 'not-found' } : { status: 'no-date', registrar };
}

// .pl na stałe, żeby najczęstsza końcówka nie zależała od serwera IANA.
const whoisServers = new Map([['pl', 'whois.dns.pl']]);

async function whoisServer(tld: string, transport: Transport): Promise<string | null> {
    const known = whoisServers.get(tld);
    if (known) return known;
    const server = /^whois:[ \t]*([a-z0-9.-]+)/im.exec(await transport.whois('whois.iana.org', tld))?.[1] ?? null;
    if (server) whoisServers.set(tld, server);
    return server;
}

async function askWhois(domain: string, tld: string, transport: Transport): Promise<LookupResult> {
    const server = await whoisServer(tld, transport);
    if (!server) return { status: 'error', message: `rejestr .${tld} nie ma serwera WHOIS` };
    // Verisign (.com, .net) bez słowa „domain” szuka też serwerów nazw o podobnej nazwie.
    return parseWhois(await transport.whois(server, server.endsWith('verisign-grs.com') ? `domain ${domain}` : domain));
}

// ---------- Całość ----------

export async function lookupDomain(domain: string, transport: Transport = network): Promise<LookupResult> {
    const tld = domain.slice(domain.lastIndexOf('.') + 1);
    let rdap: LookupResult | null = null;
    let rdapError = '';
    try {
        const server = await rdapServer(tld, transport);
        if (server) {
            const { status, body } = await transport.json(`${server}domain/${domain}`);
            if (status === 200) rdap = parseRdap(body);
            else if (status === 404) rdap = { status: 'not-found' };
            else rdapError = `rejestr odpowiedział kodem ${status}`;
        }
    } catch (error) {
        rdapError = describeError(error);
    }
    if (rdap?.status === 'ok' || rdap?.status === 'auto-renew') return rdap;

    try {
        const whois = await askWhois(domain, tld, transport);
        // WHOIS bez daty albo z błędem nie przesłania pewniejszej odpowiedzi z RDAP.
        if (!rdap || whois.status === 'ok' || whois.status === 'auto-renew') return whois;
    } catch (error) {
        if (!rdap) return { status: 'error', message: rdapError || describeError(error) };
    }
    return rdap;
}
