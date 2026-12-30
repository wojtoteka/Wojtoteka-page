import { Router, type NextFunction, type Request, type Response } from 'express';
import { execute } from '@/lib/db';
import { describeError } from '@/lib/errors';
import { domainTestMail } from '@/lib/mail-templates';
import { mailer } from '@/lib/mailer';
import { EMAIL_REGEX } from '@/lib/security';
import { addYears, clientInput, domainInput, formatDay, formatPrice, isDay, normalizeDomain, parseNotes, parsePrice, parseThresholds, splitDomains, warsawDay } from '@/lib/domains/rules';
import {
    checkDomain,
    clientExists,
    createDomains,
    deleteDomain,
    domainsTick,
    domainHistory,
    findClient,
    getDomain,
    getDomainSettings,
    listClients,
    listDomains,
    logEvent,
    mailDateChange,
    rememberUndo,
    saveDomainSettings,
    setExpiry,
    takenDomains,
    undoExtend,
    updateDomain,
    type DomainRecord
} from '@/lib/domains/store';
import { requireAdmin } from '@/server/auth';
import { idParam, limits, str, validateOrigin, verifyCsrf } from '@/server/middleware';

// Domeny klientów (/admin/domeny): terminy, przedłużenia, wpłaty i ustawienia przypomnień.
// Sprawdzanie w rejestrze i maile w tle: lib/domains/store.ts.

export const domainsRouter = Router();

domainsRouter.use(limits.domainsAdmin, requireAdmin, validateOrigin, (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    return verifyCsrf(req, res, next);
});

/** Błąd do pokazania w panelu wprost. */
class InputError extends Error {
    constructor(message: string, readonly status = 400) {
        super(message);
    }
}

function handler(fn: (req: Request, res: Response) => Promise<void>) {
    return async (req: Request, res: Response): Promise<void> => {
        try {
            await fn(req, res);
        } catch (error) {
            if (error instanceof InputError) {
                res.status(error.status).json({ message: error.message });
            } else if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
                res.status(409).json({ message: 'Ta domena już jest na liście.' });
            } else {
                console.error(`[DOMENY] ${req.method} ${req.path}:`, error);
                res.status(500).json({ message: 'Błąd serwera. Zmiany nie zostały zapisane.' });
            }
        }
    };
}

function checked<T>(result: { ok: false; message: string } | { ok: true; value: T }): T {
    if (!result.ok) throw new InputError(result.message);
    return result.value;
}

async function record(req: Request): Promise<DomainRecord> {
    const id = idParam(req);
    const found = id ? await getDomain(id) : null;
    if (!found) throw new InputError('Nie ma takiej domeny. Odśwież listę.', 404);
    return found;
}

async function clientId(value: unknown): Promise<number | null> {
    if (value === null || value === undefined || value === '') return null;
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0 || !(await clientExists(id))) throw new InputError('Nie ma takiego klienta. Odśwież listę.');
    return id;
}

// ---------- Lista ----------

domainsRouter.get(
    '/',
    handler(async (_req, res) => {
        const [domains, clients, settings] = await Promise.all([listDomains(), listClients(), getDomainSettings()]);
        res.json({ today: warsawDay(), domains, clients, settings });
    })
);

domainsRouter.get(
    '/:id/history',
    handler(async (req, res) => {
        res.json(await domainHistory((await record(req)).id));
    })
);

// ---------- Dodawanie, edycja, usuwanie ----------

domainsRouter.post(
    '/',
    handler(async (req, res) => {
        const domains = splitDomains(req.body.domains);
        if (!domains) throw new InputError('Podaj nazwę domeny, np. klient.pl. Kilka domen oddziel przecinkiem.');
        const client = checked(clientInput(req.body.client));
        const fields = checked(domainInput(req.body));
        const taken = await takenDomains(domains);
        if (taken.length) throw new InputError(`Już na liście: ${taken.join(', ')}.`, 409);
        const ids = await createDomains(domains, await clientId(req.body.client_id), client, fields);
        res.status(201).json({ message: ids.length === 1 ? 'Domena dodana.' : `Dodane domeny: ${ids.length}.`, ids: fields.whois_enabled ? ids : [] });
    })
);

domainsRouter.post(
    '/import',
    handler(async (req, res) => {
        const rows = parseNotes(str(req.body.text)).filter(row => row.domains.length);
        if (rows.length === 0) throw new InputError('Nie znalazłem żadnej domeny. Każdy wiersz zacznij od nazwy, np. klient.pl.');
        const skipped: string[] = [];
        let added = 0;
        for (const row of rows) {
            const taken = await takenDomains(row.domains);
            skipped.push(...taken);
            // Sprawdzenie po każdym wierszu: ta sama domena mogła stać w notatniku dwa razy.
            const fresh = taken.length ? row.domains.filter(d => !taken.includes(d)) : row.domains;
            if (fresh.length === 0) continue;
            // Pola wyczytane z notatnika przechodzą tę samą kontrolę co formularz; co nie pasuje, zostaje puste.
            const input = clientInput(row.client);
            const client = input.ok ? input.value : { ...row.client, email: '', phone: '' };
            const owner = await findClient(client);
            added += (await createDomains(fresh, owner, owner ? null : client, row.fields)).length;
        }
        // Nowe domeny sprawdzamy od razu, bez czekania na następny obieg w tle.
        if (added) void domainsTick();
        const note = skipped.length ? ` Pominięte, bo już były: ${skipped.join(', ')}.` : '';
        res.status(201).json({ message: added ? `Dodane domeny: ${added}. Rejestr sprawdzi je w tle.${note}` : `Nic nowego.${note}`, added });
    })
);

domainsRouter.patch(
    '/:id',
    handler(async (req, res) => {
        const current = await record(req);
        const domain = normalizeDomain(req.body.domains);
        if (!domain) throw new InputError('Podaj jedną nazwę domeny, np. klient.pl.');
        const client = checked(clientInput(req.body.client));
        const fields = checked(domainInput(req.body));
        if ((await takenDomains([domain], current.id)).length) throw new InputError('Ta domena już jest na liście.', 409);
        await updateDomain(current, domain, await clientId(req.body.client_id), client, fields);
        // Poczta potrafi odpowiadać kilka sekund, a panel nie musi na nią czekać.
        if (domain === current.domain) void mailDateChange(current.id, current.expires_on, 'panel');
        const recheck = fields.whois_enabled && (domain !== current.domain || (!fields.expires_on && !current.registry_expires_on));
        res.json({ message: 'Zapisano zmiany.', ids: recheck ? [current.id] : [] });
    })
);

domainsRouter.delete(
    '/:id',
    handler(async (req, res) => {
        const current = await record(req);
        await deleteDomain(current);
        res.json({ message: `Usunięto ${current.name}.` });
    })
);

// ---------- Przedłużanie i wpłaty ----------

const MAX_AMOUNT_MESSAGE = 'Kwota to liczba, np. 120 albo 99,50.';

async function addPayment(domain: DomainRecord, amount: number, paidOn: string, paidUntil: string, note: string): Promise<number> {
    const { insertId } = await execute('INSERT INTO domain_payments (domain_id, amount, paid_on, paid_until, note) VALUES (?, ?, ?, ?, ?)', [domain.id, amount, paidOn, paidUntil, note]);
    await logEvent(domain.id, 'payment', `Wpłata ${formatPrice(amount)}, opłacone do ${formatDay(paidUntil)}.`);
    return insertId;
}

domainsRouter.post(
    '/:id/extend',
    handler(async (req, res) => {
        const current = await record(req);
        const { years, date, registry, amount } = req.body as Record<string, unknown>;

        let target: string;
        if (registry) {
            if (!current.registry_expires_on) throw new InputError('Rejestr nie podał jeszcze daty.');
            target = current.registry_expires_on;
        } else if (years === 1 || years === 2) {
            if (!current.expires_on) throw new InputError('Domena nie ma jeszcze daty. Wybierz ją ręcznie.');
            target = addYears(current.expires_on, years);
        } else {
            if (!isDay(date)) throw new InputError('Podaj poprawną datę końca.');
            target = date;
        }
        // Pusta kwota = samo przedłużenie bez wpłaty.
        const paid = parsePrice(amount);
        if (paid === undefined) throw new InputError(MAX_AMOUNT_MESSAGE);

        await setExpiry(current.id, target, registry ? 'whois' : 'manual', registry ? `Przyjęto datę z rejestru: ${formatDay(target)}.` : `Ustawiono termin na ${formatDay(target)}.`);
        const payment = paid === null ? null : await addPayment(current, paid, warsawDay(), target, '');
        await rememberUndo(current, target, payment);
        void mailDateChange(current.id, current.expires_on, 'panel');
        // Świeży wynik z rejestru od razu pokaże, czy domena jest tam przedłużona.
        const { whois } = await getDomainSettings();
        res.json({
            message: `${current.name}: termin ${formatDay(target)}${paid !== null ? `, wpłata ${formatPrice(paid)}` : ''}.`,
            ids: whois && current.whois_enabled && !registry ? [current.id] : []
        });
    })
);

domainsRouter.post(
    '/:id/undo',
    handler(async (req, res) => {
        const current = await record(req);
        if (!(await undoExtend(current.id))) throw new InputError('Tego przedłużenia nie da się już cofnąć. Popraw datę w edycji domeny.', 409);
        void mailDateChange(current.id, current.expires_on, 'panel');
        res.json({ message: `${current.name}: przedłużenie cofnięte.` });
    })
);

domainsRouter.post(
    '/:id/payments',
    handler(async (req, res) => {
        const current = await record(req);
        const amount = parsePrice(req.body.amount);
        if (typeof amount !== 'number') throw new InputError(MAX_AMOUNT_MESSAGE);
        const { paid_on: paidOn, paid_until: paidUntil } = req.body as Record<string, unknown>;
        if (!isDay(paidOn)) throw new InputError('Podaj poprawną datę wpłaty.');
        if (!isDay(paidUntil)) throw new InputError('Podaj, do kiedy jest opłacone.');
        await addPayment(current, amount, paidOn, paidUntil, str(req.body.note).trim().slice(0, 255));
        res.status(201).json({ message: `Zapisano wpłatę ${formatPrice(amount)}.` });
    })
);

domainsRouter.delete(
    '/:id/payments/:paymentId',
    handler(async (req, res) => {
        const current = await record(req);
        const result = await execute('DELETE FROM domain_payments WHERE id = ? AND domain_id = ?', [idParam(req, 'paymentId'), current.id]);
        if (result.affectedRows === 0) throw new InputError('Nie ma takiej wpłaty.', 404);
        await logEvent(current.id, 'payment', 'Usunięto wpłatę.');
        res.json({ message: 'Wpłata usunięta.' });
    })
);

domainsRouter.post(
    '/:id/check',
    handler(async (req, res) => {
        const current = await record(req);
        const outcome = await checkDomain(current.id);
        if (!outcome) throw new InputError('Domena zmieniła się w trakcie sprawdzania. Odśwież listę.', 409);
        res.json(outcome);
    })
);

// ---------- Ustawienia ----------

domainsRouter.put(
    '/settings',
    handler(async (req, res) => {
        const email = str(req.body.email).trim();
        if (email && !EMAIL_REGEX.test(email)) throw new InputError('Adres do przypomnień wygląda na niepełny.');
        const thresholds = parseThresholds(req.body.thresholds);
        if (!thresholds) throw new InputError('Dni to liczby od 0 do 365, np. 30, 14, 7, 0.');
        const hour = Number(req.body.hour);
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new InputError('Wybierz godzinę od 0 do 23.');
        const flag = (value: unknown) => (value ? 'on' : 'off');
        await saveDomainSettings({
            email: email.slice(0, 255),
            thresholds: thresholds.join(', '),
            hour: String(hour),
            reminders: flag(req.body.reminders),
            renewal_mail: flag(req.body.renewalMail),
            whois: flag(req.body.whois)
        });
        res.json({ message: 'Ustawienia zapisane.' });
    })
);

domainsRouter.post(
    '/settings/test',
    limits.sendEmail,
    handler(async (_req, res) => {
        const settings = await getDomainSettings();
        if (!settings.recipient) throw new InputError('Najpierw zapisz adres, na który mają przychodzić przypomnienia.');
        try {
            await mailer.sendDomainMail(settings.recipient, domainTestMail(settings.thresholds, settings.hour));
        } catch (error) {
            throw new InputError(`Mail nie wyszedł: ${describeError(error)}`, 502);
        }
        res.json({ message: `Testowy mail poszedł na ${settings.recipient}.` });
    })
);
