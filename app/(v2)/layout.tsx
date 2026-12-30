import { headers } from 'next/headers';
import { Announcements } from '@/components/site/Announcements';
import { PreviewBadge } from '@/components/site/PreviewBadge';
import { V2Footer } from '@/components/v2/V2Footer';
import { V2Header } from '@/components/v2/V2Header';
import { V2Shell } from '@/components/v2/V2Shell';
import { ADMIN_PREVIEW_HEADER } from '@/lib/security';
import { getMaintenanceConfig } from '@/server/maintenance';

// Strony w nowym stylu (główna, gry, kontakt). Reszta serwisu zostaje w (site).
export default async function V2Layout({ children }: { children: React.ReactNode }) {
    const preview = (await headers()).get(ADMIN_PREVIEW_HEADER) === '1' ? await getMaintenanceConfig() : null;

    return (
        <V2Shell>
            <a href="#tresc" className="skip-link">
                Przejdź do treści
            </a>
            <Announcements />
            <V2Header />
            <main id="tresc">{children}</main>
            <V2Footer />
            {preview && <PreviewBadge mode={preview.mode} paths={preview.paths} />}
        </V2Shell>
    );
}
