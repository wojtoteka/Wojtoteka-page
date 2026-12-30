import crypto from 'node:crypto';

// Kody jednorazowe z aplikacji (TOTP, RFC 6238): 6 cyfr, nowe co 30 sekund, SHA-1.
// Takich ustawień używają Google Authenticator, Microsoft Authenticator, Aegis i 2FAS.

const STEP_SECONDS = 30;
const DIGITS = 6;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const byte of bytes) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            bits -= 5;
            out += BASE32[(value >>> bits) & 31];
        }
        value &= (1 << bits) - 1;
    }
    return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

export function base32Decode(text: string): Buffer {
    const out: number[] = [];
    let bits = 0;
    let value = 0;
    for (const char of text.toUpperCase().replace(/[\s=]/g, '')) {
        const index = BASE32.indexOf(char);
        if (index === -1) throw new Error('Nieprawidłowy znak w kluczu base32');
        value = (value << 5) | index;
        bits += 5;
        if (bits >= 8) {
            bits -= 8;
            out.push((value >>> bits) & 255);
        }
        value &= (1 << bits) - 1;
    }
    return Buffer.from(out);
}

export function newSecret(): string {
    return base32Encode(crypto.randomBytes(20));
}

export function currentStep(now = Date.now()): number {
    return Math.floor(now / 1000 / STEP_SECONDS);
}

export function codeFor(secret: string, step: number): string {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hash = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
    const offset = hash[hash.length - 1] & 15;
    return String((hash.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Numer okna czasowego, do którego pasuje kod, albo null. Przyjmujemy też kod sprzed chwili
 * i następny (±30 s), bo zegar telefonu bywa przestawiony. `after` to ostatnio użyte okno:
 * ten sam kod drugi raz nie zadziała.
 */
export function matchStep(secret: string, code: string, after: number | null, now = Date.now()): number | null {
    const current = currentStep(now);
    let found: number | null = null;
    for (const step of [current - 1, current, current + 1]) {
        const same = crypto.timingSafeEqual(Buffer.from(codeFor(secret, step)), Buffer.from(code.padEnd(DIGITS).slice(0, DIGITS)));
        if (same && code.length === DIGITS && (after === null || step > after)) found = step;
    }
    return found;
}

/**
 * Adres zapisany w kodzie QR; na telefonie otwiera od razu aplikację z kodami.
 * SHA-1, 6 cyfr i 30 s to ustawienia domyślne, więc ich nie dopisujemy: kod QR jest rzadszy i łatwiej go zeskanować.
 */
export function otpauthUri(secret: string, account: string, issuer = 'Wojtoteka'): string {
    const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
    return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
}

// ---------- Kody zapasowe ----------
// Bez znaków, które łatwo pomylić przy przepisywaniu z kartki (0/O, 1/I/L).
const BACKUP_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const BACKUP_CODES = 8;

export function newBackupCode(): string {
    let out = '';
    for (let i = 0; i < 10; i++) out += BACKUP_CHARS[crypto.randomInt(BACKUP_CHARS.length)];
    return `${out.slice(0, 5)}-${out.slice(5)}`;
}

/** Usuwa spacje i kreski z tego, co ktoś wpisał: „123 456” i „abcde-fghjk” też są w porządku. */
export function cleanCode(value: string): string {
    return value.replace(/[\s\-–]/g, '').toUpperCase();
}
