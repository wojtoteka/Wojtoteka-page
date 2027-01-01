// Jedyne żądania do /api/auth, które wysyła strona: logowanie i wylogowanie
// z next-auth/react oraz dostawcy z auth.ts. /signin i /error odsyłają do strony
// logowania (tam trafia przeglądarka, gdy lista dostawców się nie wczyta).
const ALLOWED: Record<string, RegExp> = {
    GET: /^\/(providers|csrf|session|signin|error)\/?$/,
    POST: /^\/(callback\/(admin|panel)|signout)\/?$/
};

/** Czy to żądanie jest dla Auth.js. `path` bez początkowego /api/auth. */
export function isAuthRequest(method: string, path: string): boolean {
    return ALLOWED[method]?.test(path) ?? false;
}
