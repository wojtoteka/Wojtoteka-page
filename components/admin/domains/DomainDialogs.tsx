'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { api } from '@/lib/client/api';
import { formatFullDate, plural } from '@/lib/client/format';
import { useFeedback } from '@/components/panel/Feedback';
import { useResource } from '@/components/panel/hooks';
import { LoadError, ui } from '@/components/panel/ui';
import { CHANNELS, SERVICES, addYears, formatDay, formatPrice, parseNotes, suggestPaidUntil, type Channel } from '@/lib/domains/rules';
import type { DomainSettings } from '@/lib/domains/store';
import admin from '../admin.module.css';
import styles from './domains.module.css';
import { API, LOGIN, clientLabel, type Client, type Domain } from './shared';

// ---------- Okno i wysyłanie formularza ----------

function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        if (dialog && !dialog.open) dialog.showModal();
    }, []);
    return (
        <dialog ref={ref} className={`${admin.dialog} ${wide ? admin.dialogWide : ''} ${styles.modal}`} onClose={onClose} aria-labelledby="domain-dialog-title">
            <div className={styles.modalHead}>
                <h2 id="domain-dialog-title" className={styles.modalTitle}>
                    {title}
                </h2>
                <button type="button" className={styles.iconButton} onClick={() => ref.current?.close()} aria-label="Zamknij" title="Zamknij">
                    <Icon name="close" size={18} />
                </button>
            </div>
            {children}
        </dialog>
    );
}

/** Wysyła formularz; błąd zostaje w oknie, bo powiadomienie schowałoby się pod nim. */
function useSubmit(onDone: (data: { message?: string; ids?: number[] }) => void) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    async function send(path: string, method: 'POST' | 'PATCH' | 'PUT', json: unknown) {
        setBusy(true);
        setError('');
        const result = await api<{ ids?: number[] }>(API + path, { method, loginPath: LOGIN, json });
        setBusy(false);
        if (result.ok) onDone(result.data);
        else setError(result.data.message || 'Nie udało się zapisać.');
    }
    return { busy, error, send };
}

function FormEnd({ busy, error, icon, label, busyLabel = 'Zapisywanie...', disabled, children }: {
    busy: boolean;
    error: string;
    icon: IconName;
    label: string;
    busyLabel?: string;
    disabled?: boolean;
    children?: React.ReactNode;
}) {
    return (
        <>
            {error && (
                <p className="notice notice-error" role="alert">
                    {error}
                </p>
            )}
            <div className={ui.formActions}>
                <button type="submit" className="btn btn-primary" disabled={busy || disabled}>
                    <Icon name={icon} size={20} />
                    {busy ? busyLabel : label}
                </button>
                {children}
            </div>
        </>
    );
}

type Done = (data: { message?: string; ids?: number[] }) => void;

// ---------- Dodawanie i edycja ----------

function Section({ number, title, children }: { number: string; title: string; children: React.ReactNode }) {
    return (
        <fieldset className={styles.section}>
            <legend className="v2-label">
                <b>[{number}]</b> {title}
            </legend>
            {children}
        </fieldset>
    );
}

export function DomainDialog({ domain, clients, domains, forClient, onDone, onClose }: {
    domain: Domain | null;
    clients: Client[];
    domains: Domain[];
    /** Klient wybrany z góry, gdy dodajemy mu kolejną domenę. */
    forClient: number | null;
    onDone: Done;
    onClose: () => void;
}) {
    const { busy, error, send } = useSubmit(onDone);
    const [clientId, setClientId] = useState(String(domain?.client_id ?? forClient ?? ''));
    const client = clients.find(c => String(c.id) === clientId);
    const shared = client ? domains.filter(d => d.client_id === client.id && d.id !== domain?.id).map(d => d.name) : [];

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void send(domain ? `/${domain.id}` : '', domain ? 'PATCH' : 'POST', {
            domains: form.get('domains'),
            client_id: clientId || null,
            client: { name: form.get('name'), email: form.get('email'), phone: form.get('phone'), channel: form.get('channel') },
            expires_on: form.get('expires_on') || null,
            service: form.get('service'),
            price: form.get('price'),
            note: form.get('note'),
            whois_enabled: form.get('whois_enabled') === 'on'
        });
    }

    return (
        <Modal title={domain ? `Edytuj ${domain.name}` : 'Nowa domena'} wide onClose={onClose}>
            <form className={admin.dialogForm} onSubmit={submit}>
                <Section number="01" title="Domena">
                    <div className="field">
                        <label htmlFor="dom-domains">Nazwa domeny</label>
                        <input id="dom-domains" name="domains" className="input" required maxLength={2000} defaultValue={domain?.name} placeholder="klient.pl" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
                        {!domain && <p className="hint">Strona ma kilka domen? Wpisz je po przecinku: klient.pl, klient.eu. Każda będzie mieć własny termin, a cena zapisze się przy pierwszej.</p>}
                    </div>
                    <div className={ui.grid2}>
                        <div className="field">
                            <label htmlFor="dom-service">Usługa (opcjonalnie)</label>
                            <input id="dom-service" name="service" className="input" list="dom-services" maxLength={100} defaultValue={domain?.service} placeholder="Domena + hosting" autoComplete="off" />
                            <datalist id="dom-services">
                                {SERVICES.map(service => (
                                    <option key={service} value={service} />
                                ))}
                            </datalist>
                        </div>
                        <div className="field">
                            <label htmlFor="dom-price">Cena za rok, zł (opcjonalnie)</label>
                            <input id="dom-price" name="price" className="input" inputMode="decimal" maxLength={12} defaultValue={domain?.price?.toString().replace('.', ',') ?? ''} placeholder="120" />
                        </div>
                    </div>
                    <div className="field">
                        <label htmlFor="dom-expires">Data końca (opcjonalnie)</label>
                        <input id="dom-expires" name="expires_on" type="date" className="input" min="2000-01-01" max="2100-12-31" defaultValue={domain?.expires_on ?? ''} />
                        <p className="hint">Puste pole: datę podstawi rejestr domen (WHOIS). Rejestr .eu zwykle jej nie podaje, więc tam wpisz ją ręcznie.</p>
                    </div>
                    <label className="check">
                        <input type="checkbox" name="whois_enabled" defaultChecked={domain?.whois_enabled ?? true} /> Sprawdzaj w rejestrze raz na dobę
                    </label>
                </Section>

                <Section number="02" title="Klient">
                    {clients.length > 0 && (
                        <div className="field">
                            <label htmlFor="dom-client">Wybierz z listy albo dodaj nowego</label>
                            <select id="dom-client" className="select" value={clientId} onChange={event => setClientId(event.target.value)}>
                                <option value="">Nowy klient</option>
                                {clients.map(c => (
                                    <option key={c.id} value={c.id}>
                                        {clientLabel(c, domains.find(d => d.client_id === c.id)?.name)}
                                    </option>
                                ))}
                            </select>
                            {shared.length > 0 && <p className="hint">Zmiana kontaktu obejmie też: {shared.join(', ')}.</p>}
                        </div>
                    )}
                    {/* Klucz podmienia pola na dane wybranego klienta. */}
                    <div key={clientId} className={ui.grid2}>
                        <div className="field">
                            <label htmlFor="dom-name">Imię albo firma (opcjonalnie)</label>
                            <input id="dom-name" name="name" className="input" maxLength={255} defaultValue={client?.name} autoComplete="off" />
                        </div>
                        <div className="field">
                            <label htmlFor="dom-channel">Najlepszy kontakt</label>
                            <select id="dom-channel" name="channel" className="select" defaultValue={client?.channel ?? ''}>
                                {(Object.keys(CHANNELS) as Channel[]).map(key => (
                                    <option key={key} value={key}>
                                        {CHANNELS[key]}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="field">
                            <label htmlFor="dom-email">Email (opcjonalnie)</label>
                            <input id="dom-email" name="email" type="email" className="input" maxLength={255} defaultValue={client?.email} autoComplete="off" />
                        </div>
                        <div className="field">
                            <label htmlFor="dom-phone">Telefon (opcjonalnie)</label>
                            <input id="dom-phone" name="phone" type="tel" className="input" maxLength={30} defaultValue={client?.phone} autoComplete="off" />
                        </div>
                    </div>
                </Section>

                <Section number="03" title="Notatka">
                    <textarea name="note" className={`textarea ${styles.shortArea}`} rows={2} maxLength={1000} defaultValue={domain?.note} aria-label="Notatka (opcjonalnie)" placeholder="np. faktura na spółkę, pisać po 16" />
                </Section>
                <FormEnd busy={busy} error={error} icon={domain ? 'check' : 'plus'} label={domain ? 'Zapisz zmiany' : 'Dodaj'} />
            </form>
        </Modal>
    );
}

// ---------- Przedłużenie ----------

type Term = '1' | '2' | 'date' | 'registry';

export function ExtendDialog({ domain, initial, onDone, onClose }: { domain: Domain; initial: Term; onDone: Done; onClose: () => void }) {
    const { busy, error, send } = useSubmit(onDone);
    const [term, setTerm] = useState<Term>(initial);
    const [date, setDate] = useState('');
    const [paid, setPaid] = useState(false);
    const [amount, setAmount] = useState<string | null>(null);
    const registry = domain.registry_expires_on !== domain.expires_on ? domain.registry_expires_on : null;
    const options: { value: Term; label: string; day: string | null }[] = [
        ...(domain.expires_on
            ? ([
                  { value: '1', label: '+1 rok', day: addYears(domain.expires_on, 1) },
                  { value: '2', label: '+2 lata', day: addYears(domain.expires_on, 2) }
              ] as const)
            : []),
        ...(registry ? [{ value: 'registry' as const, label: 'Data z rejestru', day: registry }] : []),
        { value: 'date', label: 'Inna data', day: null }
    ];
    const years = term === '2' ? 2 : 1;
    const amountValue = amount ?? (domain.price === null ? '' : String(domain.price * years).replace('.', ','));

    function submit(event: FormEvent) {
        event.preventDefault();
        void send(`/${domain.id}/extend`, 'POST', {
            ...(term === 'registry' ? { registry: true } : term === 'date' ? { date } : { years }),
            amount: paid ? amountValue : ''
        });
    }

    return (
        <Modal title={`Przedłuż ${domain.name}`} onClose={onClose}>
            <form className={admin.dialogForm} onSubmit={submit}>
                <p className="muted">{domain.expires_on ? `Teraz: ${formatDay(domain.expires_on)}` : 'Ta domena nie ma jeszcze daty.'}</p>
                <fieldset className={ui.fieldset}>
                    <legend>Nowy termin</legend>
                    <div className={styles.terms}>
                        {options.map(option => (
                            <label key={option.value} className={styles.term}>
                                <input type="radio" name="term" checked={term === option.value} onChange={() => setTerm(option.value)} />
                                <strong>{option.label}</strong>
                                {option.day && <span>{formatDay(option.day)}</span>}
                            </label>
                        ))}
                    </div>
                </fieldset>
                {term === 'date' && (
                    <div className="field">
                        <label htmlFor="ext-date">Data końca</label>
                        <input id="ext-date" type="date" className="input" required min="2000-01-01" max="2100-12-31" value={date} onChange={event => setDate(event.target.value)} />
                    </div>
                )}
                <label className="check">
                    <input type="checkbox" checked={paid} onChange={event => setPaid(event.target.checked)} /> Klient zapłacił, zapisz też wpłatę
                </label>
                {paid && (
                    <div className="field">
                        <label htmlFor="ext-amount">Kwota, zł</label>
                        <input id="ext-amount" className="input" inputMode="decimal" required maxLength={12} value={amountValue} onChange={event => setAmount(event.target.value)} />
                    </div>
                )}
                <p className="hint">Zmienia tylko termin w panelu. Samą domenę przedłużasz u rejestratora{domain.registrar ? ` (${domain.registrar})` : ''}.</p>
                <FormEnd busy={busy} error={error} icon="calendar" label="Zapisz termin" />
            </form>
        </Modal>
    );
}

// ---------- Wpłata ----------

export function PaymentDialog({ domain, today, onDone, onClose }: { domain: Domain; today: string; onDone: Done; onClose: () => void }) {
    const { busy, error, send } = useSubmit(onDone);

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        void send(`/${domain.id}/payments`, 'POST', Object.fromEntries(new FormData(event.currentTarget)));
    }

    return (
        <Modal title={`Wpłata za ${domain.name}`} onClose={onClose}>
            <form className={admin.dialogForm} onSubmit={submit}>
                <div className={ui.grid2}>
                    <div className="field">
                        <label htmlFor="pay-amount">Kwota, zł</label>
                        <input id="pay-amount" name="amount" className="input" inputMode="decimal" required maxLength={12} defaultValue={domain.price?.toString().replace('.', ',')} autoFocus />
                    </div>
                    <div className="field">
                        <label htmlFor="pay-on">Data wpłaty</label>
                        <input id="pay-on" name="paid_on" type="date" className="input" required min="2000-01-01" max="2100-12-31" defaultValue={today} />
                    </div>
                </div>
                <div className="field">
                    <label htmlFor="pay-until">Opłacone do</label>
                    <input id="pay-until" name="paid_until" type="date" className="input" required min="2000-01-01" max="2100-12-31" defaultValue={suggestPaidUntil(domain.paid_until, domain.expires_on, today)} />
                    <p className="hint">Gdy termin domeny przejdzie na kolejny rok, panel sam oznaczy ją „do zapłaty”.</p>
                </div>
                <div className="field">
                    <label htmlFor="pay-note">Notatka (opcjonalnie)</label>
                    <input id="pay-note" name="note" className="input" maxLength={255} placeholder="np. przelew, faktura 12/2027" />
                </div>
                <FormEnd busy={busy} error={error} icon="card" label="Zapisz wpłatę" />
            </form>
        </Modal>
    );
}

// ---------- Historia ----------

interface History {
    payments: { id: number; amount: number; paid_on: string; paid_until: string; note: string }[];
    events: { id: number; kind: string; message: string; created_at: string }[];
}

const EVENT_ICONS: Record<string, IconName> = { add: 'plus', edit: 'pencil', extend: 'calendar', whois: 'globe', mail: 'mail', payment: 'card' };

export function HistoryDialog({ domain, onChanged, onClose }: { domain: Domain; onChanged: () => void; onClose: () => void }) {
    const { data, error, reload } = useResource<History>(`${API}/${domain.id}/history`, LOGIN);
    const { confirm, toast } = useFeedback();

    async function remove(payment: History['payments'][number]) {
        if (!(await confirm({ title: `Usunąć wpłatę ${formatPrice(payment.amount)}?`, confirmLabel: 'Usuń wpłatę', danger: true }))) return;
        const result = await api(`${API}/${domain.id}/payments/${payment.id}`, { method: 'DELETE', loginPath: LOGIN });
        toast(result.data.message || 'Gotowe.', result.ok ? 'ok' : 'error');
        void reload();
        onChanged();
    }

    return (
        <Modal title={`Historia ${domain.name}`} onClose={onClose}>
            {error && <LoadError message={error} onRetry={reload} />}
            {!data && !error && <p className="muted">Wczytywanie...</p>}
            {data && (
                <div className={styles.history}>
                    <h3>Wpłaty</h3>
                    {data.payments.length === 0 ? (
                        <p className="muted">Nie ma jeszcze zapisanych wpłat.</p>
                    ) : (
                        <ul role="list">
                            {data.payments.map(payment => (
                                <li key={payment.id} className={styles.payment}>
                                    <strong>{formatPrice(payment.amount)}</strong>
                                    <span>
                                        {formatDay(payment.paid_on)}, opłacone do {formatDay(payment.paid_until)}
                                        {payment.note && `. ${payment.note}`}
                                    </span>
                                    <button type="button" className={styles.iconButton} onClick={() => remove(payment)} aria-label={`Usuń wpłatę ${formatPrice(payment.amount)}`} title="Usuń wpłatę">
                                        <Icon name="trash" size={16} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <h3>Co się działo</h3>
                    <ol role="list">
                        {data.events.map(event => (
                            <li key={event.id} className={styles.event}>
                                <Icon name={EVENT_ICONS[event.kind] ?? 'clock'} size={16} />
                                <span>
                                    {event.message}
                                    <small>{formatFullDate(event.created_at)}</small>
                                </span>
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </Modal>
    );
}

// ---------- Import z notatnika ----------

export function ImportDialog({ onDone, onClose }: { onDone: Done; onClose: () => void }) {
    const { busy, error, send } = useSubmit(onDone);
    const [text, setText] = useState('');
    const rows = useMemo(() => parseNotes(text), [text]);
    const count = rows.reduce((sum, row) => sum + row.domains.length, 0);

    return (
        <Modal title="Wklej z notatnika" wide onClose={onClose}>
            <form
                className={admin.dialogForm}
                onSubmit={event => {
                    event.preventDefault();
                    void send('/import', 'POST', { text });
                }}
            >
                <div className="field">
                    <label htmlFor="imp-text">Każda strona w osobnym wierszu</label>
                    <textarea
                        id="imp-text"
                        className={`textarea ${styles.importArea}`}
                        rows={6}
                        value={text}
                        onChange={event => setText(event.target.value)}
                        placeholder={'klient.pl - 12.03.2027 - 120 zł - jan@klient.pl - kontakt whatsapp\nsklep.pl, sklep.eu - 1.06.2027 - 250 - 600 100 200'}
                        autoFocus
                    />
                    <p className="hint">Domena - data odnowienia - cena - kontakt - notatka. Brak daty uzupełni rejestr.</p>
                </div>
                {rows.length > 0 && (
                    <ul role="list" className={styles.preview} aria-label="Podgląd">
                        {rows.map(({ raw, domains, client, fields }, i) => (
                            <li key={i} data-bad={domains.length === 0 || undefined}>
                                <Icon name={domains.length ? 'check' : 'close'} size={16} />
                                {domains.length ? (
                                    <span>
                                        <strong>{domains.join(', ')}</strong>
                                        {[
                                            fields.expires_on ? formatDay(fields.expires_on) : 'data z rejestru',
                                            fields.price !== null && formatPrice(fields.price),
                                            client.email,
                                            client.phone,
                                            client.channel && CHANNELS[client.channel],
                                            fields.note && `„${fields.note}”`
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </span>
                                ) : (
                                    <span>
                                        <strong>Pomijam, brak domeny</strong>
                                        {raw}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
                <FormEnd busy={busy} error={error} icon="plus" label={count ? `Dodaj ${count} ${plural(count, 'domenę', 'domeny', 'domen')}` : 'Dodaj'} busyLabel="Dodawanie..." disabled={count === 0} />
            </form>
        </Modal>
    );
}

// ---------- Ustawienia ----------

export function SettingsDialog({ settings, onDone, onClose }: { settings: DomainSettings; onDone: Done; onClose: () => void }) {
    const { busy, error, send } = useSubmit(onDone);
    const [test, setTest] = useState<{ busy: boolean; text: string; ok: boolean }>({ busy: false, text: '', ok: true });
    const fallback = settings.email ? '' : settings.recipient;

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void send('/settings', 'PUT', {
            email: form.get('email'),
            thresholds: form.get('thresholds'),
            hour: Number(form.get('hour')),
            reminders: form.has('reminders'),
            renewalMail: form.has('renewalMail'),
            whois: form.has('whois')
        });
    }

    async function sendTest() {
        setTest({ busy: true, text: '', ok: true });
        const result = await api(`${API}/settings/test`, { method: 'POST', loginPath: LOGIN });
        setTest({ busy: false, text: result.data.message || (result.ok ? 'Wysłano.' : 'Nie wysłano.'), ok: result.ok });
    }

    return (
        <Modal title="Ustawienia przypomnień" onClose={onClose}>
            <form className={admin.dialogForm} onSubmit={submit}>
                <div className="field">
                    <label htmlFor="set-email">Na jaki adres wysyłać</label>
                    <input id="set-email" name="email" type="email" className="input" maxLength={255} defaultValue={settings.email} placeholder={fallback || 'ty@example.com'} />
                    {fallback && <p className="hint">Puste pole: maile idą na {fallback}, tak jak wiadomości z formularza.</p>}
                </div>
                <div className={ui.grid2}>
                    <div className="field">
                        <label htmlFor="set-days">Ile dni przed końcem</label>
                        <input id="set-days" name="thresholds" className="input" required maxLength={60} defaultValue={settings.thresholds.join(', ')} />
                        <p className="hint">Po przecinku. 0 to dzień wygaśnięcia.</p>
                    </div>
                    <div className="field">
                        <label htmlFor="set-hour">Od której godziny</label>
                        <select id="set-hour" name="hour" className="select" defaultValue={settings.hour}>
                            {Array.from({ length: 24 }, (_, hour) => (
                                <option key={hour} value={hour}>
                                    {hour}:00
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
                <fieldset className={ui.fieldset}>
                    <legend>Co ma działać</legend>
                    <label className="check">
                        <input type="checkbox" name="reminders" defaultChecked={settings.reminders} /> Mail z przypomnieniem
                    </label>
                    <label className="check">
                        <input type="checkbox" name="renewalMail" defaultChecked={settings.renewalMail} /> Mail, gdy domena została przedłużona
                    </label>
                    <label className="check">
                        <input type="checkbox" name="whois" defaultChecked={settings.whois} /> Sprawdzanie w rejestrze, każda domena raz na dobę
                    </label>
                </fieldset>
                {test.text && (
                    <p className={`notice ${test.ok ? '' : 'notice-error'}`} role="status">
                        {test.text}
                    </p>
                )}
                <FormEnd busy={busy} error={error} icon="check" label="Zapisz">
                    <button type="button" className="btn btn-ghost" onClick={sendTest} disabled={test.busy}>
                        <Icon name="send" size={18} />
                        {test.busy ? 'Wysyłanie...' : 'Wyślij test'}
                    </button>
                </FormEnd>
                <p className="hint">Test idzie na zapisany adres, więc po zmianie najpierw kliknij „Zapisz”.</p>
            </form>
        </Modal>
    );
}
