import type { Metadata } from 'next';
import { ReloadButton } from '@/components/site/ReloadButton';
import { SystemPage } from '@/components/site/SystemPage';
import { getMaintenanceConfig, isUnderMaintenance } from '@/server/maintenance';

export const metadata: Metadata = {
    title: 'Przerwa techniczna',
    robots: { index: false, follow: false }
};

export default async function MaintenancePage() {
    // Gdy przerwa obejmuje też stronę główną, przycisk prowadziłby z powrotem tutaj.
    const homeOpen = !isUnderMaintenance(await getMaintenanceConfig(), '/');

    return (
        <SystemPage
            code="503"
            label="Przerwa"
            title="Trwają prace na stronie"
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
            <p>Ta część strony jest w trakcie przebudowy. Zajrzyj tu później.</p>
            <p>
                Coś pilnego? Napisz na <a href="mailto:kontakt@wojtoteka.ovh">kontakt@wojtoteka.ovh</a>.
            </p>
        </SystemPage>
    );
}
