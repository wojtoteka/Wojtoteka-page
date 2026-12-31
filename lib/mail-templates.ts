// Szablony maili w stylu strony: ciemne tło, kremowy tekst, żółte akcenty,
// etykiety w nawiasach jak [KONTAKT] i wielkie tytuły wersalikami.
//
// Klienty pocztowe nie wczytują fontów ze strony ani zewnętrznego CSS,
// więc wszystko jest w atrybutach style, a układ na tabelach.
// Tytuły to Arial Black (zamiast Archivo), a reszta zwykła czcionka bezszeryfowa.
// Czcionka maszynowa jest tylko w hasłach i kodach: bez Consolas komputer bierze
// Courier New, który na ciemnym tle jest za cienki do czytania.

import { CHANNELS, contactLinks, daysBetween, domainState, expiryText, formatDay, formatPrice, paymentState, type Channel, type DomainState } from '@/lib/domains/rules';

const C = {
    ink: '#0b0a09',
    card: '#141210',
    chalk: '#efe9df',
    text: '#d8d2c7',
    /** Jaśniejszy niż na stronie, bo w poczcie opisy są drobne. */
    ash: '#b8b2a7',
    volt: '#f4d33c',
    ember: '#ff5b1f',
    line: '#26231f',
    lineStrong: '#4f4b46'
};

const DISPLAY = "'Arial Black', 'Archivo Black', Impact, 'Helvetica Neue', Arial, sans-serif";
const FONT = "'Segoe UI', Roboto, 'Helvetica Neue', Helvetica, Arial, sans-serif";
/** Tylko hasła i kody: tu każdy znak musi się różnić (0 i O, l i 1). */
const MONO = "Consolas, Menlo, 'DejaVu Sans Mono', 'Liberation Mono', 'Courier New', monospace";

export interface MailTemplate {
    subject: string;
    html: string;
}

export function escapeHtml(value: unknown): string {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Adresy, które programy pocztowe same zamieniają na linki: strona, email albo sama domena.
 * Długości mają granice, bo treść pisze ktoś obcy: bez nich bardzo długi tekst zająłby serwer na długo.
 */
const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"']{1,2000}|(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,6}|(?<![\p{L}\d.-])(?:[\p{L}\d-]{1,63}\.){1,6}(?:pl|eu|com|net|org|info|ovh|dev|app|io|shop|store|online|site)(?![\p{L}\d-])/giu;

/**
 * Tekst do maila z adresami jako naszymi linkami. Zostawiony sam sobie adres Gmail
 * zamienia na własny, niebieski link, którego na ciemnym tle prawie nie widać.
 */
export function mailText(value: unknown, linkStyle = `color: ${C.volt}; text-decoration: underline;`): string {
    const text = String(value ?? '');
    let html = '';
    let end = 0;
    for (const match of text.matchAll(ADDRESS)) {
        const address = match[0].replace(/[.,;:!?)\]]+$/, '');
        const href = /^https?:/i.test(address) ? address : address.includes('@') && !/^www\./i.test(address) ? `mailto:${address}` : `https://${address}`;
        html += `${escapeHtml(text.slice(end, match.index))}<a href="${escapeHtml(href)}" style="${linkStyle}">${escapeHtml(address)}</a>`;
        end = match.index + address.length;
    }
    return html + escapeHtml(text.slice(end));
}

/** To samo, ale adres wygląda jak zwykły tekst obok: do danych, a nie do klikania. */
const plainText = (value: unknown) => mailText(value, 'color: inherit; text-decoration: none;');

export function formatMultilineText(value: unknown): string {
    return mailText(value).replace(/\n/g, '<br>');
}

/** Mail pisany w panelu zwykłym tekstem: wiersze z „>” na początku stają się cytatem z kreską, jak w poczcie. */
export function textMailHtml(text: string): string {
    const parts: { quote: boolean; lines: string[] }[] = [];
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
        const quote = /^>( |$)/.test(line);
        const last = parts.at(-1);
        const content = quote ? line.slice(2) : line;
        if (last && last.quote === quote) last.lines.push(content);
        else parts.push({ quote, lines: [content] });
    }
    return parts
        .map(({ quote, lines }) => {
            const html = lines.map(escapeHtml).join('<br>');
            return quote ? `<blockquote style="margin: 8px 0 0; padding: 2px 0 2px 14px; border-left: 3px solid #cccccc; color: #666666;">${html}</blockquote>` : html;
        })
        .join('');
}

const now = () => escapeHtml(new Date().toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }));

// ---------- Klocki ----------

/** Mała etykieta jak na stronie: żółty znacznik w nawiasie i szary opis. */
function label(tag: string, text: string): string {
    return `<p style="margin: 0; font-family: ${FONT}; font-size: 14px; line-height: 1.5; color: ${C.ash};"><b style="color: ${C.volt}; font-weight: 700; letter-spacing: 1px;">${tag}</b>&nbsp;&nbsp;${text}</p>`;
}

/** Podpis nad wartością albo polem. */
function caption(text: string, gap = 10): string {
    return `<p style="margin: 0 0 ${gap}px; font-family: ${FONT}; font-size: 14px; line-height: 1.4; color: ${C.ash};">${text}</p>`;
}

/** Tabela z danymi: podpis nad wartością, cienka linia między wierszami. */
function infoTable(rows: [string, string | null | undefined][]): string {
    const cells = rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(
            ([name, value]) => `
            <tr>
                <td style="padding: 14px 0; border-bottom: 1px solid ${C.line};">
                    ${caption(name, 3)}
                    <p style="margin: 0; font-family: ${FONT}; font-size: 17px; line-height: 1.5; color: ${C.chalk}; word-break: break-word;">${value}</p>
                </td>
            </tr>`
        )
        .join('');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse; border-top: 1px solid ${C.line}; margin: 0 0 28px;">${cells}</table>`;
}

/** Treść wiadomości: ciemniejsze pole z żółtą kreską z lewej. */
function textBlock(title: string, content: string): string {
    if (!content) return '';
    return `
        ${caption(title)}
        <div style="margin: 0 0 28px; padding: 18px 20px; background: ${C.ink}; border-left: 3px solid ${C.volt}; font-family: ${FONT}; font-size: 16px; line-height: 1.7; color: ${C.chalk}; word-break: break-word;">${content}</div>`;
}

/** Ramka z ostrzeżeniem albo wskazówką. */
function notice(lines: string[], tone: 'ember' | 'volt' = 'ember'): string {
    const color = tone === 'ember' ? C.ember : C.volt;
    const body = lines
        .map((line, i) => `<p style="margin: ${i ? '8px' : '0'} 0 0; font-family: ${FONT}; font-size: 16px; line-height: 1.6; color: ${i ? C.text : C.chalk};">${line}</p>`)
        .join('');
    return `<div style="margin: 0 0 28px; padding: 16px 20px; border: 1px solid ${C.line}; border-left: 3px solid ${color};">${body}</div>`;
}

/** Duży kod albo hasło do przepisania. */
function codeBox(code: string, size = 40): string {
    return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 28px;">
            <tr>
                <td align="center" style="padding: 26px 16px; background: ${C.ink}; border: 1px solid ${C.lineStrong};">
                    <span style="font-family: ${MONO}; font-size: ${size}px; font-weight: 700; letter-spacing: ${Math.round(size / 8)}px; color: ${C.volt}; word-break: break-all;">${code}</span>
                </td>
            </tr>
        </table>`;
}

/** Przycisk jak btn-primary: żółte tło, ciemny tekst wersalikami. */
function button(href: string, text: string): string {
    return `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 8px;">
            <tr>
                <td style="background: ${C.volt};">
                    <a href="${href}" style="display: inline-block; padding: 15px 26px; font-family: ${FONT}; font-size: 15px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: ${C.ink}; text-decoration: none;">${text}&nbsp;&nbsp;&rarr;</a>
                </td>
            </tr>
        </table>`;
}

function paragraph(html: string): string {
    return `<p style="margin: 0 0 24px; font-family: ${FONT}; font-size: 16px; line-height: 1.65; color: ${C.text}; word-break: break-word;">${html}</p>`;
}

const link = (href: string, text: string) => `<a href="${href}" style="color: ${C.volt}; text-decoration: underline;">${text}</a>`;

/**
 * Cały mail: belka z nazwą strony, etykieta, wielki tytuł (pierwsze słowo
 * kremowe, reszta żółta), treść i stopka z adresem strony.
 */
function layout(opts: { tag: string; kicker: string; title: string; preheader: string; body: string }): string {
    const [first, ...rest] = opts.title.toUpperCase().split(' ');
    return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<title>${escapeHtml(opts.title)}</title>
<style>a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }</style>
</head>
<body style="margin: 0; padding: 0; background: ${C.ink};">
<div style="display: none; max-height: 0; overflow: hidden; opacity: 0;">${opts.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background: ${C.ink};">
    <tr>
        <td align="center" style="padding: 32px 14px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px;">
                <tr>
                    <td style="padding: 0 0 18px;">
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr>
                                <td style="font-family: ${DISPLAY}; font-size: 16px; font-weight: 900; letter-spacing: 1px; color: ${C.chalk};">WOJTOTEKA</td>
                                <td align="right" style="font-family: ${FONT}; font-size: 14px; white-space: nowrap; color: ${C.ash};">${now()}</td>
                            </tr>
                        </table>
                    </td>
                </tr>
                <tr>
                    <td style="background: ${C.card}; border: 1px solid ${C.line}; border-top: 3px solid ${C.volt}; padding: 30px 20px 8px;">
                        ${label(opts.tag, opts.kicker)}
                        <h1 style="margin: 14px 0 24px; font-family: ${DISPLAY}; font-size: 28px; font-weight: 900; line-height: 1.15; color: ${C.chalk}; word-break: break-word;">${escapeHtml(first)}${rest.length ? ` <span style="color: ${C.volt};">${escapeHtml(rest.join(' '))}</span>` : ''}</h1>
                        ${opts.body}
                    </td>
                </tr>
                <tr>
                    <td style="padding: 22px 4px 0;">
                        <p style="margin: 0 0 6px; font-family: ${FONT}; font-size: 14px; line-height: 1.6; color: ${C.ash};">Ten mail został wysłany automatycznie, nie odpowiadaj na niego.</p>
                        <p style="margin: 0; font-family: ${FONT}; font-size: 14px; line-height: 1.6; color: ${C.ash};">${link('https://wojtoteka.ovh', 'wojtoteka.ovh')}</p>
                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>`;
}

// ---------- Maile ----------

export interface ContactNotification {
    name?: string | null;
    email?: string | null;
    subject?: string | null;
    message?: string | null;
    ip?: string | null;
}

export interface ApiMessageNotification {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    subject?: string | null;
    message?: string | null;
    ip_address?: string | null;
}

export interface FailedLoginAlert {
    accountIdentifier: string;
    accountType: string;
    ip: string;
    location?: string;
    isp?: string;
    targetEmail?: string | null;
}

const mailto = (email: string) => link(`mailto:${email}`, email);

export function contactMail(data: ContactNotification): MailTemplate {
    const email = escapeHtml(data.email || '');
    return {
        subject: 'Nowa wiadomość z formularza kontaktowego',
        html: layout({
            tag: '[KONTAKT]',
            kicker: 'Formularz na stronie',
            title: 'Nowa wiadomość',
            preheader: escapeHtml(`${data.name || 'Ktoś'}: ${data.subject || 'bez tematu'}`),
            body: `
                ${infoTable([
                    ['Od', plainText(data.name || 'Brak danych')],
                    ['Email', email ? mailto(email) : 'Brak danych'],
                    ['Temat', plainText(data.subject || 'Bez tematu')],
                    ['Adres IP', escapeHtml(data.ip || 'Brak danych')]
                ])}
                ${textBlock('Treść', formatMultilineText(data.message))}
                ${email ? button(`mailto:${email}?subject=${encodeURIComponent(`Re: ${data.subject || 'Twoja wiadomość'}`)}`, 'Odpowiedz') : ''}
                <div style="height: 22px;"></div>`
        })
    };
}

export function apiMessageMail(data: ApiMessageNotification, inboxNameRaw: string): MailTemplate {
    const inbox = plainText(inboxNameRaw);
    const email = escapeHtml(data.email || '');
    return {
        subject: `Nowa wiadomość: ${inboxNameRaw}`,
        html: layout({
            tag: '[SKRZYNKA]',
            kicker: inbox,
            title: 'Nowa wiadomość',
            preheader: escapeHtml(`${inboxNameRaw}: ${data.subject || data.name || 'nowa wiadomość'}`),
            body: `
                ${paragraph(`Do skrzynki <b style="color: ${C.chalk};">${inbox}</b> dotarła nowa wiadomość.`)}
                ${infoTable([
                    ['Od', plainText(data.name)],
                    ['Email', email ? mailto(email) : null],
                    ['Telefon', escapeHtml(data.phone)],
                    ['Temat', plainText(data.subject)],
                    ['Adres IP', escapeHtml(data.ip_address || 'Brak danych')]
                ])}
                ${data.message ? textBlock('Treść', formatMultilineText(data.message)) : ''}
                ${email ? button(`mailto:${email}`, 'Odpowiedz') : ''}
                <div style="height: 22px;"></div>`
        })
    };
}

export function failedLoginMail(data: FailedLoginAlert): MailTemplate {
    return {
        subject: 'Alert bezpieczeństwa: blokada logowania',
        html: layout({
            tag: '[ ! ]',
            kicker: 'Bezpieczeństwo',
            title: 'Konto zablokowane',
            preheader: 'Pięć nieudanych prób logowania. Konto jest zablokowane na 15 minut.',
            body: `
                ${paragraph('Ktoś pięć razy podał złe hasło, więc konto zostało zablokowane.')}
                ${infoTable([
                    ['Konto', plainText(data.accountIdentifier)],
                    ['Typ konta', escapeHtml(data.accountType)],
                    ['Adres IP', escapeHtml(data.ip)],
                    ['Lokalizacja', escapeHtml(data.location || 'Nieznana')],
                    ['Dostawca internetu', plainText(data.isp || 'Nieznany')]
                ])}
                ${notice(['Blokada trwa 15 minut.', 'Jeśli to nie były Twoje próby, zmień hasło zaraz po odblokowaniu konta.'])}`
        })
    };
}

export function resetCodeMail(code: string, username: string): MailTemplate {
    return {
        subject: 'Kod resetowania hasła',
        html: layout({
            tag: '[HASŁO]',
            kicker: 'Reset hasła',
            title: 'Twój kod',
            preheader: `Kod do zmiany hasła: ${escapeHtml(code)}. Ważny 10 minut.`,
            body: `
                ${paragraph(`Ktoś poprosił o zmianę hasła do konta <b style="color: ${C.chalk};">${plainText(username)}</b>. Wpisz ten kod w panelu:`)}
                ${codeBox(escapeHtml(code))}
                ${notice(['Kod jest ważny 10 minut.', 'Jeśli to nie Ty, zignoruj ten mail. Hasło się nie zmieni.'], 'volt')}`
        })
    };
}

export function newAccountMail(email: string, username: string, password: string, apiKeyName: string): MailTemplate {
    return {
        subject: 'Nowe konto w panelu Wojtoteka',
        html: layout({
            tag: '[PANEL]',
            kicker: 'Nowe konto',
            title: 'Witaj w panelu',
            preheader: 'Masz konto w panelu wiadomości na wojtoteka.ovh.',
            body: `
                ${paragraph('Masz nowe konto w panelu, w którym odczytasz wiadomości ze swojej skrzynki.')}
                ${infoTable([
                    ['Nazwa użytkownika', plainText(username)],
                    ['Przypisana skrzynka', plainText(apiKeyName || 'Brak przypisania')],
                    ['Login (email)', plainText(email)]
                ])}
                ${caption('Hasło')}
                ${codeBox(escapeHtml(password), 24)}
                ${button('https://wojtoteka.ovh/panel', 'Zaloguj się')}
                <div style="height: 20px;"></div>
                ${notice(['Zmień hasło po pierwszym zalogowaniu.', 'Logujesz się adresem email.'], 'volt')}`
        })
    };
}

export function adminResetMail(username: string, newPassword: string): MailTemplate {
    return {
        subject: 'Hasło zostało zresetowane',
        html: layout({
            tag: '[HASŁO]',
            kicker: 'Reset przez administratora',
            title: 'Nowe hasło',
            preheader: 'Administrator ustawił nowe hasło do Twojego konta.',
            body: `
                ${paragraph(`Administrator zresetował hasło do konta <b style="color: ${C.chalk};">${plainText(username)}</b>. Nowe hasło:`)}
                ${codeBox(escapeHtml(newPassword), 24)}
                ${button('https://wojtoteka.ovh/panel', 'Zaloguj się')}
                <div style="height: 20px;"></div>
                ${notice(['Zmień to hasło zaraz po zalogowaniu.'])}`
        })
    };
}

// ---------- Domeny klientów ----------

const DOMAINS_URL = 'https://wojtoteka.ovh/admin/domeny';

/** Kolory terminu takie same jak w panelu. */
const TONES: Record<DomainState, string> = { ok: '#6fd39b', soon: C.volt, urgent: C.ember, expired: C.ember, unknown: C.ash };

export interface DomainMailItem {
    name: string;
    /** Adres strony (punycode). */
    domain: string;
    service: string;
    client: string;
    email: string;
    phone: string;
    channel: Channel;
    price: number | null;
    note: string;
    registrar: string | null;
    /** Termin, o którym jest mail. */
    expiresOn: string;
    today: string;
    fromRegistry: boolean;
    paidUntil: string | null;
    /** Inne domeny tego samego klienta. */
    siblings: string[];
}

function paymentText(item: DomainMailItem): string {
    const state = paymentState(item.paidUntil, item.expiresOn);
    if (state === 'none') return 'Nie ma zapisanej wpłaty';
    return state === 'paid' ? `Opłacone do ${formatDay(item.paidUntil!)}` : `<b style="color: ${C.ember};">Do zapłaty</b>, poprzednia wpłata do ${formatDay(item.paidUntil!)}`;
}

/** Przycisk z ramką; żółta wyróżnia ulubiony kontakt klienta. */
function contactButton(href: string, text: string, best: boolean): string {
    return `<a href="${href}" style="display: inline-block; margin: 0 6px 8px 0; padding: 10px 14px; border: 1px solid ${best ? C.volt : C.lineStrong}; font-family: ${FONT}; font-size: 15px; line-height: 1.3; color: ${best ? C.volt : C.chalk}; text-decoration: none; word-break: break-word;">${text}</a>`;
}

/** Karta domeny jak w panelu: odliczanie, pasek roku, wszystkie dane i przyciski do kontaktu. */
function domainCard(item: DomainMailItem): string {
    const days = daysBetween(item.today, item.expiresOn);
    const state = domainState(item.expiresOn, item.today);
    const tone = TONES[state];
    const expired = state === 'expired';
    const filled = expired ? 100 : Math.min(100, Math.max(2, Math.round((days / 365) * 100)));
    const links = contactLinks({ name: item.name, price: item.price, expires_on: item.expiresOn, email: item.email, phone: item.phone }, item.today);
    const rows: [string, string][] = [
        ['Klient', plainText(item.client)],
        ['Usługa', plainText(item.service)],
        ['Płatność', paymentText(item)],
        ['Rejestrator', plainText(item.registrar)],
        ['Skąd data', item.fromRegistry ? 'z rejestru' : 'wpisana ręcznie'],
        ['Inne domeny', plainText(item.siblings.join(', '))],
        ['Kontakt', item.channel ? `najlepiej ${CHANNELS[item.channel]}` : ''],
        ['Notatka', formatMultilineText(item.note)]
    ];
    const buttons = [
        links.mail && contactButton(escapeHtml(links.mail), escapeHtml(item.email), item.channel === 'email'),
        links.phone && contactButton(escapeHtml(links.phone), escapeHtml(item.phone), item.channel === 'phone'),
        links.sms && item.channel === 'sms' && contactButton(escapeHtml(links.sms), 'Napisz SMS', true),
        links.whatsapp && item.channel === 'whatsapp' && contactButton(escapeHtml(links.whatsapp), 'Napisz na WhatsAppie', true)
    ].filter(Boolean);

    return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 24px; background: ${C.ink}; border: 1px solid ${C.lineStrong};">
            <tr>
                <td width="88" align="center" valign="middle" style="width: 88px; padding: 22px 6px; background: ${expired ? tone : C.ink}; border-right: 1px solid ${C.lineStrong};">
                    <p style="margin: 0; font-family: ${DISPLAY}; font-size: ${days === 0 ? 26 : 36}px; font-weight: 900; line-height: 1; color: ${expired ? C.ink : tone};">${days === 0 ? 'DZIŚ' : Math.abs(days)}</p>
                    <p style="margin: 8px 0 0; font-family: ${FONT}; font-size: 14px; line-height: 1.4; color: ${expired ? C.ink : C.ash};">${days === 0 ? 'wygasa' : `${Math.abs(days) === 1 ? 'dzień' : 'dni'}${expired ? '<br>po terminie' : ''}`}</p>
                </td>
                <td valign="middle" style="padding: 18px 14px;">
                    <p style="margin: 0 0 8px; font-family: ${DISPLAY}; font-size: 20px; font-weight: 900; line-height: 1.2; word-break: break-word;"><a href="https://${item.domain}" style="color: ${C.chalk}; text-decoration: none;">${escapeHtml(item.name)}</a></p>
                    <p style="margin: 0; font-family: ${FONT}; font-size: 16px; line-height: 1.5; color: ${C.text};">${upperFirst(expiryText(days))}<br><span style="display: inline-block; margin-right: 10px; color: ${C.chalk}; white-space: nowrap;">${formatDay(item.expiresOn)}</span>${item.price === null ? '' : ` <b style="color: ${C.volt}; white-space: nowrap;">${formatPrice(item.price)}</b>`}</p>
                </td>
            </tr>
            <tr>
                <td colspan="2" style="padding: 0; font-size: 0; line-height: 0;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse;">
                        <tr>
                            <td width="${filled}%" height="4" style="width: ${filled}%; height: 4px; background: ${tone}; font-size: 0; line-height: 0;">&nbsp;</td>
                            ${filled < 100 ? `<td height="4" style="height: 4px; background: ${C.line}; font-size: 0; line-height: 0;">&nbsp;</td>` : ''}
                        </tr>
                    </table>
                </td>
            </tr>
            <tr>
                <td colspan="2" style="padding: 14px 14px 12px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse;">
                        ${rows
                            .filter(([, value]) => value)
                            .map(
                                ([name, value]) => `
                        <tr>
                            <td width="88" valign="top" style="width: 88px; padding: 7px 10px 7px 0; font-family: ${FONT}; font-size: 14px; line-height: 1.6; color: ${C.ash};">${name}</td>
                            <td valign="top" style="padding: 6px 0; font-family: ${FONT}; font-size: 16px; line-height: 1.5; color: ${C.chalk}; word-break: break-word;">${value}</td>
                        </tr>`
                            )
                            .join('')}
                    </table>
                    ${buttons.length ? `<div style="padding: 12px 0 0;">${buttons.join('')}</div>` : ''}
                </td>
            </tr>
        </table>`;
}

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Przypomnienie: jedna domena albo zestawienie kilku, które doszły do progu tego samego dnia. */
export function domainReminderMail(items: DomainMailItem[]): MailTemplate {
    const [first] = items;
    const single = items.length === 1;
    const until = (item: DomainMailItem) => expiryText(daysBetween(item.today, item.expiresOn));
    const firstDays = daysBetween(first.today, first.expiresOn);
    const sum = items.reduce((total, item) => total + (item.price ?? 0), 0);
    return {
        subject: single ? `${first.name} ${until(first)}` : `Domeny do odnowienia (${items.length}): ${items.map(i => i.name).join(', ')}`.slice(0, 200),
        html: layout({
            tag: '[DOMENY]',
            kicker: 'Przypomnienie',
            title: single ? (firstDays < 0 ? 'Domena wygasła' : firstDays === 0 ? 'Wygasa dzisiaj' : 'Zbliża się termin') : 'Domeny do odnowienia',
            preheader: escapeHtml(items.map(i => `${i.name}: ${until(i)}`).join(', ')),
            body: `
                ${single ? '' : paragraph(`Domeny z bliskim terminem: <b style="color: ${C.chalk};">${items.length}</b>${sum ? `, razem <b style="color: ${C.volt};">${formatPrice(sum)}</b>` : ''}.`)}
                ${items.map(domainCard).join('')}
                ${button(DOMAINS_URL, 'Otwórz panel')}
                <div style="height: 22px;"></div>`
        })
    };
}

/** Termin w panelu się zmienił: rejestr pokazał nową datę albo ktoś wpisał ją ręcznie. */
export function domainUpdatedMail(item: DomainMailItem, previous: string, by: 'registry' | 'panel'): MailTemplate {
    const cell = (name: string, day: string, color: string) => `
        <td width="50%" valign="top" style="width: 50%; padding: 14px 14px; background: ${C.ink}; border: 1px solid ${C.lineStrong};">
            ${caption(name, 4)}
            <p style="margin: 0; font-family: ${FONT}; font-size: 17px; font-weight: 700; line-height: 1.4; color: ${color};">${formatDay(day)}</p>
        </td>`;
    const later = item.expiresOn > previous;
    const name = `<a href="https://${item.domain}" style="color: ${C.chalk}; font-weight: 700; text-decoration: none;">${escapeHtml(item.name)}</a>`;
    return {
        subject: later ? `${item.name} przedłużona do ${formatDay(item.expiresOn)}` : `${item.name}: nowy termin ${formatDay(item.expiresOn)}`,
        html: layout({
            tag: '[DOMENY]',
            kicker: 'Dane zaktualizowane',
            title: later ? 'Domena przedłużona' : 'Nowy termin',
            preheader: escapeHtml(`${item.name}: ${formatDay(previous)} → ${formatDay(item.expiresOn)}`),
            body: `
                ${paragraph(
                    by === 'registry'
                        ? `Rejestr domen podał nową datę dla ${name}, więc panel zmienił termin sam.`
                        : `Termin ${name} został zmieniony ręcznie w panelu. Przypomnienia liczą się już od nowej daty.`
                )}
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 24px;">
                    <tr>${cell('Było', previous, C.ash)}${cell('Jest', item.expiresOn, TONES.ok)}</tr>
                </table>
                ${domainCard(item)}
                ${button(DOMAINS_URL, 'Otwórz panel')}
                <div style="height: 22px;"></div>`
        })
    };
}

export function domainTestMail(thresholds: number[], hour: number): MailTemplate {
    return {
        subject: 'Test: przypomnienia o domenach działają',
        html: layout({
            tag: '[DOMENY]',
            kicker: 'Wiadomość testowa',
            title: 'Wszystko działa',
            preheader: 'Na ten adres będą przychodzić przypomnienia o domenach.',
            body: `
                ${paragraph('Na ten adres będą przychodzić przypomnienia o domenach klientów.')}
                ${infoTable([
                    ['Kiedy', thresholds.map(d => (d === 0 ? 'w dniu wygaśnięcia' : `${d} dni przed`.replace(/^1 dni/, '1 dzień'))).join(', ')],
                    ['Godzina', `od ${hour}:00`]
                ])}
                ${button(DOMAINS_URL, 'Otwórz panel')}
                <div style="height: 22px;"></div>`
        })
    };
}
