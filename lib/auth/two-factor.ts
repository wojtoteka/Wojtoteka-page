import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { encode } from 'uqr';
import { execute, selectOne } from '@/lib/db';
import { envSecret } from '@/lib/security';
import { BACKUP_CODES, cleanCode, matchStep, newBackupCode, newSecret, otpauthUri } from './totp';

// Weryfikacja dwuetapowa dla obu rodzajów kont. Wspólne kolumny w tabelach admins
// i sub_accounts (lib/db.ts): sekret bez totp_enabled_at to konfiguracja w toku.

export type AccountTable = 'admins' | 'sub_accounts';

export interface TwoFactorColumns {
    totp_secret: string | null;
    totp_enabled_at: Date | null;
    totp_last_step: number | string | null;
    backup_codes: string | null;
}

export interface TwoFactorStatus {
    enabled: boolean;
    enabledAt: Date | null;
    codesLeft: number;
}

// ---------- Sekret w bazie ----------
// Zaszyfrowany kluczem z .env, więc sam zrzut bazy nie wystarczy do generowania kodów.
// Bez AUTH_SECRET klucz zmieniałby się po każdym restarcie, więc wtedy zostaje jawny.

function sealKey(secret: string): Buffer {
    return crypto.createHash('sha256').update(`totp:${secret}`).digest();
}

function seal(value: string): string {
    const secret = envSecret();
    if (!secret) return `plain:${value}`;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', sealKey(secret), iv);
    const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return `v1:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
}

function unseal(stored: string): string | null {
    if (stored.startsWith('plain:')) return stored.slice(6);
    const secret = envSecret();
    if (!secret || !stored.startsWith('v1:')) return null;
    try {
        const raw = Buffer.from(stored.slice(3), 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', sealKey(secret), raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    } catch {
        return null;
    }
}

// ---------- Stan ----------

function load(table: AccountTable, id: number): Promise<TwoFactorColumns | null> {
    return selectOne<TwoFactorColumns>(`SELECT totp_secret, totp_enabled_at, totp_last_step, backup_codes FROM ${table} WHERE id = ?`, [id]);
}

function backupHashes(row: TwoFactorColumns): string[] {
    try {
        const list: unknown = JSON.parse(row.backup_codes || '[]');
        return Array.isArray(list) ? list.filter(h => typeof h === 'string') : [];
    } catch {
        return [];
    }
}

export async function twoFactorStatus(table: AccountTable, id: number): Promise<TwoFactorStatus> {
    const row = await load(table, id);
    const enabled = !!row?.totp_enabled_at;
    return { enabled, enabledAt: enabled ? row!.totp_enabled_at : null, codesLeft: enabled ? backupHashes(row!).length : 0 };
}

// ---------- Włączanie i wyłączanie ----------

export interface TwoFactorSetup {
    secret: string;
    uri: string;
    /** Kod QR jako ścieżka SVG w siatce size x size. */
    qr: { size: number; path: string };
}

/** Nowy sekret do zeskanowania. Nic jeszcze nie włącza, a przy włączonej weryfikacji zwraca null. */
export async function beginTwoFactor(table: AccountTable, id: number, label: string): Promise<TwoFactorSetup | null> {
    const secret = newSecret();
    const result = await execute(
        `UPDATE ${table} SET totp_secret = ?, totp_last_step = NULL, backup_codes = NULL WHERE id = ? AND totp_enabled_at IS NULL`,
        [seal(secret), id]
    );
    if (result.affectedRows === 0) return null;
    const uri = otpauthUri(secret, label);
    const code = encode(uri, { ecc: 'M', border: 0 });
    const path = code.data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
    return { secret, uri, qr: { size: code.size, path } };
}

async function makeBackupCodes(): Promise<{ codes: string[]; stored: string }> {
    const codes = Array.from({ length: BACKUP_CODES }, newBackupCode);
    return { codes, stored: JSON.stringify(await Promise.all(codes.map(code => bcrypt.hash(cleanCode(code), 10)))) };
}

/** Pierwszy poprawny kod z aplikacji włącza weryfikację. Zwraca kody zapasowe, pokazywane tylko raz. */
export async function enableTwoFactor(table: AccountTable, id: number, code: string): Promise<string[] | null> {
    const row = await load(table, id);
    const secret = row?.totp_secret && !row.totp_enabled_at ? unseal(row.totp_secret) : null;
    const step = secret ? matchStep(secret, cleanCode(code), null) : null;
    if (step === null) return null;
    const backup = await makeBackupCodes();
    const result = await execute(
        `UPDATE ${table} SET totp_enabled_at = NOW(), totp_last_step = ?, backup_codes = ? WHERE id = ? AND totp_enabled_at IS NULL AND totp_secret = ?`,
        [step, backup.stored, id, row!.totp_secret]
    );
    return result.affectedRows > 0 ? backup.codes : null;
}

export async function renewBackupCodes(table: AccountTable, id: number): Promise<string[]> {
    const backup = await makeBackupCodes();
    await execute(`UPDATE ${table} SET backup_codes = ? WHERE id = ? AND totp_enabled_at IS NOT NULL`, [backup.stored, id]);
    return backup.codes;
}

export async function disableTwoFactor(table: AccountTable, id: number): Promise<boolean> {
    const result = await execute(
        `UPDATE ${table} SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL, backup_codes = NULL WHERE id = ? AND totp_enabled_at IS NOT NULL`,
        [id]
    );
    return result.affectedRows > 0;
}

// ---------- Sprawdzanie kodu ----------

/**
 * Kod z aplikacji albo zapasowy. Poprawny kod od razu się zużywa. Warunki w UPDATE
 * pilnują, żeby dwa żądania wysłane w tej samej chwili nie użyły tego samego kodu.
 */
export async function consumeTwoFactorCode(table: AccountTable, id: number, input: string): Promise<'app' | 'backup' | null> {
    const row = await load(table, id);
    if (!row?.totp_secret || !row.totp_enabled_at) return null;
    const code = cleanCode(input);

    if (/^\d{6}$/.test(code)) {
        const secret = unseal(row.totp_secret);
        if (!secret) {
            console.error('[SECURITY] Nie da się odczytać sekretu weryfikacji dwuetapowej: zmienił się AUTH_SECRET w .env. Działają kody zapasowe albo npm run 2fa:off.');
            return null;
        }
        const step = matchStep(secret, code, row.totp_last_step === null ? null : Number(row.totp_last_step));
        if (step === null) return null;
        const used = await execute(`UPDATE ${table} SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)`, [step, id, step]);
        return used.affectedRows > 0 ? 'app' : null;
    }

    if (!/^[A-Z2-9]{10}$/.test(code)) return null;
    const hashes = backupHashes(row);
    for (const [index, hash] of hashes.entries()) {
        if (!(await bcrypt.compare(code, hash))) continue;
        const used = await execute(`UPDATE ${table} SET backup_codes = ? WHERE id = ? AND backup_codes = ?`, [
            JSON.stringify(hashes.filter((_, i) => i !== index)),
            id,
            row.backup_codes
        ]);
        return used.affectedRows > 0 ? 'backup' : null;
    }
    return null;
}
