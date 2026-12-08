import type { Metadata } from 'next';
import { pageMeta } from '@/lib/seo';
import type { CSSProperties } from 'react';
import { plural } from '@/lib/plural';
import { Scramble } from '@/components/v2/Scramble';
import { SplitText } from '@/components/v2/SplitText';
import { ShortenerForm } from './ShortenerForm';
import styles from './url.module.css';

export const metadata: Metadata = pageMeta({
    title: 'Skracacz linków',
    description: 'Wklej długi adres i dostań krótki link na wojtoteka.ovh. Możesz ustawić, po jakim czasie link wygaśnie.',
    path: '/url',
    image: 'url',
});

/** Przykład w pasie "przed i po": prawdziwy link do gry i krótki link w formacie skracacza. */
const LONG = 'https://play.google.com/store/apps/details?id=wojtoteka.ovh.fishingparty&hl=pl';
const SHORT = { base: 'wojtoteka.ovh/url/', code: 'Ab12Cd' };
const SHORT_LENGTH = SHORT.base.length + SHORT.code.length;

const chars = (n: number) => `${n} ${plural(n, ['znak', 'znaki', 'znaków'])}`;

export default function ShortenerPage() {
    return (
        <div className="wrap">
            {/* Napis z lewej, formularz od razu obok: narzędzie widać bez przewijania. */}
            <div className={styles.hero}>
                <header className={styles.head}>
                    <p className="v2-label">
                        <b>[SKRACACZ]</b>
                        <Scramble text="Długi adres, krótki link" delay={200} />
                    </p>
                    <h1 className={styles.title} aria-label="Skróć link">
                        <SplitText text="SKRÓĆ" />
                        <SplitText text="LINK" start={5} className={`v2-outline ${styles.titleSecond}`} />
                    </h1>
                    <p className={styles.lead}>Wklej długi adres, a dostaniesz krótki link na wojtoteka.ovh. Bez konta i bez reklam.</p>
                </header>

                <section aria-label="Skracanie linku" className={`v2-frame ${styles.panel}`} data-reveal style={{ '--rd': '150ms' } as CSSProperties}>
                    <ShortenerForm />
                </section>
            </div>

            {/* Przed i po: paski pokazują, ile znaków zostaje z długiego adresu. */}
            <section className={styles.demo} aria-labelledby="demo-title" data-reveal>
                <p className="v2-label" id="demo-title">
                    <b>[ → ]</b> Tak działa skracacz
                </p>
                <dl className={styles.demoRows}>
                    <div className={styles.demoRow}>
                        <dt>
                            Przed
                            <span>{chars(LONG.length)}</span>
                        </dt>
                        <dd>
                            <span className={styles.demoBar} aria-hidden="true" />
                            <span className={styles.demoLong}>{LONG}</span>
                        </dd>
                    </div>
                    <div className={styles.demoRow} style={{ '--share': SHORT_LENGTH / LONG.length } as CSSProperties}>
                        <dt>
                            Po
                            <span>{chars(SHORT_LENGTH)}</span>
                        </dt>
                        <dd>
                            <span className={styles.demoBar} aria-hidden="true" />
                            <span className={styles.demoShort}>
                                <span>{SHORT.base}</span>
                                <b>{SHORT.code}</b>
                            </span>
                        </dd>
                    </div>
                </dl>
                <p className={styles.demoNote}>Sześć znaków na końcu jest losowych. Po kliknięciu link od razu przenosi na Twój adres.</p>
            </section>

            <section className={styles.rules} aria-labelledby="rules-title">
                <p className="v2-label" id="rules-title" data-reveal>
                    <b>[ ? ]</b> Zanim skrócisz
                </p>
                <ol role="list" className={styles.notes}>
                    <li data-reveal>
                        <h2 className={styles.noteTitle}>Ważność</h2>
                        <p>Bez wybranej daty link działa bez końca. Możesz też ustawić godzinę, dobę, 7 albo 30 dni.</p>
                    </li>
                    <li data-reveal style={{ '--rd': '100ms' } as CSSProperties}>
                        <h2 className={styles.noteTitle}>Ten sam adres dwa razy</h2>
                        <p>Jeśli ktoś już skrócił ten adres, dostaniesz istniejący link zamiast nowego.</p>
                    </li>
                    <li data-reveal style={{ '--rd': '200ms' } as CSSProperties}>
                        <h2 className={styles.noteTitle}>Czego nie skrócisz</h2>
                        <p>
                            Adresów bez HTTPS, adresów lokalnych, samych adresów IP, linków z loginem i hasłem oraz domen z listy blokad (m.in. treści dla
                            dorosłych).
                        </p>
                    </li>
                </ol>
            </section>
        </div>
    );
}
