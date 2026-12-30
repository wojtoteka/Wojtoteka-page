import { select } from '@/lib/db';
import type { MaintenanceScope } from '@/lib/maintenance';

// Tryb konserwacji czytany z site_settings, trzymany w pamięci przez 15 s,
// żeby nie pytać bazy przy każdym żądaniu. Pamięć jest w globalThis, bo Express
// i Next.js (strona /budowa) ładują ten moduł osobno, a mają widzieć to samo.

interface MaintenanceConfig extends MaintenanceScope {
    /** Zalogowany administrator widzi zamknięte strony normalnie (przełącznik w Ustawieniach). */
    adminPreview: boolean;
    ts: number;
}

const shared = globalThis as typeof globalThis & { __wojtotekaMaintenance?: MaintenanceConfig };

function current(): MaintenanceConfig {
    return (shared.__wojtotekaMaintenance ??= { mode: 'off', paths: [], adminPreview: false, ts: 0 });
}

export function invalidateMaintenanceCache(): void {
    current().ts = 0;
}

export async function getMaintenanceConfig(): Promise<MaintenanceConfig> {
    if (Date.now() - current().ts < 15000) return current();
    try {
        const rows = await select<{ key: string; value: string }>(
            'SELECT `key`, `value` FROM site_settings WHERE `key` IN (?, ?, ?)',
            ['maintenance_mode', 'maintenance_paths', 'maintenance_preview']
        );
        const settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
        let paths: string[] = [];
        try {
            paths = JSON.parse(settings.maintenance_paths || '[]');
        } catch {
            paths = [];
        }
        const mode = ['full', 'paths'].includes(settings.maintenance_mode) ? (settings.maintenance_mode as 'full' | 'paths') : 'off';
        shared.__wojtotekaMaintenance = { mode, paths, adminPreview: settings.maintenance_preview === '1', ts: Date.now() };
    } catch {
        // Baza niedostępna: zostawiamy poprzedni stan zamiast blokować stronę.
    }
    return current();
}
