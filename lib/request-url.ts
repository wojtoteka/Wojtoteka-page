/**
 * Ta sama strona ma jeden zapis adresu. `/img/../gry`, `/./gry` i `/%67ry` to dla Next.js po prostu
 * `/gry`, ale dla sprawdzeń po początku ścieżki (konserwacja, blokady IP, limit logowania)
 * to był inny, przepuszczany adres. Porządkujemy go raz, zanim cokolwiek go obejrzy.
 *
 * Przeglądarki wysyłają adresy już uporządkowane, więc zwykłych żądań to nie zmienia.
 * Zwraca null, gdy adresu nie da się odczytać.
 */
export function normalizeUrl(url: string): string | null {
    const queryAt = url.indexOf('?');
    const rawPath = queryAt === -1 ? url : url.slice(0, queryAt);
    const query = queryAt === -1 ? '' : url.slice(queryAt);

    // Litery, cyfry i -._~ znaczą to samo zakodowane i wprost (RFC 3986). Reszty nie ruszamy.
    let path = rawPath.replace(/%[0-9a-f]{2}/gi, code => {
        const char = String.fromCharCode(parseInt(code.slice(1), 16));
        return /[A-Za-z0-9\-._~]/.test(char) ? char : code;
    });
    path = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/');

    if (/\/\.{1,2}(\/|$)/.test(path)) {
        try {
            path = new URL(`http://x${path}`).pathname;
        } catch {
            return null;
        }
    }
    // Powtarzamy, aż nic się nie zmieni: „%2%65” dopiero po odkodowaniu staje się kropką „%2e”.
    const result = path + query;
    return result === url ? result : normalizeUrl(result);
}
