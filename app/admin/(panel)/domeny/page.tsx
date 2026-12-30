import type { Metadata } from 'next';
import { DomainsView } from '@/components/admin/domains/DomainsView';

export const metadata: Metadata = { title: 'Domeny klientów' };

export default function Page() {
    return <DomainsView />;
}
