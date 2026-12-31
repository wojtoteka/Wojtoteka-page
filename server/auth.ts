import type { NextFunction, Request, Response } from 'express';
import { decode, encode, type JWT } from 'next-auth/jwt';
import { SESSION_COOKIE, SESSION_MAX_AGE, secureCookies, type Role } from '@/lib/auth/constants';
import { appSecret, parseCookieHeader } from '@/lib/security';

// Express odczytuje ten sam zaszyfrowany JWT, który wystawia Auth.js.
// Na każdym żądaniu do API panelu sprawdzamy to samo, co stara sesja:
// rolę, 30 minut bezczynności, IP z logowania i przeglądarkę.
// Aktywna sesja jest przedłużana (nowe ciasteczko z nowym terminem).

const IDLE_LIMIT_MS = SESSION_MAX_AGE * 1000;

const cookieOptions = (req: Request) => ({
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: secureCookies(req.protocol),
    path: '/'
});

export async function readSession(req: Request): Promise<JWT | null> {
    const raw = parseCookieHeader(req.headers.cookie, SESSION_COOKIE);
    if (!raw) return null;
    try {
        return await decode({ token: raw, secret: appSecret(), salt: SESSION_COOKIE });
    } catch {
        return null;
    }
}

function rejectSession(req: Request, res: Response, message: string): void {
    res.clearCookie(SESSION_COOKIE, cookieOptions(req));
    res.status(401).json({ message });
}

/** Przedłuża aktywną sesję: nowe ciasteczko z nowym terminem. */
async function extendSession(req: Request, res: Response, token: JWT): Promise<void> {
    req.auth = { ...token, lastActivity: Date.now() };
    const value = await encode({ token: req.auth, secret: appSecret(), salt: SESSION_COOKIE, maxAge: SESSION_MAX_AGE });
    res.cookie(SESSION_COOKIE, value, { ...cookieOptions(req), maxAge: SESSION_MAX_AGE * 1000 });
}

const sameBrowser = (req: Request, token: JWT) => token.ua === undefined || token.ua === (req.get('user-agent') || '').slice(0, 500);

/**
 * Czy zwykłą stronę ogląda zalogowany administrator (podgląd w czasie konserwacji).
 * Te same warunki co w panelu, ale bez odrzucania: bez sesji ktoś jest po prostu gościem.
 * Wejście na stronę to też aktywność, więc sesja się przedłuża.
 */
export async function isAdminVisit(req: Request, res: Response): Promise<boolean> {
    const token = await readSession(req);
    if (!token || token.role !== 'admin' || !sameBrowser(req, token)) return false;
    if (token.lastActivity && Date.now() - token.lastActivity > IDLE_LIMIT_MS) return false;
    if (token.ip && token.ip !== req.realIP) return false;
    if (!isBackgroundLoad(req)) await extendSession(req, res, token);
    return true;
}

/**
 * Next.js sam wczytuje strony na zapas i odświeża otwartą kartę (np. /status). To nie jest
 * aktywność człowieka: nie liczy się jako odwiedziny, a zostawiona karta nie trzyma sesji
 * administratora bez końca.
 */
export function isBackgroundLoad(req: Request): boolean {
    if (req.headers.rsc === undefined) return false;
    if (req.headers['next-router-prefetch'] !== undefined) return true;
    try {
        return new URL(req.get('referer') ?? '').pathname === req.path;
    } catch {
        return false;
    }
}

export function requireRole(role: Role) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        const token = await readSession(req);

        if (!token || token.role !== role) {
            console.warn(`[SECURITY] Unauthorized ${role} access attempt - ${req.method} ${req.originalUrl.split('?')[0]} - IP: ${req.realIP}`);
            res.status(401).json({ message: 'Zaloguj się ponownie.' });
            return;
        }

        if (token.lastActivity && Date.now() - token.lastActivity > IDLE_LIMIT_MS) {
            console.warn(`[SECURITY] Session timeout (${role}) - IP: ${req.realIP}`);
            rejectSession(req, res, 'Sesja wygasła po 30 minutach bezczynności.');
            return;
        }

        if (token.ip && token.ip !== req.realIP) {
            console.warn(`[SECURITY] Session IP mismatch (${role})! Session IP: ${token.ip}, Request IP: ${req.realIP}`);
            rejectSession(req, res, 'Sesja unieważniona: zmienił się adres IP.');
            return;
        }

        if (!sameBrowser(req, token)) {
            console.warn(`[SECURITY] Session User-Agent changed (${role}) - IP: ${req.realIP}`);
            rejectSession(req, res, 'Sesja unieważniona: zmieniła się przeglądarka.');
            return;
        }

        await extendSession(req, res, token);
        next();
    };
}

/** Zmienia dane w trwającej sesji (np. nowy login), bez wylogowania. */
export async function updateSession(req: Request, res: Response, patch: Partial<JWT>): Promise<void> {
    await extendSession(req, res, { ...req.auth!, ...patch });
}

export const requireAdmin = requireRole('admin');
export const requireSubAccount = requireRole('panel');
