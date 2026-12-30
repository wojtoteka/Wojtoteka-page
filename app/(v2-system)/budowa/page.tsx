import type { Metadata } from 'next';
import { ReloadButton } from '@/components/site/ReloadButton';
import { ErrorPage, type Way } from '@/components/v2/ErrorPage';
import { GAMES } from '@/lib/games';
import { isUnderMaintenance } from '@/lib/maintenance';
import { getMaintenanceConfig } from '@/server/maintenance';
import styles from './budowa.module.css';

export const metadata: Metadata = {
    title: 'Przerwa techniczna',
    robots: { index: false, follow: false }
};

const PAGES: Way[] = [
    { href: '/gry', label: 'Gry', note: 'Gry na Androida' },
    { href: '/kontakt', label: 'Kontakt', note: 'Formularz i adres email' },
    { href: '/status', label: 'Status usług', note: 'Czy serwery działają' },
    { href: '/url', label: 'Skracacz', note: 'Krótkie linki' }
];

// Google Play działa zawsze, także gdy przerwa obejmuje całą stronę.
const PLAY: Way[] = GAMES.map(game => ({ href: game.href, label: game.title, note: 'Google Play' }));

export default async function MaintenancePage() {
    const config = await getMaintenanceConfig();
    const isOpen = (path: string) => !isUnderMaintenance(config, path);
    // Gdy przerwa obejmuje też stronę główną, przycisk prowadziłby z powrotem tutaj.
    const homeOpen = isOpen('/');

    return (
        <ErrorPage
            tag="ERR 503"
            label="Przerwa techniczna"
            title="Trwają prace na stronie"
            waysLabel="Co działa"
            ways={[...PAGES.filter(page => isOpen(page.href)), ...PLAY].slice(0, 3)}
            code={
                <p className={styles.code} aria-hidden="true">
                    <span className={styles.digit}>5</span>
                    <span className={styles.slot}>
                        <span className={styles.push}>
                            <span className={styles.zero}>0</span>
                        </span>
                        <span className={styles.bolt} />
                        <span className={`${styles.bolt} ${styles.lost}`} />
                    </span>
                    <span className={styles.digit}>3</span>
                </p>
            }
            actions={
                <>
                    <ReloadButton label="Sprawdź ponownie" />
                    {homeOpen && (
                        <a href="/" className="btn btn-ghost">
                            Powrót na stronę główną
                        </a>
                    )}
                </>
            }
        >
            <p>{config.mode === 'full' ? 'Cała strona' : 'Ta część strony'} jest w przebudowie. Wróć później.</p>
            <p>
                Coś pilnego? Napisz na <a href="mailto:kontakt@wojtoteka.ovh">kontakt@wojtoteka.ovh</a>.
            </p>
        </ErrorPage>
    );
}
