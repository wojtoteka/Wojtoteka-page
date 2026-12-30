import './env';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { inspect } from 'node:util';
import type { UrlWithParsedQuery } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import next from 'next';
import { pool, initDatabase, testConnection } from '@/lib/db';
import { clientIp } from '@/lib/client-ip';
import { mailer } from '@/lib/mailer';
import { Message } from '@/lib/models/message';
import { isUnderMaintenance } from '@/lib/maintenance';
import { ADMIN_PREVIEW_HEADER, CLIENT_IP_HEADER, sanitizeIp } from '@/lib/security';
import { isAdminVisit } from '@/server/auth';
import { deleteExpiredShortUrls } from '@/lib/shortener';
import { deleteExpiredFiles, ensureUploadsDir } from '@/lib/files';
import { blockedPage } from '@/server/blocked-page';
import { getMaintenanceConfig } from '@/server/maintenance';
import { getTrackedPaths } from '@/server/tracked-paths';
import { limits } from '@/server/middleware';
import { publicRouter } from '@/server/routes/public';
import { adminRouter } from '@/server/routes/admin';
import { domainsRouter } from '@/server/routes/domains';
import { royalRouter } from '@/server/routes/royal';
import { panelRouter } from '@/server/routes/panel';
import { createResourceRouter } from '@/server/routes/resources';
import { statusApiRouter } from '@/server/routes/status-api';
import { deleteOldEvents, statusTick } from '@/lib/status-api';
import { domainsTick } from '@/lib/domains/store';
import { installQuietLogs } from '@/server/quiet-logs';

installQuietLogs();

const dev = process.env.NODE_ENV !== 'production';
// Produkcja wymusza HTTPS. HTTPS_REDIRECT=off pozwala uruchomić build lokalnie po http.
const preview = process.env.WOJTOTEKA_PREVIEW === '1';
const httpsOnly = !dev && !preview && process.env.HTTPS_REDIRECT !== 'off';
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

// Webpack zamiast Turbopacka: Turbopack tworzy dowiązania (junction) w .next/,
// a tych nie obsługują m.in. dyski exFAT. Build (`npm run build`) też używa webpacka.
const nextApp = next({ dev, dir: process.cwd(), hostname: HOST, port: PORT, webpack: true });
const handle = nextApp.getRequestHandler();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// ---------- Adres klienta ----------
// Ustalony raz (lib/client-ip.ts), oczyszczony i przekazany do Next.js własnym
// nagłówkiem. Nagłówek jest zawsze nadpisywany, więc klient nie może go podrobić.
app.use((req, _res, nextFn) => {
    req.realIP = sanitizeIp(clientIp(req.headers, req.socket.remoteAddress));
    req.headers[CLIENT_IP_HEADER] = req.realIP;
    // Protokół klienta (z uwzględnieniem trust proxy) dla Auth.js w Next.js:
    // od niego zależy flaga Secure ciasteczka sesji. Też zawsze nadpisywany.
    req.headers['x-forwarded-proto'] = req.protocol;
    nextFn();
});

app.use((req, res, nextFn) => {
    if (httpsOnly && !req.secure && req.get('x-forwarded-proto') !== 'https') {
        return res.redirect('https://' + req.get('host') + req.url);
    }
    nextFn();
});

// ---------- Nagłówki bezpieczeństwa ----------
const hcaptcha = ['https://hcaptcha.com', 'https://*.hcaptcha.com'];

// Jednorazowy nonce na każde żądanie. Skrypty inline Next.js (dane strony)
// dostają go automatycznie, więc script-src obywa się bez 'unsafe-inline'.
app.use((_req, res, nextFn) => {
    res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
    nextFn();
});

const nonce = (_req: unknown, res: unknown) => `'nonce-${(res as Response).locals.cspNonce}'`;

app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                // Wszystko, czego nie wymieniono niżej, jest zablokowane.
                defaultSrc: ["'none'"],
                // 'unsafe-eval' i websocket tylko w trybie deweloperskim (HMR).
                scriptSrc: ["'self'", nonce, 'https://js.hcaptcha.com', ...hcaptcha, ...(dev ? ["'unsafe-eval'"] : [])],
                scriptSrcAttr: ["'none'"],
                // Na produkcji style idą z plików CSS, bez znaczników <style>. W trybie
                // deweloperskim Next.js wstrzykuje je inline, stąd tam 'unsafe-inline'.
                styleSrc: ["'self'", dev ? "'unsafe-inline'" : nonce, ...hcaptcha],
                // Atrybuty style="" (React, hCaptcha) nie mogą mieć nonce.
                styleSrcAttr: ["'unsafe-inline'"],
                frameSrc: hcaptcha,
                connectSrc: ["'self'", ...hcaptcha, ...(dev ? ['ws:', 'wss:'] : [])],
                imgSrc: ["'self'", 'data:', 'blob:'],
                fontSrc: ["'self'"],
                manifestSrc: ["'self'"],
                workerSrc: ["'self'"],
                objectSrc: ["'none'"],
                mediaSrc: ["'self'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'none'"],
                upgradeInsecureRequests: httpsOnly ? [] : null
            }
        },
        hsts: httpsOnly ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
        frameguard: { action: 'deny' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
    })
);

// Next.js szuka nonce w nagłówku CSP żądania. Zawsze nadpisywany, więc
// klient nie może podsunąć własnego nonce.
app.use((req, res, nextFn) => {
    req.headers['content-security-policy'] = String(res.getHeader('Content-Security-Policy') ?? '');
    nextFn();
});

// Stare strony statyczne w public/ mają atrybuty onclick, więc dostają
// dokładnie tę politykę, którą miała cała strona przed przejściem na Next.js.
const LEGACY_STATIC_PATH = /^\/(RoyalCasinoBot|inne)(\/|$)/;
const LEGACY_CSP = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' https://js.hcaptcha.com https://hcaptcha.com`,
    "script-src-attr 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `frame-src ${hcaptcha.join(' ')}`,
    "connect-src 'self' https://hcaptcha.com",
    "img-src 'self' data:",
    "font-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'"
].join('; ');

// Te adresy leżą w folderach starych stron, ale renderuje je Next.js
// z własną polityką z helmeta.
const NEXT_PAGE_PATH = /^\/(RoyalCasinoBot(\/(polityka|regulamin|ranking))?)\/?$/;

app.use((req, res, nextFn) => {
    if (LEGACY_STATIC_PATH.test(req.path) && !NEXT_PAGE_PATH.test(req.path)) res.setHeader('Content-Security-Policy', LEGACY_CSP);
    nextFn();
});

// ---------- Fałszywe Server Actions ----------
// Strona nie ma żadnej Server Action ('use server'), więc żądanie z nagłówkiem
// Next-Action to skaner (zwykle szuka podatności w React Server Components).
// Bez tego Next.js przy każdym wypisuje do logu „Server Reference ID did not match”.
app.use((req, res, nextFn) => {
    if (req.headers['next-action'] !== undefined) {
        res.status(404).type('text/plain').send('Not found');
        return;
    }
    nextFn();
});

// ---------- Renderowanie stron błędów przez Next.js ----------
// app.render() i app.render404() są przestarzałe: podmieniamy ścieżkę w adresie
// i oddajemy żądanie zwykłemu handlerowi Next.js. Handler sam ustawia status 200,
// więc na czas renderu przypinamy nasz kod odpowiedzi.
function renderPage(req: Request, res: Response, pathname: string, status: number): Promise<void> {
    Object.defineProperty(res, 'statusCode', { get: () => status, set: () => {}, configurable: true });
    // Gotowy obiekt zamiast url.parse(): ten jest przestarzały (DEP0169), a ścieżka jest stała.
    const parsedUrl = { pathname, path: pathname, href: pathname, query: {}, search: null, hash: null } as UrlWithParsedQuery;
    return handle(req, res, parsedUrl);
}

function renderNotFound(req: Request, res: Response): Promise<void> {
    return renderPage(req, res, '/_not-found', 404);
}

function renderUnavailable(req: Request, res: Response): Promise<void> {
    res.setHeader('Retry-After', '300');
    return renderPage(req, res, '/niedostepne', 503);
}

// Strony z dokumentacją (Next.js): /api (formularz) i /api/status (API Status).
// Leżą pod /api, ale to zwykłe podstrony: obowiązują je blokady IP i konserwacja.
const DOCS_PAGES = new Set(['/api', '/api/status']);
const isDocsPage = (p: string) => DOCS_PAGES.has(p.replace(/\/$/, ''));

// ---------- Blokada IP na całą stronę ----------
app.use(async (req, res, nextFn) => {
    const p = req.path;
    if (preview) return nextFn();
    if ((p.startsWith('/api/') && !isDocsPage(p)) || p.startsWith('/admin') || p.startsWith('/panel') || p.startsWith('/img/')) return nextFn();
    try {
        if (req.realIP !== 'unknown' && (await Message.isIPBannedSiteWide(req.realIP))) {
            res.status(403).type('html').send(blockedPage());
            return;
        }
    } catch {
        // przy błędzie bazy nie blokujemy
    }
    nextFn();
});

// ---------- Tryb konserwacji ----------
app.use(async (req, res, nextFn) => {
    delete req.headers[ADMIN_PREVIEW_HEADER]; // ustawiamy go tylko my, niżej
    if (req.method !== 'GET' || preview) return nextFn();
    // ?dev omija stronę budowy, żeby dało się podejrzeć stronę w trakcie prac.
    // To nie jest zabezpieczenie, tylko wygodny przełącznik dla autora.
    if ('dev' in req.query) return nextFn();
    const p = req.path;
    if (
        (p.startsWith('/api/') && !isDocsPage(p)) ||
        p.startsWith('/_next/') ||
        p.startsWith('/img/') ||
        p.startsWith('/uploads/') ||
        p.startsWith('/cdn-cgi/') ||
        p.startsWith('/admin') ||
        p.startsWith('/panel') ||
        p === '/budowa' ||
        p.includes('.')
    ) {
        return nextFn();
    }
    try {
        const config = await getMaintenanceConfig();
        const closed = isUnderMaintenance(config, p);
        // Podgląd: zalogowany administrator widzi zamknięte strony normalnie. Nagłówek dostają też
        // strony otwarte, bo przejście z nich na zamkniętą nie przeładowuje układu ze znacznikiem.
        if (config.mode !== 'off' && config.adminPreview && (await isAdminVisit(req, res))) {
            req.headers[ADMIN_PREVIEW_HEADER] = '1';
            res.locals.skipStats = closed;
            return nextFn();
        }
        if (closed) {
            res.setHeader('Retry-After', '3600');
            await renderPage(req, res, '/budowa', 503);
            return;
        }
    } catch {
        // błąd bazy: pokazujemy normalną stronę
    }
    nextFn();
});

// ---------- Pliki statyczne: grafiki, stare podstrony ----------
// Folder z index.html (np. eksperyment w /inne) bez końcowego ukośnika dostaje
// przekierowanie z ukośnikiem, bo takie strony ładują zasoby ścieżkami względnymi.
// Folder bez index.html (np. /RoyalCasinoBot z samymi grafikami) idzie dalej do Next.js,
// dlatego express.static ma wyłączone własne przekierowanie folderów.
const PUBLIC_ROOT = path.join(process.cwd(), 'public');
const folderIndex = new Map<string, boolean>();

function hasFolderIndex(urlPath: string): boolean {
    let cached = folderIndex.get(urlPath);
    if (cached === undefined) {
        let target: string;
        try {
            target = path.join(PUBLIC_ROOT, decodeURIComponent(urlPath), 'index.html');
        } catch {
            return false;
        }
        cached = target.startsWith(PUBLIC_ROOT + path.sep) && fs.existsSync(target);
        folderIndex.set(urlPath, cached);
    }
    return cached;
}

app.use((req, res, nextFn) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && req.path.length > 1 && !req.path.endsWith('/') && hasFolderIndex(req.path)) {
        const query = req.originalUrl.slice(req.path.length);
        res.redirect(301, req.path + '/' + query);
        return;
    }
    nextFn();
});

// ---------- Statystyki odwiedzin (tylko ścieżki istniejące w kodzie) ----------
// Stoi za przekierowaniem folderów, żeby /folder i /folder/ nie liczyły się podwójnie.
app.use((req, res, nextFn) => {
    if (req.method === 'GET' && !preview && !res.locals.skipStats) {
        const cleanPath = req.path.replace(/\/$/, '') || '/';
        if (getTrackedPaths().has(cleanPath)) {
            pool.query(
                'INSERT INTO page_views (path, date, count, last_seen) VALUES (?, CURDATE(), 1, NOW()) ON DUPLICATE KEY UPDATE count = count + 1, last_seen = NOW()',
                [cleanPath]
            ).catch(() => {});
        }
    }
    nextFn();
});

app.use(express.static('public', { index: 'index.html', redirect: false }));

// ---------- Auth.js (obsługuje Next.js, body nie może być wcześniej sparsowane) ----------
// Logowanie to tylko POST na /callback/admin albo /callback/panel (dostawcy z auth.ts).
// Inny /callback (bez dostawcy, z obcym dostawcą, GET) to skaner, a Auth.js
// wypisywał przy każdym „InvalidProvider” z pełnym stosem wywołań.
const AUTH_CALLBACK = /^\/callback\/(admin|panel)\/?$/;

app.use(
    '/api/auth',
    (req, res, nextFn) => {
        if (!req.path.startsWith('/callback')) return nextFn();
        if (req.method !== 'POST' || !AUTH_CALLBACK.test(req.path)) {
            res.status(404).type('text/plain').send('Not found');
            return;
        }
        limits.authCallback(req, res, nextFn);
    },
    (req, res) => {
        req.url = req.originalUrl;
        return handle(req, res);
    }
);

// ---------- API ----------
app.use('/api', express.json({ limit: '1mb' }), express.urlencoded({ extended: true, limit: '1mb' }));

app.use((err: unknown, req: Request, res: Response, nextFn: NextFunction) => {
    if ((err as { type?: string })?.type === 'entity.parse.failed') {
        console.warn(`[SECURITY] Malformed JSON body - ${req.method} ${req.path} - IP: ${req.realIP}`);
        res.status(400).json({ message: 'Nieprawidłowy JSON w body żądania', details: 'Sprawdź składnię JSON (przecinki, cudzysłowy, nawiasy).' });
        return;
    }
    nextFn(err);
});

// Przed /api/admin: panel bota i domeny mają własne, luźniejsze limity żądań.
app.use('/api/admin/royal', royalRouter);
app.use('/api/admin/domains', domainsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/panel', panelRouter);
app.use('/api/v1/status', statusApiRouter);
app.use('/api', publicRouter);
app.use('/api', (req, res, nextFn) => {
    if (isDocsPage(req.originalUrl.split('?')[0])) return nextFn();
    res.status(404).json({ message: 'Nie ma takiego endpointu.' });
});

// ---------- Krótkie linki, pliki, statyczne podstrony ----------
app.use(createResourceRouter({ notFound: renderNotFound, serverError: renderUnavailable }));

// ---------- Wszystko inne renderuje Next.js ----------
app.use((req, res) => handle(req, res));

app.use((err: unknown, req: Request, res: Response, _nextFn: NextFunction) => {
    // Błąd klienta (np. URIError 400 przy adresie ze złym „%", typu /0%) to nie
    // awaria serwera: odpowiadamy jego kodem i nie zaśmiecamy dziennika.
    const status = (err as { status?: unknown; statusCode?: unknown } | null)?.status ?? (err as { statusCode?: unknown } | null)?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
        if (!res.headersSent) res.status(status).type('text/plain').send(status === 400 ? 'Bad request' : 'Error');
        return;
    }
    // Pusty string albo obiekt bez treści nie zostawia w logu żadnego śladu - inspect pokaże, co przyszło.
    console.error(`Unhandled error - ${req.method} ${req.originalUrl.split('?')[0]}:`, err instanceof Error ? err : inspect(err));
    if (res.headersSent) return;
    if (req.path.startsWith('/api/')) res.status(500).json({ message: 'Błąd serwera.' });
    else void renderUnavailable(req, res);
});

// ---------- Nasłuch ----------
// Przeglądarka i nginx wysyłają zawsze adres zaczynający się od „/”. Inne formy
// (`*`, `http://host/…`, ze spacją albo „#”) to skanery: Express parsuje je
// przestarzałym url.parse() (ostrzeżenie DEP0169), a Next.js rzuca „Invalid URL”.
// Odrzucamy je, zanim dotrą do Expressa.
const ORIGIN_FORM = /^\/[^\s#\u00a0\ufeff]*$/;

function listen(callback: (error?: Error) => void): void {
    const server = http.createServer((req, res) => {
        if (!req.url || !ORIGIN_FORM.test(req.url)) {
            res.writeHead(400, { 'Content-Type': 'text/plain', Connection: 'close' }).end('Bad request');
            return;
        }
        app(req, res);
    });
    server.once('error', error => callback(error));
    server.listen(PORT, HOST, () => callback());
}

// Błąd nasłuchu (np. zajęty port) trafia do callbacka listen.
function listenFailed(error: Error | undefined): boolean {
    if (!error) return false;
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
        console.error(`[SERWER] Port ${PORT} jest zajęty. Zamknij inny serwer albo zmień PORT w .env.`);
    } else {
        console.error('[SERWER] Błąd nasłuchu:', error);
    }
    process.exit(1);
}

async function startPreview(): Promise<void> {
    await nextApp.prepare();
    listen(error => {
        if (listenFailed(error)) return;
        console.log(`
[PODGLĄD] http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT} (bez bazy danych)`);
        console.log('[PODGLĄD] Strony publiczne działają. Logowanie, formularze i panele wymagają bazy.');
    });
}

async function start(): Promise<void> {
    if (preview) return startPreview();
    try {
        if (!(await testConnection())) throw new Error('Brak połączenia z bazą danych');
        await initDatabase();
        ensureUploadsDir();
        void mailer.verifyConnection();

        const cleanup = () => Promise.all([deleteExpiredShortUrls(), deleteExpiredFiles(), deleteOldEvents()]).catch(error =>
            console.error('Error during expired entries cleanup:', error)
        );
        void cleanup();
        setInterval(cleanup, 5 * 60 * 1000);

        // API Status: ogłoszenia z harmonogramem i zmiany stanu serwerów (zdarzenia dla botów).
        void statusTick();
        setInterval(() => void statusTick(), 30 * 1000);

        // Domeny klientów: sprawdzanie w rejestrze (każda raz na dobę) i maile z przypomnieniami.
        void domainsTick();
        setInterval(() => void domainsTick(), 5 * 60 * 1000);

        await nextApp.prepare();

        listen(error => {
            if (listenFailed(error)) return;
            console.log(`\n[SERWER] http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT} (${dev ? 'dev' : 'produkcja'})`);
            console.log(`[SERWER] Panel admina: /admin, panel skrzynki: /panel, API: /api/v1/contact`);
            if (HOST === '127.0.0.1') console.log('[SERWER] Nasłuch tylko na localhost, niedostępny z innych urządzeń w sieci.');
        });
    } catch (error) {
        console.error('[SERWER] Błąd podczas uruchamiania:', error);
        process.exit(1);
    }
}

void start();
