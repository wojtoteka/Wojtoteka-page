import type { Metadata } from 'next';
import { ErrorPage } from '@/components/v2/ErrorPage';
import { V2Footer } from '@/components/v2/V2Footer';
import { V2Header } from '@/components/v2/V2Header';
import { V2Shell } from '@/components/v2/V2Shell';
import styles from './not-found.module.css';

export const metadata: Metadata = {
    title: 'Nie ma takiej strony',
    robots: { index: false, follow: false }
};

const WAYS = [
    { href: '/', label: 'Strona główna', note: 'Wszystkie linki' },
    { href: '/gry', label: 'Gry', note: 'Gry na Androida' },
    { href: '/kontakt', label: 'Kontakt', note: 'Zgłoś zepsuty link' }
];

export default function NotFound() {
    return (
        <V2Shell>
            <V2Header />
            <main id="tresc">
                <ErrorPage
                    tag="ERR 404"
                    label="Adres nie istnieje"
                    title="Tej strony tu nie ma"
                    waysLabel="Gdzie dalej"
                    ways={WAYS}
                    code={
                        <p className={styles.code} data-text="404" aria-hidden="true">
                            404
                        </p>
                    }
                >
                    <p>Adres mógł się zmienić albo link ma literówkę. Skrócone linki i udostępnione pliki mogą też wygasnąć.</p>
                </ErrorPage>
            </main>
            <V2Footer />
        </V2Shell>
    );
}
