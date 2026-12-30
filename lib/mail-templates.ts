// Szablony maili w stylu strony: ciemne tło, kremowy tekst, żółte akcenty,
// etykiety w nawiasach jak [KONTAKT] i wielkie tytuły wersalikami.
//
// Klienty pocztowe nie wczytują fontów ze strony ani zewnętrznego CSS,
// więc wszystko jest w atrybutach style, układ na tabelach, a fonty to
// najbliższe systemowe odpowiedniki: Arial Black zamiast Archivo,
// Consolas zamiast JetBrains Mono.

import { CHANNELS, contactLinks, daysBetween, domainState, expiryText, formatDay, formatPrice, paymentState, type Channel, type DomainState } from '@/lib/domains/rules';

const C = {
    ink: '#0b0a09',
    card: '#141210',
    chalk: '#efe9df',
    ash: '#8b867e',
    volt: '#f4d33c',
    ember: '#ff5b1f',
    line: '#26231f',
    lineStrong: '#4f4b46'
};

const DISPLAY = "'Arial Black', 'Archivo Black', Impact, 'Helvetica Neue', Arial, sans-serif";
const MONO = "Consolas, 'JetBrains Mono', Menlo, 'Courier New', monospace";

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

export function formatMultilineText(value: unknown): string {
    return escapeHtml(value).replace(/\n/g, '<br>');
}

const now = () => escapeHtml(new Date().toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' }));

// ---------- Klocki ----------

/** Mała etykieta jak na stronie: żółty znacznik w nawiasie i szary opis. */
function label(tag: string, text: string): string {
    return `<p style="margin: 0; font-family: ${MONO}; font-size: 11px; letter-spacing: 2px; text-transform: uppercase; color: ${C.ash};"><b style="color: ${C.volt}; font-weight: 700;">${tag}</b>&nbsp;&nbsp;${text}</p>`;
}

/** Tabela z danymi: etykieta wersalikami nad wartością, cienka linia między wierszami. */
function infoTable(rows: [string, string | null | undefined][]): string {
    const cells = rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(
            ([name, value]) => `
            <tr>
                <td style="padding: 14px 0; border-bottom: 1px solid ${C.line};">
                    <p style="margin: 0 0 4px; font-family: ${MONO}; font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: ${C.ash};">${name}</p>
                    <p style="margin: 0; font-family: ${MONO}; font-size: 15px; line-height: 1.5; color: ${C.chalk}; word-break: break-word;">${value}</p>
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
        <p style="margin: 0 0 10px; font-family: ${MONO}; font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: ${C.ash};">${title}</p>
        <div style="margin: 0 0 28px; padding: 18px 20px; background: ${C.ink}; border-left: 3px solid ${C.volt}; font-family: ${MONO}; font-size: 15px; line-height: 1.7; color: ${C.chalk}; word-break: break-word;">${content}</div>`;
}

/** Ramka z ostrzeżeniem albo wskazówką. */
function notice(lines: string[], tone: 'ember' | 'volt' = 'ember'): string {
    const color = tone === 'ember' ? C.ember : C.volt;
    const body = lines
        .map((line, i) => `<p style="margin: ${i ? '8px' : '0'} 0 0; font-family: ${MONO}; font-size: 14px; line-height: 1.6; color: ${i ? C.ash : C.chalk};">${line}</p>`)
        .join('');
    return `<div style="margin: 0 0 28px; padding: 16px 20px; border: 1px solid ${C.line}; border-left: 3px solid ${color};">${body}</div>`;
}

/** Duży kod albo hasło do przepisania. */
function codeBox(code: string, size = 40): string {
    return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 28px;">
            <tr>
                <td align="center" style="padding: 26px 16px; background: ${C.ink}; border: 1px solid ${C.lineStrong};">
                    <span style="font-family: ${MONO}; font-size: ${size}px; font-weight: 700; letter-spacing: ${Math.round(size / 5)}px; color: ${C.volt}; word-break: break-all;">${code}</span>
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
                    <a href="${href}" style="display: inline-block; padding: 15px 26px; font-family: ${MONO}; font-size: 13px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: ${C.ink}; text-decoration: none;">${text}&nbsp;&nbsp;&rarr;</a>
                </td>
            </tr>
        </table>`;
}

function paragraph(html: string): string {
    return `<p style="margin: 0 0 24px; font-family: ${MONO}; font-size: 15px; line-height: 1.7; color: ${C.ash};">${html}</p>`;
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
<title>${escapeHtml(opts.title)}</title>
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
                                <td align="right" style="font-family: ${MONO}; font-size: 11px; letter-spacing: 2px; color: ${C.ash};">${now()}</td>
                            </tr>
                        </table>
                    </td>
                </tr>
                <tr>
                    <td style="background: ${C.card}; border: 1px solid ${C.line}; border-top: 3px solid ${C.volt}; padding: 34px 30px 10px;">
                        ${label(opts.tag, opts.kicker)}
                        <h1 style="margin: 16px 0 28px; font-family: ${DISPLAY}; font-size: 34px; font-weight: 900; line-height: 1.05; letter-spacing: -0.5px; color: ${C.chalk};">${escapeHtml(first)}${rest.length ? ` <span style="color: ${C.volt};">${escapeHtml(rest.join(' '))}</span>` : ''}</h1>
                        ${opts.body}
                    </td>
                </tr>
                <tr>
                    <td style="padding: 22px 4px 0;">
                        <p style="margin: 0 0 6px; font-family: ${MONO}; font-size: 12px; line-height: 1.6; color: ${C.ash};">Ten mail został wysłany automatycznie, nie odpowiadaj na niego.</p>
                        <p style="margin: 0; font-family: ${MONO}; font-size: 12px; letter-spacing: 1px; color: ${C.ash};">${link('https://wojtoteka.ovh', 'wojtoteka.ovh')}</p>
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
                    ['Od', escapeHtml(data.name || 'Brak danych')],
                    ['Email', email ? mailto(email) : 'Brak danych'],
                    ['Temat', escapeHtml(data.subject || 'Bez tematu')],
                    ['Adres IP', escapeHtml(data.ip || 'Brak danych')]
                ])}
                ${textBlock('Treść', formatMultilineText(data.message))}
                ${email ? button(`mailto:${email}?subject=${encodeURIComponent(`Re: ${data.subject || 'Twoja wiadomość'}`)}`, 'Odpowiedz') : ''}
                <div style="height: 22px;"></div>`
        })
    };
}

export function apiMessageMail(data: ApiMessageNotification, inboxNameRaw: string): MailTemplate {
    const inbox = escapeHtml(inboxNameRaw);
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
                    ['Od', escapeHtml(data.name)],
                    ['Email', email ? mailto(email) : null],
                    ['Telefon', escapeHtml(data.phone)],
                    ['Temat', escapeHtml(data.subject)],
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
                    ['Konto', escapeHtml(data.accountIdentifier)],
                    ['Typ konta', escapeHtml(data.accountType)],
                    ['Adres IP', escapeHtml(data.ip)],
                    ['Lokalizacja', escapeHtml(data.location || 'Nieznana')],
                    ['Dostawca internetu', escapeHtml(data.isp || 'Nieznany')]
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
                ${paragraph(`Ktoś poprosił o zmianę hasła do konta <b style="color: ${C.chalk};">${escapeHtml(username)}</b>. Wpisz ten kod w panelu:`)}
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
                    ['Nazwa użytkownika', escapeHtml(username)],
                    ['Login (email)', escapeHtml(email)],
                    ['Przypisana skrzynka', escapeHtml(apiKeyName || 'Brak przypisania')]
                ])}
                <p style="margin: 0 0 10px; font-family: ${MONO}; font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: ${C.ash};">Hasło</p>
                ${codeBox(escapeHtml(password), 22)}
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
                ${paragraph(`Administrator zresetował hasło do konta <b style="color: ${C.chalk};">${escapeHtml(username)}</b>. Nowe hasło:`)}
                ${codeBox(escapeHtml(newPassword), 22)}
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
    /** Późniejsza data z panelu, której rejestr jeszcze nie potwierdza. */
    panelDate: string | null;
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
    return `<a href="${href}" style="display: inline-block; margin: 0 6px 8px 0; padding: 10px 14px; border: 1px solid ${best ? C.volt : C.lineStrong}; font-family: ${MONO}; font-size: 13px; line-height: 1.3; color: ${best ? C.volt : C.chalk}; text-decoration: none;">${text}</a>`;
}

/** Karta domeny jak w panelu: odliczanie, pasek roku, wszystkie dane i przyciski do kontaktu. */
function domainCard(item: DomainMailItem): string {
    const days = daysBetween(item.today, item.expiresOn);
    const state = domainState(item.expiresOn, item.today);
    const tone = TONES[state];
    const expired = state === 'expired';
    const filled = expired ? 100 : Math.min(100, Math.max(2, Math.round((days / 365) * 100)));
    const links = contactLinks({ name: item.name, price: item.price, expires_on: item.panelDate ?? item.expiresOn, email: item.email, phone: item.phone }, item.today);
    const rows: [string, string][] = [
        ['Klient', escapeHtml(item.client)],
        ['Usługa', escapeHtml(item.service)],
        ['Płatność', paymentText(item)],
        ['Rejestrator', escapeHtml(item.registrar)],
        ['Skąd data', item.fromRegistry ? 'z rejestru' : 'wpisana ręcznie'],
        ['Inne domeny', escapeHtml(item.siblings.join(', '))],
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
                <td width="104" align="center" valign="middle" style="width: 104px; padding: 22px 6px; background: ${expired ? tone : C.ink}; border-right: 1px solid ${C.lineStrong};">
                    <p style="margin: 0; font-family: ${DISPLAY}; font-size: ${days === 0 ? 26 : 36}px; font-weight: 900; line-height: 1; color: ${expired ? C.ink : tone};">${days === 0 ? 'DZIŚ' : Math.abs(days)}</p>
                    <p style="margin: 8px 0 0; font-family: ${MONO}; font-size: 11px; line-height: 1.4; color: ${expired ? C.ink : C.ash};">${days === 0 ? 'wygasa' : `${Math.abs(days) === 1 ? 'dzień' : 'dni'}${expired ? '<br>po terminie' : ''}`}</p>
                </td>
                <td valign="middle" style="padding: 18px 18px;">
                    <p style="margin: 0 0 8px; font-family: ${DISPLAY}; font-size: 20px; font-weight: 900; line-height: 1.2; word-break: break-word;"><a href="https://${item.domain}" style="color: ${C.chalk}; text-decoration: none;">${escapeHtml(item.name)}</a></p>
                    <p style="margin: 0; font-family: ${MONO}; font-size: 14px; line-height: 1.5; color: ${C.ash};">${upperFirst(expiryText(days))}<br><span style="display: inline-block; margin-right: 12px; color: ${C.chalk}; white-space: nowrap;">${formatDay(item.expiresOn)}</span>${item.price === null ? '' : ` <b style="color: ${C.volt}; white-space: nowrap;">${formatPrice(item.price)}</b>`}</p>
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
                <td colspan="2" style="padding: 14px 18px 12px;">
                    ${
                        item.panelDate
                            ? `<p style="margin: 4px 0 14px; padding: 10px 14px; border-left: 3px solid ${C.ember}; background: ${C.card}; font-family: ${MONO}; font-size: 13px; line-height: 1.6; color: ${C.chalk};">W panelu masz już ${formatDay(item.panelDate)}, ale rejestr tego nie potwierdza. Przedłuż domenę u rejestratora.</p>`
                            : ''
                    }
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse;">
                        ${rows
                            .filter(([, value]) => value)
                            .map(
                                ([name, value]) => `
                        <tr>
                            <td width="104" valign="top" style="width: 104px; padding: 7px 10px 7px 0; font-family: ${MONO}; font-size: 12px; line-height: 1.6; color: ${C.ash};">${name}</td>
                            <td valign="top" style="padding: 6px 0; font-family: ${MONO}; font-size: 14px; line-height: 1.5; color: ${C.chalk}; word-break: break-word;">${value}</td>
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

/** Rejestr pokazał nową datę: domena przedłużona albo termin się zmienił. */
export function domainUpdatedMail(item: DomainMailItem, change: { renewed: boolean; previous: string | null; registry: string }): MailTemplate {
    const cell = (name: string, day: string, color: string) => `
        <td width="50%" valign="top" style="width: 50%; padding: 16px 18px; background: ${C.ink}; border: 1px solid ${C.lineStrong};">
            <p style="margin: 0 0 6px; font-family: ${MONO}; font-size: 11px; letter-spacing: 2px; text-transform: uppercase; color: ${C.ash};">${name}</p>
            <p style="margin: 0; font-family: ${MONO}; font-size: 16px; font-weight: 700; line-height: 1.4; color: ${color};">${formatDay(day)}</p>
        </td>`;
    const kept = item.expiresOn !== change.registry;
    const name = `<b style="color: ${C.chalk};">${escapeHtml(item.name)}</b>`;
    return {
        subject: change.renewed ? `${item.name} przedłużona do ${formatDay(change.registry)}` : `${item.name}: zmieniła się data wygaśnięcia`,
        html: layout({
            tag: '[DOMENY]',
            kicker: 'Dane zaktualizowane',
            title: change.renewed ? 'Domena przedłużona' : 'Nowa data',
            preheader: escapeHtml(`${item.name}: ${formatDay(change.registry)}`),
            body: `
                ${paragraph(
                    !change.renewed
                        ? `Rejestr pokazuje inną datę dla ${name} niż wcześniej. Panel przyjął nową.`
                        : `Rejestr potwierdza przedłużenie ${name}. ${kept ? `W panelu masz wpisane ${formatDay(item.expiresOn)}, więc ta data zostaje bez zmian.` : 'Data w panelu jest już aktualna.'}`
                )}
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 24px;">
                    <tr>${change.previous && change.previous !== change.registry ? cell('Było', change.previous, C.ash) : ''}${cell('W rejestrze', change.registry, TONES.ok)}</tr>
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
