# Wojtoteka - strona

Backend i frontend serwisu **wojtoteka.ovh**: formularz kontaktowy, panel administratora,
panel skrzynki dla klientów API, publiczne API dla wiadomości, skracacz linków z filtrem
bezpieczeństwa, hosting plików, strona statusu i strona z grami na Androida.
TypeScript, Next.js (App Router) jako warstwa widoku, Express jako serwer, Auth.js do logowania, MariaDB.

---

## Co to robi

**Formularz kontaktowy.** Wiadomości lądują w bazie, a na skrzynkę idzie powiadomienie SMTP.
Przed zapisem: hCaptcha, limit 5 wiadomości na godzinę z IP, token CSRF i sprawdzenie blokady IP.

**Panel administratora (`/admin`).** Wiadomości z eksportem CSV, klucze API, konta panelu,
blokady IP (formularz albo cała strona, na czas lub na stałe), ogłoszenia na wybranych
podstronach, krótkie linki, pliki, linki na stronie głównej, wysyłka maili, tryb konserwacji
i statystyki odwiedzin. „Odpowiedz” przy wiadomości otwiera wysyłkę maila z gotowym odbiorcą,
tematem `Re:` i cytatem, a odpowiedź na taki mail trafia już na kontakt@wojtoteka.ovh.
W trybie konserwacji zalogowany administrator może włączyć „Podgląd dla mnie” i widzieć zamknięte strony
normalnie, ze znacznikiem w rogu, podczas gdy goście widzą stronę przerwy.

**Domeny klientów (`/admin/domeny`).** Terminy odnowienia, ceny, usługi, kontakty i wpłaty. Jeden klient
może mieć kilka domen. Datę wygaśnięcia podaje rejestr (RDAP, a gdy go brak, WHOIS na porcie 43, bez kluczy API),
każda domena jest sprawdzana raz na dobę. Rejestry, które nie ujawniają daty (np. `.eu`), wymagają wpisania jej
ręcznie. Maile z przypomnieniem idą domyślnie 30, 14 i 7 dni przed końcem oraz w dniu wygaśnięcia, osobny mail
potwierdza każdą zmianę terminu, także ręczną. Ręczne przedłużenie można cofnąć przez 7 dni. Gdy data w panelu i w rejestrze się różnią, liczy się
późniejsza. Adres, progi i godzinę ustawia się w panelu, a listę można wkleić z notatnika.
Kod: [`lib/domains/`](lib/domains), [`server/routes/domains.ts`](server/routes/domains.ts).

**Bot RoyalCasino (`/admin/royal`, `/RoyalCasinoBot/ranking`).** Strona łączy się z bazą bota
(ten sam serwer MariaDB, osobna baza, zmienne `DB_ROYAL_*` w `.env`). Publicznie: ranking graczy
z nickami i awatarami, serwer kontra serwer, jackpot i wygrane tygodnia. W panelu: pulpit z eventami
i konserwacją, karta gracza (saldo, blokady, zamrożenie, limity, notatki, obserwacja, usuwanie konta),
logi gier, podejrzani, rankingi, serwery, zgłoszenia, wypłaty, jackpot, log admina, narzędzia i akcje masowe. Zmiany salda idą pod tą samą blokadą `GET_LOCK` co w bocie, a każda akcja trafia
do logu admina bota (`admin_audit`). Kod: [`lib/royal/`](lib/royal), [`server/routes/royal.ts`](server/routes/royal.ts).

**Panel skrzynki (`/panel`).** Właściciel klucza API czyta swoje wiadomości, blokuje adresy,
zmienia hasło i włącza weryfikację dwuetapową. Reset hasła kodem z maila.

**Publiczne API.** `POST /api/v1/contact` z nagłówkiem `X-API-Key`. Pola, limity i przykłady
są na stronie `/api`, razem z testerem na żywo.

**API Status.** Publiczne `GET /api/v1/status/*` bez kluczy (limit 60 żądań na minutę z IP):
stan serwerów z HetrixTools, dostępność z 30 dni, obciążenie, ogłoszenia serwerów przypisane
w panelu do konkretnych serwerów oraz zdarzenia dla botów (`/events` i strumień SSE `/stream`).
Dokumentacja na `/api/status`, logika w [`lib/status-api.ts`](lib/status-api.ts).

**Skracacz linków.** `/url/:code` z konfigurowalnym filtrem: wymóg HTTPS, czarna lista domen,
słowa kluczowe, wyjątki i log zablokowanych prób. Polityka siedzi w
[`s_url/security-config.ts`](s_url/security-config.ts) i [`s_url/blocked-domains.ts`](s_url/blocked-domains.ts).

**Hosting plików.** `/file/:code`, upload przez panel (do 100 MB), pobieranie albo podgląd.

**Gry.** Strona `/gry` opisuje dwie gry na Androida z Google Play: Fishing Party
i Nightdrive. Dane gier są w [`lib/games.ts`](lib/games.ts).

---

## Stos

| Warstwa | Technologia |
|---|---|
| Język | TypeScript |
| Widok | Next.js 16 (App Router), React 19, CSS Modules |
| Serwer | Express 5 (custom server Next.js) |
| Logowanie | Auth.js v5 (`next-auth`), sesja JWT w ciasteczku `wt.session` |
| Baza | MariaDB / MySQL (`mysql2`) |
| Bezpieczeństwo | Helmet (CSP), CSRF, `express-rate-limit`, hCaptcha, blokady IP |
| Poczta | Nodemailer |
| Pliki | Multer |

## Układ

```
server/                Express: nagłówki, blokady, konserwacja, limity, trasy API
  index.ts             start serwera, spina Express z Next.js
  auth.ts              odczyt i przedłużanie sesji Auth.js, powiązanie z IP i przeglądarką
  middleware.ts        limity, CSRF, sprawdzanie pochodzenia żądania
  routes/              public.ts, admin.ts, domains.ts, panel.ts, two-factor.ts, resources.ts
auth.ts                konfiguracja Auth.js (logowanie admina i konta panelu)
app/                   strony Next.js
  (v2)/                strona główna, gry, kontakt, API, skracacz, status, polityki
  (v2-system)/         budowa, wkrótce, niedostępne
  admin/, panel/       panele (logowanie + widoki chronione sesją)
components/            komponenty React i ich style (*.module.css)
lib/                   baza, modele, mailer, bezpieczeństwo, skracacz, pliki, gry, domeny klientów
s_url/                 polityka skracacza linków
public/                grafiki, RoyalCasinoBot, eksperymenty
```

## Logowanie

Auth.js obsługuje dwa rodzaje kont przez dostawców `credentials`: `admin` (login i hasło)
oraz `panel` (email i hasło). Zachowane są zabezpieczenia z poprzedniej wersji:

- blokada konta po 5 nieudanych próbach na 15 minut i alert mailem,
- limit nieudanych prób z jednego IP (adres ustala [`lib/client-ip.ts`](lib/client-ip.ts), z Cloudflare i bez),
- sesja wygasa po 30 minutach bez aktywności,
- sesja przestaje działać, gdy zmieni się IP albo przeglądarka.

**Weryfikacja dwuetapowa** (kody z aplikacji, TOTP) jest domyślnie wyłączona. Każdy włącza ją sobie sam:
administrator w „Ustawieniach”, konto panelu w zakładce „Konto”. Przy włączaniu dostaje się 8 jednorazowych
kodów zapasowych. Sekret leży w bazie zaszyfrowany kluczem z `AUTH_SECRET`, więc po zmianie `AUTH_SECRET` kody
z aplikacji przestają pasować (kody zapasowe działają dalej). Gdy zginie telefon i kody: klientowi drugi etap
wyłącza administrator w „Kontach panelu”, a administratorowi polecenie `npm run 2fa:off` na serwerze.
Kod: [`lib/auth/totp.ts`](lib/auth/totp.ts), [`lib/auth/two-factor.ts`](lib/auth/two-factor.ts).

Stare sesje (`sessionId`) po aktualizacji przestają działać, więc trzeba zalogować się ponownie.

## Uruchomienie

```bash
cp .env.example .env   # baza, SMTP, hCaptcha, AUTH_SECRET
npm install
npm run dev            # tryb deweloperski, domyślnie http://localhost:7000
npm run build          # build Next.js
npm start              # produkcyjnie (po npm run build)
npm run preview        # podgląd bez bazy (po npm run build): same strony publiczne
npm run typecheck      # kontrola typów
npm run 2fa:off        # awaryjnie: wyłącza weryfikację dwuetapową administratora
```

W podglądzie bez klucza HetrixTools strona `/status` pokazuje przykładowy serwer
i jedną przerwę z [`lib/status-preview.ts`](lib/status-preview.ts), żeby było widać jej układ.

Build używa webpacka, bo Turbopack nie działa na dyskach exFAT. Plik
`scripts/exfat-readlink.cjs` poprawia też błąd `readlink` na takich dyskach.

## Uwagi

Repozytorium jest wycinkiem działającego serwisu: kod i lekkie assety. Poza gitem zostają
`.env` z hasłami, katalog `uploads/` z plikami użytkowników, zrzuty bazy oraz ciężkie binaria
(instalatory, muzyka, wideo), które serwer trzyma na dysku i wydaje pod tymi samymi adresami.

## Licencja

Kod udostępniony do wglądu w celach portfolio.
