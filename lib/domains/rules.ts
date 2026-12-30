// Domeny klientów: reguły bez bazy i bez sieci. Korzysta z nich serwer i przeglądarka,
// więc nie ma tu żadnych importów z Node.js.
//
// Daty wygaśnięcia to zwykłe dni w postaci "RRRR-MM-DD", bez godziny i strefy.
// „Dziś” liczymy zawsze według czasu polskiego, niezależnie od strefy serwera.

/** Od tylu dni domena trafia do „kończą się” (żółty) i do „pilne” (pomarańczowy). */
export const SOON_DAYS = 30;
export const URGENT_DAYS = 14;

/** Rejestry podają godzinę w różnych strefach, więc dzień czy dwa różnicy to wciąż ta sama data. */
const SAME_DATE_DAYS = 2;

export const CHANNELS = {
    '': 'Bez wskazania',
    phone: 'Telefon',
    email: 'Email',
    sms: 'SMS',
    whatsapp: 'WhatsApp',
    messenger: 'Messenger'
} as const;
export type Channel = keyof typeof CHANNELS;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[+(\d][\d\s()+./-]{5,29}$/;

// ---------- Daty ----------

const DAY_MS = 86_400_000;

const dayToMs = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const msToDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Składa dzień i sprawdza, czy istnieje w kalendarzu (30 lutego odpada). */
function makeDay(year: number, month: number, day: number): string | null {
    if (year < 2000 || year > 2100) return null;
    const ms = Date.UTC(year, month - 1, day);
    const date = new Date(ms);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return msToDay(ms);
}

export function isDay(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    return makeDay(Number(value.slice(0, 4)), Number(value.slice(5, 7)), Number(value.slice(8, 10))) === value;
}

/** Dzień w Polsce dla podanej chwili (domyślnie teraz). */
export function warsawDay(ms: number = Date.now()): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

export function warsawHour(ms: number = Date.now()): number {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' }).format(new Date(ms)));
}

/** Ile dni jest od `from` do `to` (ujemne, gdy `to` już minęło). */
export function daysBetween(from: string, to: string): number {
    return Math.round((dayToMs(to) - dayToMs(from)) / DAY_MS);
}

/** Ten sam dzień za kilka lat. 29 lutego w roku zwykłym staje się 28 lutego. */
export function addYears(day: string, years: number): string {
    const year = Number(day.slice(0, 4)) + years;
    const month = Number(day.slice(5, 7));
    const date = Number(day.slice(8, 10));
    return makeDay(year, month, date) ?? makeDay(year, month, date - 1) ?? day;
}

// Początki nazw miesięcy po angielsku (WHOIS) i po polsku (notatnik).
const MONTHS: Record<string, number> = {
    jan: 1, sty: 1, feb: 2, lut: 2, mar: 3, apr: 4, kwi: 4, may: 5, maj: 5, jun: 6, cze: 6, jul: 7, lip: 7,
    aug: 8, sie: 8, sep: 9, wrz: 9, oct: 10, paź: 10, paz: 10, nov: 11, lis: 11, dec: 12, gru: 12
};

/** Czyta datę z początku tekstu: 2026-03-12, 2026.03.12, 12.03.2026, 12.03.26, 12-Mar-2026, 12 marca 2026, 20260312. */
export function parseDay(value: string): string | null {
    const text = value.trim();
    let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?!\d)/.exec(text);
    if (m) return makeDay(Number(m[1]), Number(m[2]), Number(m[3]));
    m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?!\d)/.exec(text);
    if (m) return makeDay(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
    m = /^(\d{1,2})[-. ]([a-zćęłńóśźż]{3,})[-., ]+(\d{4})(?!\d)/i.exec(text);
    if (m) {
        const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
        return month ? makeDay(Number(m[3]), month, Number(m[1])) : null;
    }
    m = /^(\d{4})(\d{2})(\d{2})(?!\d)/.exec(text);
    if (m) return makeDay(Number(m[1]), Number(m[2]), Number(m[3]));
    return null;
}

// ---------- Stan domeny ----------

export type DomainState = 'unknown' | 'expired' | 'urgent' | 'soon' | 'ok';

export function domainState(expiresOn: string | null, today: string): DomainState {
    if (!expiresOn) return 'unknown';
    const days = daysBetween(today, expiresOn);
    if (days < 0) return 'expired';
    if (days <= URGENT_DAYS) return 'urgent';
    return days <= SOON_DAYS ? 'soon' : 'ok';
}

const dni = (n: number) => `${n} ${n === 1 ? 'dzień' : 'dni'}`;

/** „wygasa za 14 dni”, „wygasa dziś”, „wygasła wczoraj”. */
export function expiryText(days: number): string {
    if (days === 0) return 'wygasa dziś';
    if (days === 1) return 'wygasa jutro';
    if (days === -1) return 'wygasła wczoraj';
    return days > 0 ? `wygasa za ${dni(days)}` : `wygasła ${dni(-days)} temu`;
}

/**
 * Próg przypomnienia, który obowiązuje przy tylu dniach do końca: najmniejszy z ustawionych,
 * który już minął. Przy progach 30, 14 i 0: 20 dni to próg 30, 14 dni to 14, a -3 dni to 0.
 * Dzięki temu przypomnienie nie przepada, gdy serwer akurat w tym dniu nie działał.
 */
export function reminderStage(thresholds: number[], days: number): number | null {
    const passed = thresholds.filter(t => days <= t);
    return passed.length ? Math.min(...passed) : null;
}

/** Progi z panelu: liczby od 0 do 365 bez powtórek, od największej. Tekst („30, 14, 0”) albo tablica. */
export function parseThresholds(value: unknown): number[] | null {
    const parts = Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[\s,;]+/);
    const days = parts.map(p => p.trim()).filter(Boolean);
    if (days.length === 0 || days.some(d => !/^\d{1,3}$/.test(d) || Number(d) > 365)) return null;
    const unique = [...new Set(days.map(Number))].sort((a, b) => b - a);
    return unique.length <= 10 ? unique : null;
}

// ---------- Data z rejestru (WHOIS) kontra data w panelu ----------

export interface RegistryState {
    expires_on: string | null;
    date_source: 'manual' | 'whois';
    registry_expires_on: string | null;
}

export interface RegistryDecision {
    /** Data i jej źródło po sprawdzeniu. */
    expires_on: string;
    date_source: 'manual' | 'whois';
    /** first: pierwsza data, renewed: rejestr widzi przedłużenie, changed: rejestr cofnął datę, same: bez zmian. */
    outcome: 'first' | 'renewed' | 'changed' | 'same';
}

/**
 * Co zrobić z datą, którą podał rejestr:
 * - brak daty w panelu: bierzemy datę z rejestru,
 * - data pochodzi z rejestru: idziemy za nim,
 * - data wpisana ręcznie: zostaje, dopóki rejestr nie pokaże przedłużenia (nowsza data niż
 *   przy poprzednim sprawdzeniu) albo dopóki wpisana data nie minie bez reakcji.
 *   Data z rejestru wcześniejsza niż wpisana nigdy jej nie cofa.
 */
export function applyRegistry(state: RegistryState, registryDate: string, today: string): RegistryDecision {
    const { expires_on: current, date_source: source, registry_expires_on: previous } = state;
    if (!current) return { expires_on: registryDate, date_source: 'whois', outcome: 'first' };

    const ahead = daysBetween(current, registryDate);
    const same = Math.abs(ahead) <= SAME_DATE_DAYS;

    if (source === 'whois') {
        if (same) return { expires_on: current, date_source: 'whois', outcome: 'same' };
        return { expires_on: registryDate, date_source: 'whois', outcome: ahead > 0 ? 'renewed' : 'changed' };
    }

    const registryMoved = !!previous && daysBetween(previous, registryDate) > SAME_DATE_DAYS;
    const missed = daysBetween(today, current) < 0 && daysBetween(today, registryDate) >= 0;
    if (same) return { expires_on: current, date_source: registryMoved ? 'whois' : 'manual', outcome: registryMoved ? 'renewed' : 'same' };
    if (ahead > 0 && (registryMoved || missed)) return { expires_on: registryDate, date_source: 'whois', outcome: 'renewed' };
    return { expires_on: current, date_source: 'manual', outcome: registryMoved ? 'renewed' : 'same' };
}

// ---------- Pola formularza ----------

/** Domena do postaci z rejestru: bez https://, www. i ścieżki, polskie znaki jako punycode. */
export function normalizeDomain(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const text = raw.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '').replace(/\.$/, '');
    if (!text || /[\s@:]/.test(text)) return null;
    let host: string;
    try {
        host = new URL(`http://${text}`).hostname;
    } catch {
        return null;
    }
    const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
    return host.length <= 253 && new RegExp(`^(?:${label}\\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]+)$`).test(host) ? host : null;
}

/** „120”, „120,50”, „1 200 zł” na liczbę. undefined = tekst, który nie jest kwotą. */
export function parsePrice(value: unknown): number | null | undefined {
    const text = String(value ?? '').toLowerCase().replace(/\s|zł|zl|pln/g, '').replace(',', '.');
    if (!text) return null;
    return /^\d{1,7}(?:\.\d{1,2})?$/.test(text) ? Number(text) : undefined;
}

/** Podpowiedzi do pola „Usługa”. Można wpisać cokolwiek innego. */
export const SERVICES = ['Domena', 'Domena + hosting', 'Hosting', 'Strona z opieką'];

/** Kontakt jest wspólny dla wszystkich domen klienta, cena i termin osobne dla każdej domeny. */
export interface ClientFields {
    name: string;
    email: string;
    phone: string;
    channel: Channel;
}

export interface DomainFields {
    /** Za co płaci klient, np. „Domena + hosting”. */
    service: string;
    price: number | null;
    note: string;
    expires_on: string | null;
    whois_enabled: boolean;
}

type Checked<T> = { ok: false; message: string } | { ok: true; value: T };

const line = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Jedna strona może mieć kilka domen: „klient.pl, klient.eu”. null = któraś nazwa jest błędna. */
export function splitDomains(raw: unknown): string[] | null {
    const parts = String(raw ?? '').split(/[\s,;+]+/).filter(Boolean);
    const domains = parts.map(normalizeDomain);
    if (domains.length === 0 || domains.length > 20 || domains.includes(null)) return null;
    return [...new Set(domains as string[])];
}

export function clientInput(body: unknown): Checked<ClientFields> {
    const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const email = line(raw.email, 255);
    if (email && !EMAIL.test(email)) return { ok: false, message: 'Adres email klienta wygląda na niepełny.' };
    const phone = line(raw.phone, 50);
    if (phone && !PHONE.test(phone)) return { ok: false, message: 'Numer telefonu ma niedozwolone znaki albo jest za krótki.' };
    const channel = typeof raw.channel === 'string' && Object.hasOwn(CHANNELS, raw.channel) ? (raw.channel as Channel) : '';
    return { ok: true, value: { name: line(raw.name, 255), email, phone, channel } };
}

export function domainInput(body: Record<string, unknown>): Checked<DomainFields> {
    const price = parsePrice(body.price);
    if (price === undefined) return { ok: false, message: 'Cena to liczba, np. 120 albo 99,50.' };
    const expires = body.expires_on || null;
    if (expires !== null && !isDay(expires)) return { ok: false, message: 'Podaj poprawną datę końca.' };
    const whois = body.whois_enabled !== false;
    if (!expires && !whois) return { ok: false, message: 'Wpisz datę końca albo włącz sprawdzanie w WHOIS.' };
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
    return { ok: true, value: { service: line(body.service, 100), price, note, expires_on: expires, whois_enabled: whois } };
}

// ---------- Import z notatnika ----------

export interface ImportRow {
    raw: string;
    /** Pusta lista = nie rozpoznano domeny, wiersz zostanie pominięty. */
    domains: string[];
    client: ClientFields;
    fields: DomainFields;
}

/**
 * Wiersze z notatnika: „domena - data - cena - kontakt - notatka”. Rozdziela je „ - ”, tabulator,
 * średnik albo |. Pierwsza jest domena (albo kilka po przecinku), resztę poznajemy po treści, więc
 * brakujące pole albo inna kolejność nie szkodzą. Czego nie da się rozpoznać, trafia do notatki.
 */
export function parseNotes(text: string): ImportRow[] {
    return text
        .split(/\r?\n/)
        .map(raw => raw.trim())
        .filter(Boolean)
        .slice(0, 300)
        .map(raw => {
            const [first, ...rest] = raw.split(/\s+[-–—]+(?=\s|$)|\s*[\t;|]\s*/);
            const client: ClientFields = { name: '', email: '', phone: '', channel: '' };
            const fields: DomainFields = { service: '', price: null, note: '', expires_on: null, whois_enabled: true };
            const domains = splitDomains(first.replace(/^[-–—•*\s]+|[-–—\s]+$/g, '')) ?? [];
            const notes: string[] = [];
            for (const part of rest.map(p => p.trim()).filter(p => p && !/^(brak|[-–—?])$/i.test(p))) {
                const day = fields.expires_on ? null : parseDay(part);
                if (day) {
                    fields.expires_on = day;
                    continue;
                }
                const price = fields.price === null ? parsePrice(part) : undefined;
                if (typeof price === 'number') {
                    fields.price = price;
                    continue;
                }
                let left = part;
                const take = (pattern: RegExp) => {
                    const found = pattern.exec(left)?.[0] ?? '';
                    if (found) left = left.replace(found, ' ');
                    return found.trim();
                };
                client.email ||= take(/[^\s@,;:()]+@[^\s@,;:()]+\.[^\s@,;:()]{2,}/);
                client.phone ||= take(/\+?\d(?:[\s-]?\d){8,12}(?!\d)/);
                if (/what?s\s?app/i.test(left)) client.channel = 'whatsapp';
                else if (/messenger/i.test(left)) client.channel = 'messenger';
                else if (/\bsms\b/i.test(left)) client.channel = 'sms';
                // „kontakt whatsapp” mówi już pole kontaktu, więc nie powtarzamy tego w notatce.
                left = left
                    .replace(/^\W*(?:(?:kontakt|telefon|tel|email|mail|przez|na|what?s\s?app|messenger|sms)(?![a-ząćęłńóśźż])\W*)+$/i, '')
                    .replace(/^[\s,.:/]+|[\s,:/]+$/g, '')
                    .replace(/\s+/g, ' ');
                if (left) notes.push(left);
            }
            fields.note = notes.join('. ').slice(0, 1000);
            return { raw, domains, client, fields };
        });
}

// ---------- Wpłaty ----------

/** Wpłata „do 12 marca” liczy się też dla terminu parę dni dalej: rejestr podaje swoją datę. */
const PAYMENT_SLACK_DAYS = 31;
/** Tyle dni przed terminem wpłata dotyczy już kolejnego roku. */
const NEXT_PERIOD_DAYS = 60;

const covers = (paidUntil: string, expiresOn: string) => daysBetween(paidUntil, expiresOn) <= PAYMENT_SLACK_DAYS;

/** none: wpłat nie odnotowano, due: termin przesunął się dalej niż ostatnia wpłata, paid: opłacone. */
export function paymentState(paidUntil: string | null, expiresOn: string | null): 'none' | 'due' | 'paid' {
    if (!paidUntil) return 'none';
    return !expiresOn || covers(paidUntil, expiresOn) ? 'paid' : 'due';
}

/**
 * Podpowiedź „opłacone do”. Domena już przedłużona i czeka na zapłatę: do jej terminu.
 * Termin blisko albo obecny rok opłacony: klient płaci za następny.
 */
export function suggestPaidUntil(paidUntil: string | null, expiresOn: string | null, today: string): string {
    if (!expiresOn) return addYears(today, 1);
    if (paidUntil && covers(paidUntil, expiresOn)) return addYears(paidUntil > expiresOn ? paidUntil : expiresOn, 1);
    return daysBetween(today, expiresOn) <= NEXT_PERIOD_DAYS ? addYears(expiresOn, 1) : expiresOn;
}

// ---------- Wyświetlanie ----------

const longDay = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const wholeMoney = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 });
const money = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });

/** „12 marca 2027” */
export function formatDay(day: string): string {
    return longDay.format(new Date(dayToMs(day)));
}

/** „120 zł”, „99,50 zł” */
export function formatPrice(value: number): string {
    return (Number.isInteger(value) ? wholeMoney : money).format(value);
}

// ---------- Wiadomość do klienta ----------

/** Linki z gotową treścią przypomnienia. Otwierają pocztę, SMS albo WhatsAppa, więc przed wysłaniem można ją zmienić. */
export function contactLinks(
    domain: { name: string; price: number | null; expires_on: string | null; email: string; phone: string },
    today: string
): { mail: string | null; phone: string | null; sms: string | null; whatsapp: string | null } {
    const cost = domain.price === null ? '' : ` Koszt na kolejny rok to ${formatPrice(domain.price)}.`;
    const term = domain.expires_on ? ` Termin ${daysBetween(today, domain.expires_on) < 0 ? 'minął' : 'mija'} ${formatDay(domain.expires_on)}.` : '';
    const text = encodeURIComponent(`Dzień dobry, ${term ? 'przypominam o odnowieniu' : 'piszę w sprawie'} domeny ${domain.name}.${term}${cost}`);
    const digits = domain.phone.replace(/\D/g, '');
    return {
        mail: domain.email ? `mailto:${domain.email}?subject=${encodeURIComponent(`Odnowienie domeny ${domain.name}`)}&body=${text}` : null,
        phone: digits ? `tel:${domain.phone.replace(/[^+\d]/g, '')}` : null,
        sms: digits ? `sms:${domain.phone.replace(/[^+\d]/g, '')}?body=${text}` : null,
        // Dziewięć cyfr to polski numer bez kierunkowego.
        whatsapp: digits ? `https://wa.me/${digits.length === 9 ? `48${digits}` : digits}?text=${text}` : null
    };
}
