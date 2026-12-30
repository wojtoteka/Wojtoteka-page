import bcrypt from 'bcryptjs';
import { Router, type Request, type Response } from 'express';
import { beginTwoFactor, consumeTwoFactorCode, disableTwoFactor, enableTwoFactor, renewBackupCodes, twoFactorStatus, type AccountTable } from '@/lib/auth/two-factor';
import { limits, str } from '@/server/middleware';

interface Owner {
    id: number;
    /** Nazwa widoczna w aplikacji z kodami. */
    label: string;
    passwordHash: string;
}

/**
 * Weryfikacja dwuetapowa w ustawieniach konta: te same trasy pod /api/admin i /api/panel.
 * Sesję, pochodzenie i CSRF sprawdza router, do którego to podpinamy.
 * Złe hasło to 400, nie 401: po 401 przeglądarka uznałaby, że sesja wygasła.
 */
export function twoFactorRouter(table: AccountTable, owner: (req: Request) => Promise<Owner | null>): Router {
    const router = Router();

    function handle(failure: string, action: (req: Request, res: Response, account: Owner) => Promise<void>) {
        return async (req: Request, res: Response): Promise<void> => {
            try {
                const account = await owner(req);
                if (!account) {
                    res.status(404).json({ message: 'Nie znaleziono konta.' });
                    return;
                }
                await action(req, res, account);
            } catch (error) {
                console.error('Error in two-factor settings:', error);
                res.status(500).json({ message: failure });
            }
        };
    }

    async function passwordOk(req: Request, res: Response, account: Owner): Promise<boolean> {
        const password = str(req.body.password).slice(0, 100);
        if (password && (await bcrypt.compare(password, account.passwordHash))) return true;
        res.status(400).json({ message: password ? 'Hasło jest nieprawidłowe.' : 'Podaj hasło.' });
        return false;
    }

    async function codeOk(req: Request, res: Response, account: Owner): Promise<boolean> {
        if (await consumeTwoFactorCode(table, account.id, str(req.body.code))) return true;
        res.status(400).json({ message: 'Kod jest nieprawidłowy albo był już użyty. Poczekaj na następny i wpisz go od razu.' });
        return false;
    }

    const log = (req: Request, account: Owner, what: string) => console.log(`[SECURITY] Two-factor ${what} - ${table} ${account.label} - IP: ${req.realIP}`);

    router.get('/', handle('Nie udało się sprawdzić ustawień logowania.', async (_req, res, account) => {
        res.json(await twoFactorStatus(table, account.id));
    }));

    router.post('/setup', limits.accountChange, handle('Nie udało się przygotować kodu QR.', async (req, res, account) => {
        if (!(await passwordOk(req, res, account))) return;
        const setup = await beginTwoFactor(table, account.id, account.label);
        if (setup) res.json(setup);
        else res.status(409).json({ message: 'Weryfikacja dwuetapowa jest już włączona. Odśwież stronę.' });
    }));

    router.post('/enable', limits.accountChange, handle('Nie udało się włączyć weryfikacji.', async (req, res, account) => {
        const codes = await enableTwoFactor(table, account.id, str(req.body.code));
        if (!codes) {
            res.status(400).json({ message: 'Kod się nie zgadza. Wpisz ten, który aplikacja pokazuje teraz, i sprawdź, czy zegar w telefonie ustawia się sam.' });
            return;
        }
        log(req, account, 'enabled');
        res.json({ message: 'Weryfikacja dwuetapowa jest włączona.', codes });
    }));

    router.post('/backup-codes', limits.accountChange, handle('Nie udało się utworzyć kodów.', async (req, res, account) => {
        if (!(await passwordOk(req, res, account)) || !(await codeOk(req, res, account))) return;
        const codes = await renewBackupCodes(table, account.id);
        log(req, account, 'backup codes renewed');
        res.json({ message: 'Nowe kody zapasowe są gotowe. Stare już nie działają.', codes });
    }));

    router.post('/disable', limits.accountChange, handle('Nie udało się wyłączyć weryfikacji.', async (req, res, account) => {
        if (!(await passwordOk(req, res, account)) || !(await codeOk(req, res, account))) return;
        await disableTwoFactor(table, account.id);
        log(req, account, 'disabled');
        res.json({ message: 'Weryfikacja dwuetapowa jest wyłączona.' });
    }));

    return router;
}
