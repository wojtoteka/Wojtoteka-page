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
    const clean = pathname.replace(/\/$/, '') || '/';
    return scope.paths.some(entry => {
        const target = (entry || '').replace(/\/$/, '') || '/';
        return clean === target || clean.startsWith(target + '/');
    });
}
