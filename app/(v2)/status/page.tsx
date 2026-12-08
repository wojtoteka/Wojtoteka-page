import type { Metadata } from 'next';
import { pageMeta } from '@/lib/seo';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { ReloadButton } from '@/components/site/ReloadButton';
import { AutoRefresh } from '@/components/site/AutoRefresh';
import { StatusAnnouncementCard } from '@/components/site/StatusAnnouncementCard';
import { Scramble } from '@/components/v2/Scramble';
import { SplitText } from '@/components/v2/SplitText';
import { getAnnouncementsFor, type Announcement } from '@/lib/site';
import { concerns, parseServers } from '@/lib/status-api';
import { plural } from '@/lib/client/format';
import { getStatus, isConfigured, sortMonitors, type StatusDay, type StatusLoad, type StatusMonitor, type StatusSnapshot } from '@/lib/hetrix';
import { previewSnapshot } from '@/lib/status-preview';
import styles from './status.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
    ...pageMeta({
        title: 'Status usług',
        description: 'Stan serwerów wojtoteka.ovh: czy działają, ile zajmuje pamięć, jak wyglądały ostatnie 30 dni i kiedy były przerwy.',
        path: '/status',
        image: 'status'
    }),
    robots: { index: false, follow: true }
};

const TZ = 'Europe/Warsaw';
const DAYS = 30;
const timeFmt = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const whenFmt = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const longDayFmt = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const percentFmt = new Intl.NumberFormat('pl-PL', { style: 'percent', maximumFractionDigits: 2 });

const STATE_LABEL: Record<StatusMonitor['state'], string> = {
    up: 'Działa',
    down: 'Nie działa',
    maintenance: 'Prace techniczne',
    paused: 'Monitoring wstrzymany'
};

const time = (unix: number) => timeFmt.format(unix * 1000);
const when = (unix: number) => whenFmt.format(unix * 1000);
const percent = (value: number) => percentFmt.format(value / 100);

/** "46 s", "2 min 46 s", "1 godz. 5 min", "2 dni 3 godz." */
function duration(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 10) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return m % 60 ? `${h} godz. ${m % 60} min` : `${h} godz.`;
    const d = Math.floor(h / 24);
    return `${d} ${plural(d, 'dzień', 'dni', 'dni')}${h % 24 ? ` ${h % 24} godz.` : ''}`;
}

/** Nagłówek i zdanie pod nim: jedno spojrzenie mówi, czy wszystko działa. */
function verdict(monitors: StatusMonitor[]): { title: string; line: string; tone: 'up' | 'down' | 'maintenance' } {
    const down = monitors.filter(m => m.state === 'down');
    const maintenance = monitors.filter(m => m.state === 'maintenance');
    const servers = monitors.every(m => m.type === 'heartbeat');
    const n = monitors.length;

    if (down.length) {
        const names = down.map(m => m.name);
        const first = down.reduce((a, b) => (a.since < b.since ? a : b));
        const rest = n - down.length;
        return {
            title: `Problem: ${names.length > 1 ? `${names.slice(0, -1).join(', ')} i ${names.at(-1)}` : names[0]}`,
            line: `${down.length > 1 ? 'Są offline' : 'Jest offline'} od ${when(first.since)}.${rest ? ' Reszta działa normalnie.' : ''}`,
            tone: 'down'
        };
    }
    if (maintenance.length) {
        return {
            title: 'Prace techniczne',
            line: `Trwa serwis: ${maintenance.map(m => m.name).join(', ')}. Reszta działa normalnie.`,
            tone: 'maintenance'
        };
    }
    const all =
        n === 1
            ? servers ? 'Serwer działa bez zastrzeżeń.' : 'Usługa działa bez zastrzeżeń.'
            : n === 2
              ? servers ? 'Oba serwery działają bez zastrzeżeń.' : 'Obie usługi działają bez zastrzeżeń.'
              : servers
                ? `Wszystkie serwery (${n}) działają bez zastrzeżeń.`
                : `Wszystkie usługi (${n}) działają bez zastrzeżeń.`;
    return { title: 'Wszystko działa', line: all, tone: 'up' };
}

function dayTone(d: StatusDay): string {
    return d.downtimes > 0 ? styles.dayDown : styles.dayUp;
}

/** Dymek nad dniem: data, dostępność i liczba przerw. Przy krawędziach paska wyrównany do brzegu. */
function DayTip({ d, index, total }: { d: StatusDay; index: number; total: number }) {
    const edge = index < 6 ? 'start' : index >= total - 6 ? 'end' : undefined;
    return (
        <span className={styles.tip} data-edge={edge}>
            <span className={styles.tipDate}>{longDayFmt.format(new Date(`${d.date}T12:00:00Z`))}</span>
            <span>
                Dostępność <strong>{percent(d.uptime)}</strong>
            </span>
            <span className={styles.tipNote}>
                {d.downtimes ? `${d.downtimes} ${plural(d.downtimes, 'przerwa', 'przerwy', 'przerw')}` : 'bez przerw'}
            </span>
        </span>
    );
}

/** Zajęta pamięć RAM: pasek i wartość. Starszy odczyt (klucz bez dostępu do metryk v3) ma podaną godzinę. */
function Load({ load }: { load: StatusLoad }) {
    const old = Date.now() / 1000 - load.at > 5 * 60;
    const used = Math.round(load.percent);
    return (
        <div className={styles.load} data-high={load.percent >= 85 || undefined}>
            <p className={styles.loadLabel}>
                <Icon name="memory" size={18} />
                Zajęta pamięć RAM
            </p>
            <p className={styles.loadValue}>
                {used}%
                {old && <span className={styles.loadNote}> (dane z {time(load.at)})</span>}
            </p>
            <div className={styles.meter} aria-hidden="true">
                <span style={{ transform: `scaleX(${Math.min(100, load.percent) / 100})` }} />
            </div>
        </div>
    );
}

type Notice = Announcement & { serverList: string[] };

const NOTICE_LABEL = { info: 'Informacja', warning: 'Ostrzeżenie', important: 'Ważne ogłoszenie' } as const;
const NOTICE_RANK = { info: 1, warning: 2, important: 3 } as const;

/** Oznaczenie serwera z ogłoszeniem: najważniejsze ogłoszenie, link do jego treści wyżej. */
function NoticeFlag({ notices }: { notices: Notice[] }) {
    const top = notices.reduce((a, b) => (NOTICE_RANK[b.type] > NOTICE_RANK[a.type] ? b : a));
    return (
        <a href={`#ogloszenie-${top.id}`} className={styles.flag} data-type={top.type}>
            <Icon name="megaphone" size={16} />
            {top.title ? `${NOTICE_LABEL[top.type]}: ${top.title}` : `${NOTICE_LABEL[top.type]} dla tego serwera`}
            {notices.length > 1 && <span className={styles.flagMore}> (+{notices.length - 1})</span>}
        </a>
    );
}

/** Karta serwera: stan, dostępność z 30 dni, obciążenie i pasek dni. */
function MonitorCard({ monitor, index, notices }: { monitor: StatusMonitor; index: number; notices: Notice[] }) {
    const broken = monitor.days.filter(d => d.downtimes > 0).length;
    const missing = Math.max(0, DAYS - monitor.days.length);
    return (
        <li className={`v2-frame ${styles.monitor}`} data-state={monitor.state} data-reveal style={{ '--rd': `${index * 90}ms` } as CSSProperties}>
            <div className={styles.monitorTop}>
                <span>Stan serwera</span>
                <p className={styles.stateLabel}>
                    <span className={styles.dot} aria-hidden="true" />
                    {STATE_LABEL[monitor.state]}
                </p>
            </div>

            <div className={styles.nameBox}>
                <h3 className={styles.name}>{monitor.name}</h3>
                {monitor.region && <p className={styles.region}>{monitor.region}</p>}
            </div>

            {notices.length > 0 && <NoticeFlag notices={notices} />}

            <p className={styles.uptime}>
                <span className={styles.uptimeNum}>{monitor.uptime30 !== null ? percent(monitor.uptime30) : 'Brak danych'}</span>
                {monitor.uptime30 !== null && <span>dostępność w ostatnich {monitor.days.length || DAYS} dniach</span>}
            </p>

            {monitor.load && <Load load={monitor.load} />}

            {monitor.days.length > 0 && (
                <figure className={styles.history}>
                    <ol role="list" className={styles.days} aria-hidden="true">
                        {Array.from({ length: missing }, (_, i) => (
                            <li key={`brak-${i}`} className={styles.dayNone} />
                        ))}
                        {monitor.days.map((d, i) => (
                            <li key={d.date} className={dayTone(d)}>
                                <DayTip d={d} index={missing + i} total={DAYS} />
                            </li>
                        ))}
                    </ol>
                    <figcaption className={styles.axis}>
                        <span>{DAYS} dni temu</span>
                        <span className="sr-only">
                            {broken ? `Przerwy w ${broken} z ${monitor.days.length} dni.` : `Bez przerw przez ${monitor.days.length} dni.`}
                        </span>
                        <span>dziś</span>
                    </figcaption>
                </figure>
            )}
        </li>
    );
}

function Incidents({ snapshot }: { snapshot: StatusSnapshot }) {
    return (
        <section className={`${styles.band} ${styles.incidents}`} aria-labelledby="przerwy">
            <div className={styles.sectionHead} data-reveal>
                <h2 id="przerwy" className="v2-label">
                    <b>[Historia]</b> Ostatnie przerwy
                </h2>
                <p className={styles.sectionNote}>Każda przerwa w działaniu serwerów, od najnowszej. Prace techniczne są oznaczone.</p>
            </div>
            {snapshot.incidents.length === 0 ? (
                <p className={styles.empty}>Nie było żadnych przerw.</p>
            ) : (
                <ol role="list" className={styles.incidentList} data-reveal>
                    {snapshot.incidents.map(incident => (
                        <li key={incident.id} className={styles.incident}>
                            <span className={styles.incidentWhen}>{when(incident.start)}</span>
                            <span className={styles.incidentServer}>
                                {incident.monitor}
                                {incident.maintenance && <span className={styles.incidentTag}>Prace techniczne</span>}
                            </span>
                            <span className={styles.incidentTime}>
                                {incident.end ? duration(incident.end - incident.start) : <strong className={styles.ongoing}>Trwa</strong>}
                            </span>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}

/** Nagłówek jak na innych podstronach: pierwsze słowo pełne, reszta obrysem. */
function Head({ title, line, tone, note }: { title: string; line: string; tone?: string; note: string }) {
    const [first, ...others] = title.toUpperCase().split(' ');
    const rest = others.join(' ');
    // Najdłuższy wiersz w znakach (drugi ma wcięcie): napis wypełnia kolumnę, ale się w niej mieści.
    const chars = Math.max(first.length, rest.length + 0.6);
    return (
        <header className={styles.head} data-tone={tone} style={{ '--chars': chars } as CSSProperties}>
            <p className="v2-label">
                <b>Status</b>
                <Scramble text={note} delay={200} />
            </p>
            <h1 className={styles.title} aria-label={title}>
                {tone && <span className={styles.mark} aria-hidden="true" />}
                <span className={styles.titleText}>
                    <SplitText text={first} />
                    {rest && <SplitText text={rest} start={first.length} className={`v2-outline ${styles.titleSecond}`} />}
                </span>
            </h1>
            <p className={styles.lead}>{line}</p>
        </header>
    );
}

export default async function StatusPage() {
    const announcements: Notice[] = (await getAnnouncementsFor('status'))
        .filter(item => item.display_type === 'status')
        .map(item => ({ ...item, serverList: parseServers(item.servers) }));
    const notices = announcements.length > 0 ? (
        <section className={styles.announcements} aria-label="Ogłoszenia dotyczące serwerów">
            {announcements.map(announcement => (
                <StatusAnnouncementCard key={announcement.id} id={`ogloszenie-${announcement.id}`} announcement={announcement} servers={announcement.serverList} />
            ))}
        </section>
    ) : null;
    // Oznaczenie na karcie serwera tylko dla ogłoszeń przypisanych do serwerów; ogólne dotyczą wszystkich.
    const noticesFor = (name: string) => announcements.filter(a => a.serverList.length > 0 && concerns(a.serverList, name));

    // Podgląd bez klucza HetrixTools pokazuje przykładowe dane zamiast komunikatu.
    const preview = process.env.WOJTOTEKA_PREVIEW === '1' && !isConfigured();

    if (!isConfigured() && !preview) {
        return (
            <div className="wrap">
                <AutoRefresh seconds={60} />
                <Head title="Status usług" line="Brak konfiguracji. Dodaj HETRIX_KEY (klucz API v3) do pliku .env, a tu pojawi się stan serwerów." note="Brak danych" />
                {notices}
            </div>
        );
    }

    let snapshot: StatusSnapshot;
    try {
        snapshot = preview ? previewSnapshot() : await getStatus();
    } catch (error) {
        console.error('Status:', (error as Error).message);
        return (
            <div className="wrap">
                <AutoRefresh seconds={60} />
                <Head title="Status usług" line="Nie udało się pobrać danych z monitoringu. Spróbuj za minutę." note="Brak połączenia" />
                {notices}
                <ReloadButton label="Sprawdź ponownie" />
            </div>
        );
    }

    const monitors = sortMonitors(snapshot.monitors);
    const summary = monitors.length ? verdict(monitors) : null;
    // Jeden serwer: karta na całą szerokość w poziomym układzie zamiast kafelka rozciągniętego w siatce.
    const single = monitors.length === 1;

    const measured = monitors.filter(m => m.uptime30 !== null);
    const average = measured.length ? measured.reduce((sum, m) => sum + (m.uptime30 ?? 0), 0) / measured.length : null;
    const monthAgo = snapshot.fetchedAt / 1000 - DAYS * 86400;
    const recent = snapshot.incidents.filter(i => i.start >= monthAgo).length;

    return (
        <div className="wrap">
            <AutoRefresh seconds={60} />

            {/* Werdykt z lewej, liczby w panelu z prawej: wszystko najważniejsze na pierwszym ekranie. */}
            <div className={styles.hero} data-alone={monitors.length === 0 || undefined}>
                <Head
                    title={summary?.title ?? 'Status usług'}
                    line={`${summary ? summary.line : 'Nie ma jeszcze żadnych serwerów do pokazania.'} Strona odświeża się sama co minutę.`}
                    tone={summary?.tone}
                    note={`Aktualizacja: ${time(snapshot.fetchedAt / 1000)}`}
                />

                {monitors.length > 0 && (
                    <dl className={`v2-frame ${styles.stats}`} data-single={single || undefined} data-reveal style={{ '--rd': '150ms' } as CSSProperties}>
                        <div className={styles.statUptime}>
                            <dt>{single ? `Dostępność (${DAYS} dni)` : 'Średnia dostępność'}</dt>
                            <dd>{average !== null ? percent(average) : 'Brak'}</dd>
                        </div>
                        {!single && (
                            <div>
                                <dt>Serwery</dt>
                                <dd>{monitors.length}</dd>
                            </div>
                        )}
                        <div>
                            <dt>Przerwy ({DAYS} dni)</dt>
                            <dd>{recent}</dd>
                        </div>
                        <div>
                            <dt>Ostatni pomiar</dt>
                            <dd>{time(snapshot.fetchedAt / 1000)}</dd>
                        </div>
                    </dl>
                )}
            </div>

            {notices}

            {snapshot.stale && (
                <p className={`notice ${styles.notice}`}>Monitoring chwilowo nie odpowiada, więc pokazuję ostatnie zapisane dane.</p>
            )}

            {snapshot.announcement && (
                <div className={`notice ${styles.notice}`} data-tone={snapshot.announcement.tone}>
                    {snapshot.announcement.title && <p><strong>{snapshot.announcement.title}</strong></p>}
                    {snapshot.announcement.body && <p>{snapshot.announcement.body}</p>}
                </div>
            )}

            {monitors.length > 0 && (
                <>
                    <section className={styles.band} aria-labelledby="serwery">
                        <h2 id="serwery" className="v2-label" data-reveal>
                            <b>[Serwery]</b> Ostatnie {DAYS} dni, dzień po dniu
                        </h2>
                        <ul role="list" className={styles.monitors} data-single={single || undefined}>
                            {monitors.map((monitor, i) => (
                                <MonitorCard key={monitor.id} monitor={monitor} index={i} notices={noticesFor(monitor.name)} />
                            ))}
                        </ul>
                        <p className={styles.legend}>
                            <span>Każdy pasek to jeden dzień:</span>
                            <span className={styles.legendItem}><span className={styles.dayUp} aria-hidden="true" />Dzień bez przerw</span>
                            <span className={styles.legendItem}><span className={styles.dayDown} aria-hidden="true" />Dzień z przerwą</span>
                            {monitors.some(m => m.days.length > 0 && m.days.length < DAYS) && (
                                <span className={styles.legendItem}><span className={styles.dayNone} aria-hidden="true" />Brak danych</span>
                            )}
                        </p>
                    </section>
                </>
            )}

            <Incidents snapshot={snapshot} />

            <p className={styles.apiLink}>
                Chcesz powiadomień o tych serwerach na Discordzie albo w swojej aplikacji? <Link href="/api/status">API Status</Link>
            </p>
        </div>
    );
}
