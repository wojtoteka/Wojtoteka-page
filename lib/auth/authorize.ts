import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { CredentialsSignin, type User } from 'next-auth';
import { Admin } from '@/lib/models/admin';
import { SubAccount, type SubAccountRow } from '@/lib/models/sub-account';
import { CODE_REQUIRED } from '@/lib/auth/constants';
import { consumeTwoFactorCode } from '@/lib/auth/two-factor';
import { mailer } from '@/lib/mailer';
import {
    CLIENT_IP_HEADER,
    failedAttemptsForAccount,
    failedAttemptsFromIp,
    getIPInfo,
    loginDelay,
    sanitizeIp,
    trackLoginAttempt
} from '@/lib/security';

class LockedError extends CredentialsSignin {
    code = 'locked';
}
class InactiveError extends CredentialsSignin {
    code = 'inactive';
}
class RateLimitedError extends CredentialsSignin {
    code = 'rate_limited';
}
class InvalidInputError extends CredentialsSignin {
    code = 'invalid';
}
class CodeRequiredError extends CredentialsSignin {
    code = CODE_REQUIRED;
}
class CodeInvalidError extends CredentialsSignin {
    code = 'code_invalid';
}

// Hasło nieistniejącego konta porównujemy z tym skrótem (nie pasuje do żadnego hasła).
// Bez tego odpowiedź przychodziłaby szybciej i zdradzała, które loginy i adresy istnieją.
const NO_ACCOUNT_HASH = `$2b$12$${'.'.repeat(53)}`;

// Limity nieudanych prób z jednego IP w oknie 15 minut (jak dawne limitery Expressa).
const ADMIN_IP_LIMIT = 5;
const PANEL_IP_LIMIT = 10;
const ADMIN_ACCOUNT_LIMIT = 5;

function requestContext(request: Request): { ip: string; ua: string } {
    // Express nadpisuje ten nagłówek przed przekazaniem żądania do Next.js
    // (server/index.ts), więc klient nie może go podrobić.
    const ip = sanitizeIp(request.headers.get(CLIENT_IP_HEADER));
    const ua = (request.headers.get('user-agent') || '').slice(0, 500);
    return { ip, ua };
}

function field(credentials: Partial<Record<string, unknown>>, key: string): string {
    const value = credentials[key];
    return typeof value === 'string' ? value : '';
}

export async function authorizeAdmin(credentials: Partial<Record<string, unknown>>, request: Request): Promise<User> {
    const username = field(credentials, 'username').trim();
    const password = field(credentials, 'password');
    const { ip, ua } = requestContext(request);

    if (!username || !password || username.length > 100 || password.length > 100) {
        throw new InvalidInputError();
    }

    if ((await failedAttemptsFromIp('admin', ip)) >= ADMIN_IP_LIMIT) {
        console.warn(`[SECURITY] Admin login rate limited - IP: ${ip}`);
        throw new RateLimitedError();
    }

    if ((await failedAttemptsForAccount('admin', username)) >= ADMIN_ACCOUNT_LIMIT) {
        console.warn(`[SECURITY] Admin account locked - Username: ${username} - IP: ${ip}`);
        throw new LockedError();
    }

    const admin = await Admin.findByUsername(username);
    const passwordOk = await bcrypt.compare(password, admin?.password_hash ?? NO_ACCOUNT_HASH);
    const code = field(credentials, 'code').slice(0, 40);

    if (admin?.totp_enabled_at && passwordOk && !code) {
        console.log(`[SECURITY] Admin password accepted, waiting for code - IP: ${ip}`);
        throw new CodeRequiredError();
    }
    const usedCode = admin?.totp_enabled_at && passwordOk ? await consumeTwoFactorCode('admins', admin.id, code) : null;
    const valid = passwordOk && (!admin?.totp_enabled_at || !!usedCode);

    if (!admin || !valid) {
        await trackLoginAttempt('admin', username, ip, ua, false);
        console.warn(`[SECURITY] Failed admin login - Username: ${username} - IP: ${ip}`);

        if (admin && (await failedAttemptsForAccount('admin', username)) >= ADMIN_ACCOUNT_LIMIT) {
            void getIPInfo(ip).then(info =>
                mailer.sendFailedLoginAlert({
                    accountIdentifier: username,
                    accountType: 'Administrator',
                    ip,
                    location: info.location,
                    isp: info.isp,
                    targetEmail: null
                })
            );
        }
        await loginDelay();
        throw admin && passwordOk ? new CodeInvalidError() : new CredentialsSignin();
    }

    await trackLoginAttempt('admin', username, ip, ua, true);
    await Admin.updateLastLogin(admin.id, ip);
    console.log(`[SECURITY] Successful admin login${usedCode === 'backup' ? ' with a backup code' : ''} - IP: ${ip}`);

    return {
        id: `admin:${admin.id}`,
        name: admin.username,
        role: 'admin',
        accountId: admin.id,
        username: admin.username,
        apiKeyId: null,
        ip,
        ua,
        sid: crypto.randomBytes(16).toString('hex')
    };
}

/** Złe hasło albo zły kod: licznik, blokada po piątej próbie, alert i stała zwłoka. */
async function panelLoginFailed(account: SubAccountRow, ip: string, ua: string): Promise<void> {
    await trackLoginAttempt('sub_account', account.email, ip, ua, false);
    const attempts = await SubAccount.incrementFailedAttempts(account.id);

    if (attempts >= 5) {
        // Alert idzie do właściciela konta i do administratora.
        void getIPInfo(ip).then(info => {
            const alert = {
                accountIdentifier: `${account.username} (${account.email})`,
                accountType: 'Konto panelu',
                ip,
                location: info.location,
                isp: info.isp
            };
            void mailer.sendFailedLoginAlert({ ...alert, targetEmail: account.email });
            if (mailer.recipientEmail) {
                void mailer.sendFailedLoginAlert({ ...alert, targetEmail: mailer.recipientEmail });
            }
        });
    }
    await loginDelay();
}

export async function authorizePanel(credentials: Partial<Record<string, unknown>>, request: Request): Promise<User> {
    const email = field(credentials, 'email').trim().toLowerCase();
    const password = field(credentials, 'password');
    const { ip, ua } = requestContext(request);

    if (!email || !password || email.length > 255 || password.length > 100) {
        throw new InvalidInputError();
    }

    if ((await failedAttemptsFromIp('sub_account', ip)) >= PANEL_IP_LIMIT) {
        console.warn(`[SECURITY] Panel login rate limited - IP: ${ip}`);
        throw new RateLimitedError();
    }

    const account = await SubAccount.findByEmail(email);
    if (!account) {
        await bcrypt.compare(password, NO_ACCOUNT_HASH);
        await trackLoginAttempt('sub_account', email, ip, ua, false);
        await loginDelay();
        throw new CredentialsSignin();
    }

    if (await SubAccount.isLocked(account.id)) throw new LockedError();
    if (!account.is_active) throw new InactiveError();

    if (!(await bcrypt.compare(password, account.password_hash))) {
        await panelLoginFailed(account, ip, ua);
        throw new CredentialsSignin();
    }
    if (account.totp_enabled_at) {
        const code = field(credentials, 'code').slice(0, 40);
        if (!code) throw new CodeRequiredError();
        if (!(await consumeTwoFactorCode('sub_accounts', account.id, code))) {
            await panelLoginFailed(account, ip, ua);
            throw new CodeInvalidError();
        }
    }

    await trackLoginAttempt('sub_account', email, ip, ua, true);
    await SubAccount.updateLastLogin(account.id, ip);

    return {
        id: `panel:${account.id}`,
        name: account.username,
        email: account.email,
        role: 'panel',
        accountId: account.id,
        username: account.username,
        apiKeyId: account.api_key_id,
        ip,
        ua,
        sid: crypto.randomBytes(16).toString('hex')
    };
}
