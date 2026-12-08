import type { Metadata } from 'next';
import { pageMeta } from '@/lib/seo';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { CopyButton } from '@/components/CopyButton';
import { PROFILES } from '@/lib/profile';
import { Scramble } from '@/components/v2/Scramble';
import { SplitText } from '@/components/v2/SplitText';
import { ContactForm } from './ContactForm';
import styles from './kontakt.module.css';

export const metadata: Metadata = pageMeta({
    title: 'Kontakt',
    description: 'Napisz do Wojtoteka przez formularz albo na kontakt@wojtoteka.ovh. Odpowiedź przychodzi na adres email, który podasz.',
    path: '/kontakt',
    image: 'kontakt',
});

// Klucz strony hCaptcha jest publiczny. Zmienna z .env ma pierwszeństwo,
// a wartość zapasowa to klucz, którego strona używała dotąd.
const HCAPTCHA_SITE_KEY = process.env.HCAPTCHA_SITE_KEY || 'db90b3e2-841e-418a-b3ce-d33a319256d2';

const EMAIL = 'kontakt@wojtoteka.ovh';

const CHANNELS = [
    { name: 'Discord', href: PROFILES.discord, note: 'Napisz prywatną wiadomość' },
    { name: 'GitHub', href: PROFILES.github, note: 'Kod moich projektów' },
    { name: 'Google Play', href: PROFILES.googlePlay, note: 'Moje gry i aplikacje' }
];

export default function ContactPage() {
    return (
        <div className="wrap">
            {/* Napis i zwykły mail z lewej, formularz w ramce z prawej: wszystko na pierwszym ekranie. */}
            <div className={styles.hero}>
                <header className={styles.head}>
                    <p className="v2-label">
                        <b>[KONTAKT]</b>
                        <Scramble text="Kanał otwarty" delay={200} />
                    </p>
                    <h1 className={styles.title} aria-label="Napisz do mnie">
                        <SplitText text="NAPISZ" />
                        <SplitText text="DO MNIE" start={6} className={`v2-outline ${styles.titleSecond}`} />
                    </h1>
                    <p className={styles.lead}>Napisz, o co chodzi. Odpowiem na adres email, który podasz w formularzu.</p>

                    <div className={styles.mailBox} data-reveal style={{ '--rd': '250ms' } as CSSProperties}>
                        <p className="v2-label">
                            <b>[ @ ]</b> Wolisz zwykłego maila?
                        </p>
                        <a className={styles.mail} href={`mailto:${EMAIL}`}>
                            {EMAIL}
                        </a>
                        <CopyButton text={EMAIL} label="Kopiuj adres" className="btn btn-ghost btn-sm" />
                    </div>
                </header>

                <section aria-label="Formularz kontaktowy" className={`v2-frame ${styles.panel}`} data-reveal style={{ '--rd': '150ms' } as CSSProperties}>
                    <ContactForm siteKey={HCAPTCHA_SITE_KEY} />
                </section>
            </div>

            <section className={styles.band} aria-labelledby="kanaly">
                <h2 id="kanaly" className="v2-label" data-reveal>
                    <b>[ + ]</b> Inne kanały
                </h2>
                <ul role="list" className={styles.channels}>
                    {CHANNELS.map((channel, i) => (
                        <li key={channel.name} data-reveal style={{ '--rd': `${i * 100}ms` } as CSSProperties}>
                            <a href={channel.href} target="_blank" rel="noopener">
                                <span className={styles.channelName}>
                                    {channel.name}
                                    <span aria-hidden="true">↗</span>
                                </span>
                                <span className={styles.channelNote}>{channel.note}</span>
                                <span className="sr-only"> (otwiera się w nowej karcie)</span>
                            </a>
                        </li>
                    ))}
                </ul>
            </section>

            <section className={styles.band} aria-labelledby="dobrze-wiedziec">
                <h2 id="dobrze-wiedziec" className="v2-label" data-reveal>
                    <b>[ ? ]</b> Dobrze wiedzieć
                </h2>
                <ol role="list" className={styles.notes}>
                    <li data-reveal>
                        <h3 className={styles.noteTitle}>Co dzieje się z wiadomością</h3>
                        <p>
                            Trafia do mojej skrzynki, a ja dostaję o niej powiadomienie. Twojego adresu używam tylko po to, żeby odpisać.
                            Szczegóły są w <Link href="/polityka-prywatnosci">polityce prywatności</Link>.
                        </p>
                    </li>
                    <li data-reveal style={{ '--rd': '100ms' } as CSSProperties}>
                        <h3 className={styles.noteTitle}>Masz własną stronę?</h3>
                        <p>
                            Taki sam formularz możesz wstawić u siebie. Wiadomości przyjdą do Twojego panelu.{' '}
                            <Link href="/api">Zobacz dokumentację API</Link>.
                        </p>
                    </li>
                </ol>
            </section>
        </div>
    );
}
