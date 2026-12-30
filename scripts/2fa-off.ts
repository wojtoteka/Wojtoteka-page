// Awaryjne wyłączenie weryfikacji dwuetapowej administratora, gdy zginął telefon i kody zapasowe.
// Uruchamiane na serwerze, w folderze strony: npm run 2fa:off
import '@/server/env';
import { pool, select } from '@/lib/db';
import { disableTwoFactor } from '@/lib/auth/two-factor';

const admins = await select<{ id: number; username: string }>('SELECT id, username FROM admins WHERE totp_enabled_at IS NOT NULL');
for (const admin of admins) {
    await disableTwoFactor('admins', admin.id);
    console.log(`Weryfikacja dwuetapowa wyłączona: ${admin.username}. Zaloguj się samym hasłem.`);
}
if (admins.length === 0) console.log('Żaden administrator nie ma włączonej weryfikacji dwuetapowej.');
await pool.end();
