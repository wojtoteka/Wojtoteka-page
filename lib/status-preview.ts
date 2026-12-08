// Przykładowy stan serwerów dla podglądu bez klucza HetrixTools (serwer z --preview),
// żeby stronę /status dało się obejrzeć lokalnie z danymi, a nie tylko z komunikatem.

import type { StatusDay, StatusSnapshot } from './hetrix';

const DAY = 86400;
const warsawDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' });

export function previewSnapshot(): StatusSnapshot {
    const now = Math.floor(Date.now() / 1000);
    // Jedna przerwa 21 dni temu, 1 min 38 s, jak w prawdziwej historii serwera.
    const outage = now - 21 * DAY;
    const days: StatusDay[] = Array.from({ length: 30 }, (_, i) => {
        const at = now - (29 - i) * DAY;
        const broken = i === 8;
        return { date: warsawDate.format(at * 1000), uptime: broken ? 99.89 : 100, downtimes: broken ? 1 : 0 };
    });

    return {
        monitors: [
            {
                id: 'podglad-it-01',
                name: 'IT-01',
                type: 'heartbeat',
                region: 'Włochy',
                state: 'up',
                lastCheck: now - 40,
                since: outage + 98,
                uptime30: 99.99,
                days,
                load: { ramUsed: 1.1 * 1024 ** 3, ramTotal: 8 * 1024 ** 3, percent: 14, at: now - 40 }
            }
        ],
        incidents: [{ id: 'podglad-1', monitor: 'IT-01', start: outage, end: outage + 98, maintenance: false }],
        announcement: null,
        fetchedAt: Date.now(),
        stale: false
    };
}
