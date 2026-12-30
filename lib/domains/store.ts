import { domainToUnicode } from 'node:url';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { execute, pool, select, selectOne, type SqlParam } from '@/lib/db';
import { describeError } from '@/lib/errors';
import { domainReminderMail, domainUpdatedMail, type DomainMailItem } from '@/lib/mail-templates';
import { mailer } from '@/lib/mailer';
import {
    applyRegistry,
    daysBetween,
    formatDay,
    parseThresholds,
    reminderStage,
    warsawDay,
    warsawHour,
    type Channel,
    type ClientFields,
    type DomainFields
} from './rules';
import { lookupDomain, type LookupResult } from './whois';

// Domeny klientów: baza, codzienne sprawdzanie w rejestrze i maile z przypomnieniami.
// Panel jest w /admin/domeny, trasy w server/routes/domains.ts.

export type CheckStatus = LookupResult['status'];

export interface DomainRecord {
    id: number;
    client_id: number;
    /** Nazwa z rejestru (punycode). */
    domain: string;
    /** Nazwa do pokazania, z polskimi znakami. */
    name: string;
    service: string;
    price: number | null;
    note: string;
    expires_on: string | null;
    date_source: 'manual' | 'whois';
    whois_enabled: boolean;
    registry_expires_on: string | null;
    registrar: string | null;
    check_status: CheckStatus | null;
    check_error: string | null;
    checked_at: Date | null;
    /** Ostatnie ręczne przedłużenie, które można jeszcze cofnąć: poprzedni termin i czy zapisano z nim wpłatę. */
    undo: { expires_on: string | null; payment: boolean } | null;
    /** Najpóźniejszy dzień, do którego klient zapłacił. */
    paid_until: string | null;
    client: ClientFields;
}

type Row = Omit<DomainRecord, 'name' | 'price' | 'whois_enabled' | 'undo' | 'client'> & {
    undo_state: string | null;
    price: string | null;
    whois_enabled: number;
    client_name: string;
    email: string;
    phone: string;
    channel: Channel;
    reminded_for: string | null;
    reminded_days: number | null;
};

// DATE jako tekst: sterownik zrobiłby z niego Date o północy w strefie serwera.
const day = (column: string) => `DATE_FORMAT(d.${column}, '%Y-%m-%d') AS ${column}`;
const SELECT = `
    SELECT d.id, d.client_id, d.domain, d.service, d.price, d.note, ${day('expires_on')}, d.date_source, d.whois_enabled,
           ${day('registry_expires_on')}, d.registrar, d.check_status, d.check_error, d.checked_at,
           ${day('reminded_for')}, d.reminded_days, d.undo_state,
           (SELECT DATE_FORMAT(MAX(p.paid_until), '%Y-%m-%d') FROM domain_payments p WHERE p.domain_id = d.id) AS paid_until,
           c.name AS client_name, c.email, c.phone, c.channel
    FROM client_domains d JOIN domain_clients c ON c.id = d.client_id`;

interface UndoState {
    /** Data, którą ustawiło przedłużenie. Gdy termin jest już inny, nie ma czego cofać. */
    to: string;
    from: string | null;
    source: 'manual' | 'whois';
    payment: number | null;
    at: number;
}

/** Tyle dni po przedłużeniu widać przycisk „Cofnij”. Później termin poprawia się w edycji. */
const UNDO_MS = 7 * 24 * 60 * 60 * 1000;

function undoState(row: Pick<Row, 'undo_state' | 'expires_on' | 'date_source'>): UndoState | null {
    if (!row.undo_state) return null;
    const undo = JSON.parse(row.undo_state) as UndoState;
    // Rejestr potwierdził datę albo ktoś ją zmienił: cofnięcie popsułoby aktualny termin.
    return undo.to === row.expires_on && row.date_source === 'manual' && Date.now() - undo.at < UNDO_MS ? undo : null;
}

function toRecord(row: Row): DomainRecord {
    const undo = undoState(row);
    const { undo_state: _undo, client_name, email, phone, channel, reminded_for: _for, reminded_days: _days, ...rest } = row;
    return {
        ...rest,
        name: domainToUnicode(row.domain) || row.domain,
        price: row.price === null ? null : Number(row.price),
        whois_enabled: !!row.whois_enabled,
        undo: undo && { expires_on: undo.from, payment: undo.payment !== null },
        client: { name: client_name, email, phone, channel }
    };
}

/** Od najpilniejszej: wygasłe, potem kolejne terminy, na końcu domeny bez daty. */
export async function listDomains(): Promise<DomainRecord[]> {
    return (await select<Row>(`${SELECT} ORDER BY d.expires_on IS NULL, d.expires_on, d.domain`)).map(toRecord);
}

export async function getDomain(id: number): Promise<DomainRecord | null> {
    const row = await selectOne<Row>(`${SELECT} WHERE d.id = ?`, [id]);
    return row && toRecord(row);
}

export async function listClients(): Promise<(ClientFields & { id: number })[]> {
    return select('SELECT id, name, email, phone, channel FROM domain_clients ORDER BY name, email, id');
}

/** Liczniki do menu: wszystkie domeny i te, które kończą się w 30 dni albo już wygasły. */
export async function domainCounts(soonDays: number): Promise<{ domains: number; domainsAlert: number }> {
    const row = await selectOne<{ total: number; alert: string | null }>(
        `SELECT COUNT(*) AS total, SUM(d.expires_on <= DATE_ADD(?, INTERVAL ? DAY)) AS alert FROM client_domains d`,
        [warsawDay(), soonDays]
    );
    return { domains: Number(row?.total) || 0, domainsAlert: Number(row?.alert) || 0 };
}

export async function domainHistory(id: number) {
    const [payments, events] = await Promise.all([
        select<{ id: number; amount: string; paid_on: string; paid_until: string; note: string }>(
            `SELECT id, amount, DATE_FORMAT(paid_on, '%Y-%m-%d') AS paid_on, DATE_FORMAT(paid_until, '%Y-%m-%d') AS paid_until, note
             FROM domain_payments WHERE domain_id = ? ORDER BY paid_on DESC, id DESC`,
            [id]
        ),
        select<{ id: number; kind: string; message: string; created_at: Date }>(
            'SELECT id, kind, message, created_at FROM domain_events WHERE domain_id = ? ORDER BY id DESC LIMIT 30',
            [id]
        )
    ]);
    return { payments: payments.map(p => ({ ...p, amount: Number(p.amount) })), events };
}

export type EventKind = 'add' | 'edit' | 'extend' | 'whois' | 'mail' | 'payment';

export async function logEvent(id: number, kind: EventKind, message: string): Promise<void> {
    await execute('INSERT INTO domain_events (domain_id, kind, message) VALUES (?, ?, ?)', [id, kind, message.slice(0, 500)]);
}

// ---------- Zapisywanie ----------

async function transaction<T>(fn: (run: (sql: string, params?: SqlParam[]) => Promise<ResultSetHeader>) => Promise<T>): Promise<T> {
    const conn: PoolConnection = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await fn(async (sql, params = []) => (await conn.query<ResultSetHeader>(sql, params))[0]);
        await conn.commit();
        return result;
    } catch (error) {
        await conn.rollback().catch(() => {});
        throw error;
    } finally {
        conn.release();
    }
}

/** Które z tych domen już są na liście. */
export async function takenDomains(domains: string[], exceptId = 0): Promise<string[]> {
    if (domains.length === 0) return [];
    const rows = await select<{ domain: string }>(
        `SELECT domain FROM client_domains WHERE domain IN (${domains.map(() => '?').join(',')}) AND id <> ?`,
        [...domains, exceptId]
    );
    return rows.map(r => domainToUnicode(r.domain) || r.domain);
}

export async function clientExists(id: number): Promise<boolean> {
    return !!(await selectOne('SELECT id FROM domain_clients WHERE id = ?', [id]));
}

/** Klient z tym samym mailem albo telefonem (import z notatnika nie zakłada go drugi raz). */
export async function findClient(client: ClientFields): Promise<number | null> {
    const digits = client.phone.replace(/\D/g, '').slice(-9);
    for (const row of await listClients()) {
        if (client.email && row.email.toLowerCase() === client.email.toLowerCase()) return row.id;
        if (digits.length === 9 && row.phone.replace(/\D/g, '').slice(-9) === digits) return row.id;
    }
    return null;
}

/**
 * Dodaje domeny jednego klienta. Cena trafia do pierwszej, bo zwykle to jedna opłata za stronę
 * z kilkoma adresami. `client` null oznacza: kontakt istniejącego klienta zostaje bez zmian.
 */
export async function createDomains(domains: string[], clientId: number | null, client: ClientFields | null, fields: DomainFields): Promise<number[]> {
    return transaction(async run => {
        let owner = clientId;
        if (owner && client) await run('UPDATE domain_clients SET name=?, email=?, phone=?, channel=? WHERE id=?', [client.name, client.email, client.phone, client.channel, owner]);
        if (!owner) {
            const { name = '', email = '', phone = '', channel = '' } = client ?? {};
            owner = (await run('INSERT INTO domain_clients (name, email, phone, channel) VALUES (?, ?, ?, ?)', [name, email, phone, channel])).insertId;
        }
        const ids: number[] = [];
        for (const [i, domain] of domains.entries()) {
            const { insertId } = await run(
                'INSERT INTO client_domains (client_id, domain, service, price, note, expires_on, date_source, whois_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [owner, domain, fields.service, i === 0 ? fields.price : null, fields.note, fields.expires_on, fields.expires_on ? 'manual' : 'whois', fields.whois_enabled ? 1 : 0]
            );
            const when = fields.expires_on ? `, termin ${formatDay(fields.expires_on)}` : ', termin z rejestru';
            await run("INSERT INTO domain_events (domain_id, kind, message) VALUES (?, 'add', ?)", [insertId, `Dodano domenę${when}.`]);
            ids.push(insertId);
        }
        return ids;
    });
}

const dropEmptyClient = 'DELETE FROM domain_clients WHERE id = ? AND NOT EXISTS (SELECT 1 FROM client_domains WHERE client_id = ?)';

export async function updateDomain(record: DomainRecord, domain: string, clientId: number | null, client: ClientFields, fields: DomainFields): Promise<void> {
    const renamed = domain !== record.domain;
    const registry = renamed ? null : record.registry_expires_on;
    // Wyczyszczona data znaczy „bierz z rejestru”, a nietknięta zachowuje swoje źródło.
    const expires = fields.expires_on ?? registry;
    const source = !fields.expires_on ? 'whois' : fields.expires_on === record.expires_on ? record.date_source : 'manual';
    await transaction(async run => {
        const { name, email, phone, channel } = client;
        let owner = clientId;
        if (owner) await run('UPDATE domain_clients SET name=?, email=?, phone=?, channel=? WHERE id=?', [name, email, phone, channel, owner]);
        else owner = (await run('INSERT INTO domain_clients (name, email, phone, channel) VALUES (?, ?, ?, ?)', [name, email, phone, channel])).insertId;
        await run('UPDATE client_domains SET client_id=?, domain=?, service=?, price=?, note=?, expires_on=?, date_source=?, whois_enabled=? WHERE id=?', [
            owner,
            domain,
            fields.service,
            fields.price,
            fields.note,
            expires,
            source,
            fields.whois_enabled ? 1 : 0,
            record.id
        ]);
        if (renamed) {
            await run(
                'UPDATE client_domains SET registry_expires_on=NULL, registrar=NULL, check_status=NULL, check_error=NULL, checked_at=NULL, next_check_at=NULL WHERE id=?',
                [record.id]
            );
        }
        if (owner !== record.client_id) await run(dropEmptyClient, [record.client_id, record.client_id]);
        const changes = [
            renamed && `nazwa: ${domainToUnicode(domain)}`,
            expires !== record.expires_on && `termin: ${expires ? formatDay(expires) : 'z rejestru'}`
        ].filter(Boolean);
        await run("INSERT INTO domain_events (domain_id, kind, message) VALUES (?, 'edit', ?)", [record.id, changes.length ? `Zmieniono dane, ${changes.join(', ')}.` : 'Zmieniono dane.']);
    });
}

export async function setExpiry(id: number, expiresOn: string, source: 'manual' | 'whois', message: string): Promise<void> {
    await execute('UPDATE client_domains SET expires_on = ?, date_source = ? WHERE id = ?', [expiresOn, source, id]);
    await logEvent(id, 'extend', message);
}

/** Zapamiętuje stan sprzed ręcznego przedłużenia razem z wpłatą, która przy nim powstała. */
export async function rememberUndo(before: DomainRecord, to: string, payment: number | null): Promise<void> {
    const undo: UndoState = { to, from: before.expires_on, source: before.date_source, payment, at: Date.now() };
    await execute('UPDATE client_domains SET undo_state = ? WHERE id = ?', [JSON.stringify(undo), before.id]);
}

/** Cofa ostatnie ręczne przedłużenie: wraca poprzedni termin, a wpłata zapisana przy nim znika. */
export async function undoExtend(id: number): Promise<boolean> {
    const row = await selectOne<Row>(`${SELECT} WHERE d.id = ?`, [id]);
    const undo = row && undoState(row);
    if (!undo) return false;
    await transaction(async run => {
        await run('UPDATE client_domains SET expires_on = ?, date_source = ?, undo_state = NULL WHERE id = ?', [undo.from, undo.source, id]);
        if (undo.payment !== null) await run('DELETE FROM domain_payments WHERE id = ? AND domain_id = ?', [undo.payment, id]);
        const back = undo.from ? `termin znowu ${formatDay(undo.from)}` : 'domena znowu bez daty';
        await run("INSERT INTO domain_events (domain_id, kind, message) VALUES (?, 'extend', ?)", [id, `Cofnięto przedłużenie, ${back}${undo.payment !== null ? ', wpłata usunięta' : ''}.`]);
    });
    return true;
}

/** Usuwa domenę z wpłatami i historią, a klienta tylko wtedy, gdy to była jego ostatnia domena. */
export async function deleteDomain(record: DomainRecord): Promise<void> {
    await transaction(async run => {
        await run('DELETE FROM client_domains WHERE id = ?', [record.id]);
        await run(dropEmptyClient, [record.client_id, record.client_id]);
    });
}

// ---------- Ustawienia (site_settings, zmieniane w panelu) ----------

export interface DomainSettings {
    /** Adres wpisany w panelu; pusty = NOTIFICATION_EMAIL z serwera. */
    email: string;
    recipient: string;
    thresholds: number[];
    hour: number;
    reminders: boolean;
    renewalMail: boolean;
    whois: boolean;
    /** Dlaczego ostatnie przypomnienie nie wyszło; puste, gdy wszystko gra. */
    mailError: string;
    lastRun: string;
}

const PREFIX = 'domains_';

export async function getDomainSettings(): Promise<DomainSettings> {
    const rows = await select<{ key: string; value: string }>("SELECT `key`, `value` FROM site_settings WHERE `key` LIKE 'domains\\_%'");
    const saved = Object.fromEntries(rows.map(r => [r.key.slice(PREFIX.length), r.value ?? '']));
    const hour = Number(saved.hour || 8);
    return {
        email: saved.email ?? '',
        recipient: saved.email || mailer.recipientEmail || '',
        thresholds: parseThresholds(saved.thresholds) ?? [30, 14, 7, 0],
        hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 8,
        reminders: saved.reminders !== 'off',
        renewalMail: saved.renewal_mail !== 'off',
        whois: saved.whois !== 'off',
        mailError: saved.mail_error ?? '',
        lastRun: saved.last_run ?? ''
    };
}

export async function saveDomainSettings(values: Record<string, string>): Promise<void> {
    for (const [key, value] of Object.entries(values)) {
        await execute('INSERT INTO site_settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)', [PREFIX + key, value]);
    }
}

// ---------- Maile ----------

/** Dane do karty w mailu, takie same jak na karcie w panelu. */
async function mailItems(due: { record: DomainRecord; expiresOn: string }[], today: string): Promise<DomainMailItem[]> {
    const all = await listDomains();
    return due.map(({ record, expiresOn }) => ({
        name: record.name,
        domain: record.domain,
        service: record.service,
        client: record.client.name,
        email: record.client.email,
        phone: record.client.phone,
        channel: record.client.channel,
        price: record.price,
        note: record.note,
        registrar: record.registrar,
        expiresOn,
        today,
        fromRegistry: record.date_source === 'whois',
        paidUntil: record.paid_until,
        siblings: all.filter(d => d.client_id === record.client_id && d.id !== record.id).map(d => d.name)
    }));
}

/**
 * Potwierdzenie na maila, że termin w panelu się zmienił: przez rejestr albo ręcznie.
 * Gdy data została ta sama (rejestr tylko potwierdził wpisaną), nic nie wysyła.
 */
export async function mailDateChange(id: number, previous: string | null, by: 'registry' | 'panel'): Promise<void> {
    const [record, settings] = await Promise.all([getDomain(id), getDomainSettings()]);
    if (!record?.expires_on || !previous || record.expires_on === previous || !settings.renewalMail || !settings.recipient) return;
    try {
        const [item] = await mailItems([{ record, expiresOn: record.expires_on }], warsawDay());
        await mailer.sendDomainMail(settings.recipient, domainUpdatedMail(item, previous, by));
        await logEvent(id, 'mail', `Wysłano potwierdzenie nowej daty na ${settings.recipient}.`);
    } catch (error) {
        console.error('[DOMENY] Nie wysłano potwierdzenia nowej daty:', describeError(error));
        await logEvent(id, 'mail', `Mail o nowej dacie nie wyszedł: ${describeError(error)}`);
    }
}

/** Jedno zdanie o wyniku sprawdzenia: do powiadomienia w panelu i do historii. */
function checkMessage(result: LookupResult, tld: string): string {
    switch (result.status) {
        case 'ok':
            return `Rejestr podaje datę ${formatDay(result.expiresOn)}.`;
        case 'auto-renew':
            return 'Rejestr dopisał rok automatycznie, na próbę (do 45 dni). Potwierdzenie przyjdzie później, a opłaconą domenę możesz przedłużyć przyciskiem.';
        case 'no-date':
            return `Rejestr .${tld} nie podaje daty wygaśnięcia. Wpisz ją ręcznie.`;
        case 'not-found':
            return 'Rejestr nie zna tej domeny. Sprawdź nazwę (bez subdomeny) albo czy nie została zwolniona.';
        case 'error':
            return `Nie udało się sprawdzić w rejestrze: ${result.message}.`;
    }
}

// ---------- Sprawdzanie w rejestrze ----------

export interface CheckOutcome {
    ok: boolean;
    message: string;
}

/** Pyta rejestr o domenę i zapisuje wynik. Następne sprawdzenie w tle najwcześniej za 24 godziny. */
export async function checkDomain(id: number): Promise<CheckOutcome | null> {
    const asked = await getDomain(id);
    if (!asked) return null;
    const result = await lookupDomain(asked.domain);

    // Zapytanie trwa do kilkudziesięciu sekund, a w tym czasie wpis mógł się zmienić albo zniknąć.
    const record = await getDomain(id);
    if (!record || record.domain !== asked.domain) return null;

    const message = checkMessage(result, record.domain.slice(record.domain.lastIndexOf('.') + 1));
    await execute(
        `UPDATE client_domains SET check_status = ?, check_error = ?, registrar = COALESCE(?, registrar),
         checked_at = NOW(), next_check_at = DATE_ADD(NOW(), INTERVAL 24 HOUR) WHERE id = ?`,
        [result.status, result.status === 'ok' ? null : message.slice(0, 255), 'registrar' in result ? result.registrar : null, id]
    );
    if (result.status !== 'ok' && result.status !== 'auto-renew') return { ok: false, message };

    const decision = applyRegistry(record, result.expiresOn);
    await execute('UPDATE client_domains SET registry_expires_on = ?, expires_on = ?, date_source = ? WHERE id = ?', [
        result.expiresOn,
        decision.expires_on,
        decision.date_source,
        id
    ]);
    if (decision.outcome === 'same') return { ok: true, message };

    const texts = {
        first: `Data z rejestru: ${formatDay(result.expiresOn)}.`,
        renewed: `Rejestr pokazuje przedłużenie do ${formatDay(result.expiresOn)}.`,
        changed: `Rejestr zmienił datę na ${formatDay(result.expiresOn)}.`
    };
    await logEvent(id, 'whois', texts[decision.outcome]);

    // Pierwsze sprawdzenie tylko uzupełnia dane, więc nie wysyła maila o zmianie.
    if (decision.outcome !== 'first' && record.checked_at) await mailDateChange(id, record.expires_on, 'registry');
    return { ok: true, message: texts[decision.outcome] };
}

// ---------- Praca w tle ----------

/** Przerwa między zapytaniami: rejestry blokują adresy, które pytają seriami. */
const PAUSE_MS = 3000;
const BATCH = 20;
const MAIL_RETRY_MS = 30 * 60 * 1000;

async function checkWaiting(): Promise<void> {
    const waiting = await select<{ id: number }>(
        `SELECT id FROM client_domains WHERE whois_enabled = 1 AND (next_check_at IS NULL OR next_check_at <= NOW())
         ORDER BY next_check_at IS NOT NULL, next_check_at LIMIT ${BATCH}`
    );
    for (const [i, { id }] of waiting.entries()) {
        if (i) await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
        await checkDomain(id);
    }
}

/** Domeny, które doszły do nowego progu, a przypomnienie dla tej daty i progu jeszcze nie poszło. */
async function dueReminders(thresholds: number[], today: string): Promise<{ record: DomainRecord; stage: number }[]> {
    const rows = await select<Row>(`${SELECT} WHERE d.expires_on <= DATE_ADD(?, INTERVAL ? DAY) ORDER BY d.expires_on, d.domain`, [today, Math.max(...thresholds)]);
    return rows.flatMap(row => {
        const stage = reminderStage(thresholds, daysBetween(today, row.expires_on!));
        const sent = row.reminded_for === row.expires_on && row.reminded_days !== null && stage !== null && row.reminded_days <= stage;
        return stage === null || sent ? [] : [{ record: toRecord(row), stage }];
    });
}

let mailRetryAt = 0;

/** Raz dziennie, od godziny z ustawień: jeden mail ze wszystkimi domenami, które doszły do progu. */
async function sendReminders(settings: DomainSettings): Promise<void> {
    const today = warsawDay();
    if (!settings.reminders || !settings.recipient || settings.lastRun === today || warsawHour() < settings.hour || Date.now() < mailRetryAt) return;

    let due = await dueReminders(settings.thresholds, today);
    // Świeża data przed wysłaniem: domena przedłużona wczoraj wieczorem nie wywoła fałszywego alarmu.
    const stale = due.filter(({ record }) => settings.whois && record.whois_enabled && (!record.checked_at || Date.now() - record.checked_at.getTime() > 60 * 60 * 1000));
    for (const [i, { record }] of stale.entries()) {
        if (i) await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
        await checkDomain(record.id);
    }
    if (stale.length) due = await dueReminders(settings.thresholds, today);

    if (due.length) {
        try {
            const items = await mailItems(due.map(({ record }) => ({ record, expiresOn: record.expires_on! })), today);
            await mailer.sendDomainMail(settings.recipient, domainReminderMail(items));
        } catch (error) {
            const reason = describeError(error);
            console.error('[DOMENY] Przypomnienie nie wyszło, kolejna próba za 30 minut:', reason);
            mailRetryAt = Date.now() + MAIL_RETRY_MS;
            await saveDomainSettings({ mail_error: reason.slice(0, 300) });
            return;
        }
        for (const { record, stage } of due) {
            await execute('UPDATE client_domains SET reminded_for = ?, reminded_days = ? WHERE id = ?', [record.expires_on, stage, record.id]);
            await logEvent(record.id, 'mail', `Wysłano przypomnienie na ${settings.recipient}.`);
        }
    }
    await saveDomainSettings({ last_run: today, mail_error: '' });
}

let ticking = false;

/** Blokady są wspólne dla całego serwera MariaDB, więc nazwa zawiera bazę. */
const LOCK = "LEFT(CONCAT('wt_domains_', DATABASE()), 64)";

/** Wywoływane co kilka minut z server/index.ts. */
export async function domainsTick(): Promise<void> {
    if (ticking) return;
    ticking = true;
    let conn: PoolConnection | null = null;
    try {
        // Dwie instancje na jednej bazie (np. beta obok produkcji) nie mogą wysłać tego samego maila dwa razy.
        conn = await pool.getConnection();
        const [rows] = await conn.query<RowDataPacket[]>(`SELECT GET_LOCK(${LOCK}, 0) AS acquired`);
        if (rows[0]?.acquired !== 1) return;
        try {
            const settings = await getDomainSettings();
            await sendReminders(settings);
            if (settings.whois) await checkWaiting();
        } finally {
            await conn.query(`SELECT RELEASE_LOCK(${LOCK})`).catch(() => {});
        }
    } catch (error) {
        console.error('[DOMENY] Błąd pracy w tle:', describeError(error));
    } finally {
        conn?.release();
        ticking = false;
    }
}
