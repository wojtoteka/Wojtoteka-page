import type { DomainRecord, DomainSettings } from '@/lib/domains/store';
import type { ClientFields } from '@/lib/domains/rules';

export const LOGIN = '/admin/logowanie';
export const API = '/api/admin/domains';

/** Wpis z API: jak w bazie, tylko daty z godziną przychodzą jako tekst. */
export type Domain = Omit<DomainRecord, 'checked_at'> & { checked_at: string | null };
export type Client = ClientFields & { id: number };

export interface DomainsData {
    today: string;
    domains: Domain[];
    clients: Client[];
    settings: DomainSettings;
}

/** Klient bez nazwy pokazuje się pod mailem, telefonem albo swoją domeną. */
export function clientLabel(client: ClientFields, domain = ''): string {
    return client.name || client.email || client.phone || domain || 'Klient bez nazwy';
}
