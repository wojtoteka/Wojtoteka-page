// Reguły trybu konserwacji bez zależności od serwera: używa ich Express, strona
// przerwy i znacznik podglądu w przeglądarce.

export interface MaintenanceScope {
    mode: 'off' | 'full' | 'paths';
    paths: string[];
}

/** Czy ścieżka jest objęta konserwacją (dotyczy też podstron: /gry obejmuje /gry/x). */
export function isUnderMaintenance(scope: MaintenanceScope, pathname: string): boolean {
    if (scope.mode === 'off') return false;
    if (scope.mode === 'full') return true;
    // Wielkość liter bez znaczenia: Express nie rozróżnia jej w adresach (np. /URL/kod).
    const clean = pathname.toLowerCase().replace(/\/$/, '') || '/';
    return scope.paths.some(entry => {
        const target = (entry || '').toLowerCase().replace(/\/$/, '') || '/';
        return clean === target || clean.startsWith(target + '/');
    });
}

// Strony z dokumentacją leżą pod /api, ale to zwykłe podstrony: obowiązuje je konserwacja i blokady IP.
const DOCS_PAGES = new Set(['/api', '/api/status']);
export const isDocsPage = (pathname: string) => DOCS_PAGES.has(pathname.replace(/\/$/, ''));

/** Czy ścieżka leży w folderze: /admin i /admin/x, ale nie /administracja. */
export const isInside = (pathname: string, folder: string) => pathname === folder || pathname.startsWith(folder + '/');

/** Co działa mimo przerwy: panele, API, pliki strony i sama strona przerwy. */
export function isMaintenanceExempt(pathname: string): boolean {
    if (isDocsPage(pathname)) return false;
    if (pathname === '/budowa') return true;
    if (['/api', '/_next', '/img', '/uploads', '/cdn-cgi', '/admin', '/panel', '/.well-known'].some(folder => isInside(pathname, folder))) return true;
    // Pliki, np. favicon.ico i robots.txt. Strona zapisana jako .html to dalej strona.
    return /\.(?!html?$)[a-z0-9]+$/i.test(pathname);
}
