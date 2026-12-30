'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { api } from '@/lib/client/api';
import { formatDate, plural } from '@/lib/client/format';
import { useFeedback } from '@/components/panel/Feedback';
import { includesAny, useFilteredList, useResource } from '@/components/panel/hooks';
import { notifyPanelChanged } from '@/components/panel/PanelShell';
import { Empty, LoadError, Pager, PanelHeader, RefreshButton, SearchBox, Tag, ui } from '@/components/panel/ui';
import { CHANNELS, SOON_DAYS, contactLinks, daysBetween, domainState, expiryText, formatDay, formatPrice, paymentState } from '@/lib/domains/rules';
import { DomainDialog, ExtendDialog, HistoryDialog, ImportDialog, PaymentDialog, SettingsDialog } from './DomainDialogs';
import styles from './domains.module.css';
import { API, LOGIN, type Domain, type DomainsData } from './shared';

type Filter = 'all' | 'soon' | 'expired' | 'due' | 'unknown';

type Open =
    | { kind: 'form'; domain: Domain | null; forClient: number | null }
    | { kind: 'extend'; domain: Domain; term: '1' | '2' | 'date' }
    | { kind: 'payment' | 'history'; domain: Domain }
    | { kind: 'import' | 'settings' };

const TILES: { key: Filter; label: string; icon: IconName }[] = [
    { key: 'all', label: 'Wszystkie', icon: 'globe' },
    { key: 'soon', label: `Do ${SOON_DAYS} dni`, icon: 'clock' },
    { key: 'expired', label: 'Wygasłe', icon: 'bell' },
    { key: 'due', label: 'Do zapłaty', icon: 'card' },
    { key: 'unknown', label: 'Bez daty', icon: 'calendar' }
];

function matches(domain: Domain, filter: Filter, today: string): boolean {
    if (filter === 'all') return true;
    if (filter === 'due') return paymentState(domain.paid_until, domain.expires_on) === 'due';
    const state = domainState(domain.expires_on, today);
    return filter === 'soon' ? state === 'soon' || state === 'urgent' : state === filter;
}

function Contacts({ domain, today }: { domain: Domain; today: string }) {
    const { email, phone, channel } = domain.client;
    const links = contactLinks({ ...domain, email, phone }, today);
    const best = (key: string) => (channel === key ? styles.best : '');
    const bestTitle = (key: string) => (channel === key ? 'Najlepszy kontakt' : undefined);
    if (!email && !phone && !channel) return <p className="muted small">Brak danych kontaktowych</p>;
    return (
        <ul role="list" className={styles.contacts}>
            {links.mail && (
                <li>
                    <a href={links.mail} className={best('email')} title={bestTitle('email')}>
                        <Icon name="mail" size={16} />
                        {email}
                    </a>
                </li>
            )}
            {links.phone && (
                <li>
                    <a href={links.phone} className={best('phone')} title={bestTitle('phone')}>
                        <Icon name="phone" size={16} />
                        {phone}
                    </a>
                </li>
            )}
            {channel === 'sms' && links.sms && (
                <li>
                    <a href={links.sms} className={styles.best} title="Najlepszy kontakt">
                        <Icon name="chat" size={16} />
                        Napisz SMS
                    </a>
                </li>
            )}
            {channel === 'whatsapp' && links.whatsapp ? (
                <li>
                    <a href={links.whatsapp} target="_blank" rel="noopener noreferrer" className={styles.best} title="Najlepszy kontakt">
                        <Icon name="whatsapp" size={16} />
                        Napisz na WhatsAppie
                    </a>
                </li>
            ) : (
                (channel === 'whatsapp' || channel === 'messenger' || (channel === 'sms' && !links.sms)) && (
                    <li>
                        <span className={styles.best}>
                            <Icon name={channel === 'whatsapp' ? 'whatsapp' : 'chat'} size={16} />
                            {CHANNELS[channel]}
                        </span>
                    </li>
                )
            )}
        </ul>
    );
}

/** Wielka liczba dni z lewej strony karty. */
function Countdown({ domain, today }: { domain: Domain; today: string }) {
    if (!domain.expires_on) {
        return (
            <p className={styles.count}>
                <strong>?</strong>
                <span>brak daty</span>
            </p>
        );
    }
    const days = daysBetween(today, domain.expires_on);
    return (
        <p className={styles.count}>
            <span className="sr-only">{expiryText(days)}</span>
            <strong aria-hidden="true">{days === 0 ? 'Dziś' : Math.abs(days)}</strong>
            <span aria-hidden="true">{days === 0 ? 'wygasa' : `${Math.abs(days) === 1 ? 'dzień' : 'dni'}${days < 0 ? ' po terminie' : ''}`}</span>
        </p>
    );
}

function RegistryNote({ domain, onUse }: { domain: Domain; onUse: () => void }) {
    const { registry_expires_on: registry, expires_on: expires, check_error: error, check_status: status } = domain;
    const ahead = registry && expires ? daysBetween(expires, registry) : 0;
    return (
        <>
            {error && (
                <p className={styles.note} data-quiet={(status === 'no-date' && !!expires) || undefined}>
                    <Icon name="globe" size={16} />
                    <span>{status === 'no-date' && expires ? 'Rejestr nie podaje daty tej domeny, więc pilnuję tej wpisanej.' : error}</span>
                </p>
            )}
            {registry && domain.whois_enabled && ahead < -2 && (
                <p className={styles.note} data-quiet>
                    <Icon name="globe" size={16} />
                    <span>W rejestrze jeszcze {formatDay(registry)}. Liczy się późniejsza data, ta z panelu.</span>
                </p>
            )}
            {registry && ahead > 2 && (
                <p className={styles.note} data-quiet>
                    <Icon name="globe" size={16} />
                    <span>
                        W rejestrze: {formatDay(registry)}.{' '}
                        <button type="button" className={ui.linkButton} onClick={onUse}>
                            Użyj tej daty
                        </button>
                    </span>
                </p>
            )}
        </>
    );
}

function DomainCard({ domain, siblings, today, index, checking, onOpen, onCheck, onUseRegistry, onUndo, onRemove, onShowClient }: {
    domain: Domain;
    /** Inne domeny tego samego klienta. */
    siblings: string[];
    today: string;
    index: number;
    checking: boolean;
    onOpen: (open: Open) => void;
    onCheck: () => void;
    onUseRegistry: () => void;
    onUndo: () => void;
    onRemove: () => void;
    onShowClient: () => void;
}) {
    const state = domainState(domain.expires_on, today);
    const payment = paymentState(domain.paid_until, domain.expires_on);
    // Ile zostało z roku: przynajmniej kreska, a po terminie cały pasek.
    const barWidth = !domain.expires_on ? 0 : state === 'expired' ? 100 : Math.min(100, Math.max(2, (daysBetween(today, domain.expires_on) / 365) * 100));
    return (
        <li className={styles.card} data-state={state} style={{ '--i': index } as CSSProperties}>
            <Countdown domain={domain} today={today} />
            <div className={styles.body}>
                <div className={styles.head}>
                    <h2 className={styles.name}>
                        <a href={`https://${domain.domain}`} target="_blank" rel="noopener noreferrer">
                            {domain.name}
                        </a>
                    </h2>
                    {domain.price !== null && <span className={styles.price}>{formatPrice(domain.price)}</span>}
                </div>

                <span className={styles.bar} aria-hidden="true">
                    <span style={{ width: `${barWidth}%` }} />
                </span>

                <p className={styles.meta}>
                    <span>
                        <Icon name="user" size={16} />
                        {domain.client.name || 'Klient bez nazwy'}
                    </span>
                    {siblings.length > 0 && (
                        <button type="button" className={ui.linkButton} onClick={onShowClient} title={siblings.join(', ')}>
                            i {siblings.length === 1 ? siblings[0] : `${siblings.length} ${plural(siblings.length, 'inna domena', 'inne domeny', 'innych domen')}`}
                        </button>
                    )}
                    <button type="button" className={ui.linkButton} onClick={() => onOpen({ kind: 'form', domain: null, forClient: domain.client_id })}>
                        dodaj kolejną
                    </button>
                </p>

                <p className={styles.meta}>
                    <span>
                        <Icon name="calendar" size={16} />
                        {domain.expires_on ? formatDay(domain.expires_on) : 'czekam na datę'}
                    </span>
                    {domain.expires_on && <span>{domain.date_source === 'whois' ? 'z rejestru' : 'wpisana ręcznie'}</span>}
                    {domain.registrar && <span>{domain.registrar}</span>}
                    <span aria-live="polite">
                        {checking ? 'sprawdzam w rejestrze...' : !domain.whois_enabled ? 'bez sprawdzania w rejestrze' : domain.checked_at ? `sprawdzona ${formatDate(domain.checked_at)}` : 'czeka na sprawdzenie'}
                    </span>
                </p>

                <div className={ui.tags}>
                    {domain.service && <Tag tone="muted">{domain.service}</Tag>}
                    {state === 'expired' && <Tag tone="warn">Wygasła</Tag>}
                    {payment === 'due' && <Tag tone="warn">Do zapłaty</Tag>}
                    {payment === 'paid' && <Tag tone="strong">Opłacone do {formatDay(domain.paid_until!)}</Tag>}
                </div>

                {domain.undo && (
                    <p className={styles.note} data-quiet>
                        <Icon name="calendar" size={16} />
                        <span>
                            Zmieniono termin ręcznie, wcześniej {domain.undo.expires_on ? formatDay(domain.undo.expires_on) : 'bez daty'}.{' '}
                            <button type="button" className={ui.linkButton} onClick={onUndo}>
                                Cofnij
                            </button>
                        </span>
                    </p>
                )}
                <RegistryNote domain={domain} onUse={onUseRegistry} />
                <Contacts domain={domain} today={today} />
                {domain.note && <p className={ui.itemBody}>{domain.note}</p>}

                <div className={styles.actions}>
                    {domain.expires_on ? (
                        <>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen({ kind: 'extend', domain, term: '1' })}>
                                +1 rok
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen({ kind: 'extend', domain, term: '2' })}>
                                +2 lata
                            </button>
                        </>
                    ) : (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen({ kind: 'extend', domain, term: 'date' })}>
                            <Icon name="calendar" size={16} />
                            Ustaw datę
                        </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen({ kind: 'payment', domain })}>
                        <Icon name="card" size={16} />
                        Wpłata
                    </button>
                    <span className={styles.iconButtons}>
                        <button type="button" className={styles.iconButton} onClick={onCheck} disabled={checking} aria-label={`Sprawdź ${domain.name} w rejestrze`} title="Sprawdź teraz w rejestrze">
                            <Icon name="refresh" size={18} className={checking ? styles.spin : undefined} />
                        </button>
                        <button type="button" className={styles.iconButton} onClick={() => onOpen({ kind: 'history', domain })} aria-label={`Historia ${domain.name}`} title="Historia i wpłaty">
                            <Icon name="clock" size={18} />
                        </button>
                        <button type="button" className={styles.iconButton} onClick={() => onOpen({ kind: 'form', domain, forClient: null })} aria-label={`Edytuj ${domain.name}`} title="Edytuj">
                            <Icon name="pencil" size={18} />
                        </button>
                        <button type="button" className={`${styles.iconButton} ${styles.danger}`} onClick={onRemove} aria-label={`Usuń ${domain.name}`} title="Usuń">
                            <Icon name="trash" size={18} />
                        </button>
                    </span>
                </div>
            </div>
        </li>
    );
}

export function DomainsView() {
    const { data, error, loading, reload } = useResource<DomainsData>(API, LOGIN);
    const { toast, confirm } = useFeedback();
    const [filter, setFilter] = useState<Filter>('all');
    const [open, setOpen] = useState<Open | null>(null);
    const [checking, setChecking] = useState<number[]>([]);

    const today = data?.today ?? '';
    const domains = data?.domains ?? [];
    const list = useFilteredList(
        domains.filter(d => matches(d, filter, today)),
        (d, q) => includesAny(q, d.name, d.domain, d.service, d.client.name, d.client.email, d.client.phone, d.note, d.registrar)
    );
    const yearly = domains.reduce((sum, d) => sum + (d.price ?? 0), 0);

    // Domeny z importu sprawdza serwer w tle, więc lista odświeża się, aż dostaną wynik.
    const waiting = !!data?.settings.whois && domains.some(d => d.whois_enabled && !d.checked_at);
    useEffect(() => {
        if (!waiting) return;
        const timer = window.setInterval(() => void reload(), 8000);
        return () => window.clearInterval(timer);
    }, [waiting, reload]);

    async function changed() {
        notifyPanelChanged();
        await reload();
    }

    async function check(ids: number[]) {
        setChecking(now => [...now, ...ids]);
        for (const id of ids) {
            const result = await api<{ ok?: boolean }>(`${API}/${id}/check`, { method: 'POST', loginPath: LOGIN });
            setChecking(now => now.filter(x => x !== id));
            toast(result.data.message || 'Sprawdzone.', result.ok && result.data.ok ? 'ok' : 'error');
            await changed();
        }
    }

    /** Po zapisaniu okna: komunikat, świeża lista i sprawdzenie nowych domen w rejestrze. */
    async function done({ message, ids = [] }: { message?: string; ids?: number[] }) {
        setOpen(null);
        toast(message || 'Gotowe.');
        await changed();
        if (ids.length) await check(ids);
    }

    async function act(domain: Domain, path: string, json: unknown) {
        const result = await api(`${API}/${domain.id}${path}`, { method: 'POST', loginPath: LOGIN, json });
        toast(result.data.message || 'Gotowe.', result.ok ? 'ok' : 'error');
        await changed();
    }

    async function undo(domain: Domain) {
        if (!domain.undo) return;
        const ok = await confirm({
            title: `Cofnąć przedłużenie ${domain.name}?`,
            body: `${domain.undo.expires_on ? `Termin wróci do ${formatDay(domain.undo.expires_on)}.` : 'Domena znowu będzie bez daty.'}${domain.undo.payment ? ' Wpłata zapisana przy tym przedłużeniu zniknie.' : ''}`,
            confirmLabel: 'Cofnij przedłużenie'
        });
        if (ok) await act(domain, '/undo', {});
    }

    async function remove(domain: Domain) {
        const ok = await confirm({
            title: `Usunąć ${domain.name}?`,
            body: 'Znikną też jej wpłaty i historia. Przypomnienia przestaną przychodzić.',
            confirmLabel: 'Usuń domenę',
            danger: true
        });
        if (!ok) return;
        const result = await api(`${API}/${domain.id}`, { method: 'DELETE', loginPath: LOGIN });
        toast(result.data.message || 'Gotowe.', result.ok ? 'ok' : 'error');
        await changed();
    }

    function show(next: Filter) {
        setFilter(next);
        list.setPage(1);
    }

    const settings = data?.settings;
    const add = () => setOpen({ kind: 'form', domain: null, forClient: null });

    return (
        <>
            <PanelHeader
                title="Domeny"
                description={
                    settings?.reminders && settings.recipient
                        ? `Terminy, wpłaty i kontakty klientów. Przypomnienia idą na ${settings.recipient}: ${settings.thresholds.map(d => (d === 0 ? 'w dniu wygaśnięcia' : `${d} ${d === 1 ? 'dzień' : 'dni'} przed`)).join(', ')}.`
                        : 'Terminy, wpłaty i kontakty klientów w jednym miejscu.'
                }
                actions={
                    <>
                        <button type="button" className="btn btn-primary btn-sm" onClick={add}>
                            <Icon name="plus" size={16} />
                            Dodaj domenę
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen({ kind: 'import' })}>
                            <Icon name="doc" size={16} />
                            Wklej z notatnika
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen({ kind: 'settings' })} disabled={!data}>
                            <Icon name="bell" size={16} />
                            Przypomnienia
                        </button>
                        <RefreshButton onClick={reload} loading={loading} />
                    </>
                }
            />

            {error && <LoadError message={error} onRetry={reload} />}

            {settings && (!settings.reminders || !settings.recipient || settings.mailError) && (
                <p className={`notice notice-error ${styles.alert}`}>
                    <strong>{settings.mailError ? 'Ostatnie przypomnienie nie wyszło. ' : 'Przypomnienia nie przychodzą. '}</strong>
                    {settings.mailError ? `${settings.mailError}. Kolejna próba co 30 minut.` : !settings.recipient ? 'Nie ma adresu, na który je wysłać.' : 'Są wyłączone w ustawieniach.'}{' '}
                    <button type="button" className={ui.linkButton} onClick={() => setOpen({ kind: 'settings' })}>
                        Otwórz ustawienia
                    </button>
                </p>
            )}

            {!data && !error && (
                <ul role="list" className={styles.list} aria-label="Wczytywanie domen">
                    {[0, 1, 2].map(i => (
                        <li key={i} className={styles.skeleton} style={{ '--i': i } as CSSProperties} />
                    ))}
                </ul>
            )}

            {data && domains.length === 0 && (
                <div className={styles.start}>
                    <Icon name="globe" size={40} />
                    <h2>Nie ma jeszcze żadnej domeny</h2>
                    <p>Dodaj pierwszą albo wklej całą listę z notatnika. Wystarczy sama nazwa: datę wygaśnięcia podstawi rejestr.</p>
                    <div className={ui.formActions}>
                        <button type="button" className="btn btn-primary" onClick={add}>
                            <Icon name="plus" size={20} />
                            Dodaj domenę
                        </button>
                        <button type="button" className="btn btn-ghost" onClick={() => setOpen({ kind: 'import' })}>
                            Wklej z notatnika
                        </button>
                    </div>
                </div>
            )}

            {data && domains.length > 0 && (
                <>
                    <div className={styles.tiles} role="group" aria-label="Filtr listy">
                        {TILES.map(tile => {
                            const count = domains.filter(d => matches(d, tile.key, today)).length;
                            return (
                                <button key={tile.key} type="button" className={styles.tile} data-kind={count ? tile.key : undefined} aria-pressed={filter === tile.key} onClick={() => show(tile.key)}>
                                    <Icon name={tile.icon} size={18} />
                                    <strong>{count}</strong>
                                    <span>{tile.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className={ui.toolbar}>
                        <SearchBox value={list.query} onChange={list.setQuery} label="Szukaj domeny albo klienta" />
                        <span className="muted small">
                            {list.total} {plural(list.total, 'domena', 'domeny', 'domen')}
                            {yearly > 0 && `, razem ${formatPrice(yearly)} rocznie`}
                        </span>
                    </div>

                    {list.visible.length === 0 ? (
                        <Empty>{list.query ? `Nic nie pasuje do „${list.query}”.` : 'W tej grupie nie ma teraz żadnej domeny.'}</Empty>
                    ) : (
                        <ul role="list" className={styles.list}>
                            {list.visible.map((domain, index) => (
                                <DomainCard
                                    key={domain.id}
                                    domain={domain}
                                    siblings={domains.filter(d => d.client_id === domain.client_id && d.id !== domain.id).map(d => d.name)}
                                    today={today}
                                    index={index}
                                    checking={checking.includes(domain.id)}
                                    onOpen={setOpen}
                                    onCheck={() => void check([domain.id])}
                                    onUseRegistry={() => void act(domain, '/extend', { registry: true })}
                                    onUndo={() => void undo(domain)}
                                    onRemove={() => void remove(domain)}
                                    onShowClient={() => {
                                        show('all');
                                        list.setQuery(domain.client.name || domain.client.email || domain.client.phone);
                                    }}
                                />
                            ))}
                        </ul>
                    )}
                    <Pager page={list.page} pages={list.pages} total={list.total} onPage={list.setPage} />
                </>
            )}

            {data && open?.kind === 'form' && (
                <DomainDialog domain={open.domain} clients={data.clients} domains={domains} forClient={open.forClient} onDone={done} onClose={() => setOpen(null)} />
            )}
            {open?.kind === 'extend' && <ExtendDialog domain={open.domain} initial={open.term} onDone={done} onClose={() => setOpen(null)} />}
            {open?.kind === 'payment' && <PaymentDialog domain={open.domain} today={today} onDone={done} onClose={() => setOpen(null)} />}
            {open?.kind === 'history' && <HistoryDialog domain={open.domain} onChanged={() => void changed()} onClose={() => setOpen(null)} />}
            {open?.kind === 'import' && <ImportDialog onDone={done} onClose={() => setOpen(null)} />}
            {settings && open?.kind === 'settings' && <SettingsDialog settings={settings} onDone={done} onClose={() => setOpen(null)} />}
        </>
    );
}
