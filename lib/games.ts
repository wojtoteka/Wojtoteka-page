// Katalog gier: obie są na Androida i do pobrania z Google Play. Kolory planszy (bg)
// i obrysu grafiki (frame) wzięte z grafik samych gier, więc każda plansza na /gry
// ma paletę swojej gry. Zrzuty ekranu są z prawdziwej rozgrywki, loga to ikony gier
// w jednym rozmiarze.

export interface Game {
    slug: string;
    title: string;
    /** Strona gry w Google Play. */
    href: string;
    /** Zrzut z rozgrywki (public/img/gry/ekrany), pokazywany na stronie głównej. */
    shot: { src: string; width: number; height: number };
    /** Logo gry, kwadrat 512 px (public/img/gry/loga), pokazywane na /gry. */
    logo: { src: string; alt: string; pixel?: boolean };
    bg: string;
    frame: string;
    /** Przechylenie grafiki w stopniach: każda leży trochę inaczej. */
    tilt: number;
    /** Kilka zdań o grze, pokazywane na /gry. */
    about?: string;
}

export const GAMES: Game[] = [
    {
        slug: 'fishing-party-2',
        title: 'Fishing Party 2.0',
        href: 'https://play.google.com/store/apps/details?id=wojtoteka.ovh.fishingparty&hl=pl',
        shot: { src: '/img/gry/ekrany/fishing-party-2.webp', width: 1024, height: 500 },
        logo: { src: '/img/gry/loga/fishing-party-2.webp', alt: 'Logo Fishing Party 2.0: rybak w łódce, a obok paszcza rekina, pixel art', pixel: true },
        bg: '#073a68',
        frame: '#ffc12e',
        tilt: 2,
        about: 'Łów ryby, uciekaj przed bestiami i buduj własne poziomy. 1000 poziomów w 40 światach, ranking online, za darmo i bez reklam.'
    },
    {
        slug: 'night-drive-2',
        title: 'Night Drive 2.0',
        href: 'https://play.google.com/store/apps/details?id=wojtoteka.nightdrive&hl=pl',
        shot: { src: '/img/gry/ekrany/night-drive-2.webp', width: 980, height: 612 },
        logo: { src: '/img/gry/loga/night-drive-2.webp', alt: 'Logo Night Drive 2.0: pasiaste słońce nad pustą autostradą w stylu lat 80.' },
        bg: '#1d1030',
        frame: '#ffc79a',
        tilt: 2.5
    }
];
