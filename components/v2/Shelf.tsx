'use client';

import { useEffect, useRef } from 'react';
import styles from './Shelf.module.css';

/** Ile pikseli w bok na piksel przewinięcia w dół. */
const SPEED = 1.5;
/** Jaką część drogi do pozycji strony tor nadrabia w jednej klatce (przy 60 fps). */
const EASE = 0.12;
/** Pochylenie kart: stopnie na piksel ruchu toru na klatkę i największe pochylenie. */
const SKEW = 0.05;
const MAX_SKEW = 4;
/** Paralaksa: o ile procent szerokości przesuwa się warstwa w ramce i ile ma zapasu powiększenia. */
const PARALLAX = 4;
const ZOOM = 1.1;
const FRAME_MS = 1000 / 60;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Półka przypięta do ekranu: przewijanie w dół przesuwa tor z grami w bok.
 * Tor jedzie SPEED razy szybciej niż strona, więc wysokość sekcji to ekran
 * + długość toru / SPEED: pionowy scroll "zużywa się" dokładnie na przejechanie
 * całej półki, a sekcja nie ciągnie się przez kilka ekranów. Na telefonie
 * i w bardzo niskim oknie (karty by się nie zmieściły) zwykłe przewijanie w bok.
 *
 * Tor nie jest przyklejony do pozycji strony, tylko ją goni (EASE na klatkę),
 * więc skoki kółka myszy zamieniają się w płynny ruch. Im szybciej jedzie,
 * tym mocniej karty się pochylają (SKEW). Gdy półki nie widać, tor od razu
 * staje na swoim miejscu.
 *
 * Karta najbliżej punktu skupienia dostaje [data-active] (kolor, obrót).
 * Punkt jedzie od 30% do 70% szerokości ekranu, więc na początku aktywna jest
 * pierwsza karta, a na końcu ostatnia. W trakcie przewijania i dopóki tor
 * jedzie, ma [data-scrolling] i nie reaguje na kursor: karty przejeżdżające
 * pod stojącą myszką nie migają po kolei efektem najechania.
 *
 * Element karty z [data-parallax] (zrzut w ramce) jest powiększony o ZOOM
 * i przesuwa się w ramce o najwyżej PARALLAX% w przeciwną stronę niż karta.
 * Przypięta półka ma [data-pinned].
 *
 * Płynność: co klatkę zmieniają się tylko transformacje (tor, pasek postępu,
 * warstwy paralaksy), ustawiane wprost na elementach, które mają własne warstwy
 * (will-change). Przeglądarka nie przelicza wtedy stylów reszty półki i nic
 * nie maluje od nowa: przesuwa gotowe warstwy na karcie graficznej.
 * Zrzuty z loading="lazy" w przyciętym torze wczytywałyby się dopiero, gdy
 * karta wjedzie na ekran (szare pole i skok w trakcie ruchu), więc ekran
 * przed półką wczytujemy i dekodujemy wszystkie obrazki toru.
 */
export function Shelf({ children, head }: { children: React.ReactNode; head: React.ReactNode }) {
    const outerRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const barRef = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        const outer = outerRef.current;
        const track = trackRef.current;
        const bar = barRef.current;
        if (!outer || !track || !bar) return;

        const media = window.matchMedia('(min-width: 900px) and (min-height: 540px) and (prefers-reduced-motion: no-preference)');
        const cards = Array.from(track.children) as HTMLElement[];
        const layers = cards.map(card => card.querySelector<HTMLElement>('[data-parallax]'));
        /** Długość toru w bok i długość przewijania w dół, która ją przejeżdża. */
        let distance = 0;
        let scroll = 0;
        /** Widoczna pozycja toru (0 = początek, 1 = koniec) i czas poprzedniej klatki. */
        let current = 0;
        let last = 0;
        let frame = 0;
        let idle = 0;
        /** Środek każdej karty w px od lewej krawędzi toru (bez przesunięcia). */
        let centers: number[] = [];
        /** Ostatnie przesunięcia warstw paralaksy, żeby nie zapisywać tych samych wartości co klatkę. */
        let shifts: string[] = [];
        let active = -1;

        const setActive = (index: number) => {
            if (index === active) return;
            cards[active]?.removeAttribute('data-active');
            cards[index]?.setAttribute('data-active', '');
            active = index;
        };

        /** Ustawia tor w pozycji progress; velocity to ruch toru w px na klatkę. */
        const render = (progress: number, velocity: number) => {
            const x = -progress * distance;
            const skew = clamp(velocity * SKEW, -MAX_SKEW, MAX_SKEW);
            track.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
            bar.style.transform = `scaleX(${progress.toFixed(4)})`;

            const focus = window.innerWidth * (0.3 + 0.4 * progress) - x;
            let nearest = 0;
            centers.forEach((center, i) => {
                if (Math.abs(center - focus) < Math.abs(centers[nearest] - focus)) nearest = i;
                // Odległość od punktu skupienia w szerokościach ekranu (od -1 do 1).
                const shift = (-clamp((center - focus) / window.innerWidth, -1, 1) * PARALLAX).toFixed(2);
                const layer = layers[i];
                if (layer && shift !== shifts[i]) layer.style.transform = `translate3d(${shift}%, 0, 0) scale(${ZOOM})`;
                shifts[i] = shift;
            });
            setActive(nearest);
        };

        /** Pozycja toru wynikająca z przewinięcia strony. */
        const target = () => (scroll > 0 ? clamp(-outer.getBoundingClientRect().top / scroll, 0, 1) : 0);

        const settle = () => {
            last = 0;
            clearTimeout(idle);
            idle = window.setTimeout(() => track.removeAttribute('data-scrolling'), 150);
        };

        const tick = (time: number) => {
            frame = 0;
            if (!media.matches || distance <= 0) return;
            const box = outer.getBoundingClientRect();
            const goal = target();
            const visible = box.bottom > 0 && box.top < window.innerHeight;
            const dt = last ? Math.min(4 * FRAME_MS, time - last) : FRAME_MS;
            last = time;

            const previous = current;
            current = visible ? current + (goal - current) * (1 - Math.pow(1 - EASE, dt / FRAME_MS)) : goal;
            if (Math.abs(goal - current) * distance < 0.5) current = goal;
            const moving = current !== goal;

            render(current, moving ? (-(current - previous) * distance * FRAME_MS) / dt : 0);
            if (moving) frame = requestAnimationFrame(tick);
            else settle();
        };

        const measure = () => {
            outer.toggleAttribute('data-pinned', media.matches);
            if (!media.matches) {
                outer.style.height = '';
                track.style.transform = '';
                track.removeAttribute('data-scrolling');
                bar.style.transform = '';
                layers.forEach(layer => layer?.style.removeProperty('transform'));
                shifts = [];
                distance = 0;
                setActive(-1);
                return;
            }
            distance = Math.max(0, track.scrollWidth - window.innerWidth);
            scroll = distance / SPEED;
            outer.style.height = `${window.innerHeight + scroll}px`;
            centers = cards.map(card => card.offsetLeft + card.offsetWidth / 2);
            // Nowy rozmiar: tor od razu na swoim miejscu, bez dojeżdżania.
            current = target();
            render(current, 0);
        };

        const schedule = () => {
            if (!media.matches) return;
            clearTimeout(idle);
            track.setAttribute('data-scrolling', '');
            if (!frame) frame = requestAnimationFrame(tick);
        };

        const preload = new IntersectionObserver(
            entries => {
                if (!entries.some(entry => entry.isIntersecting)) return;
                preload.disconnect();
                track.querySelectorAll('img').forEach(img => {
                    img.loading = 'eager';
                    img.decode().catch(() => {});
                });
            },
            { rootMargin: '100% 0px' }
        );
        preload.observe(outer);

        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(track);
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', schedule, { passive: true });
        media.addEventListener('change', measure);
        return () => {
            preload.disconnect();
            observer.disconnect();
            window.removeEventListener('resize', measure);
            window.removeEventListener('scroll', schedule);
            media.removeEventListener('change', measure);
            cancelAnimationFrame(frame);
            clearTimeout(idle);
        };
    }, []);

    return (
        <div ref={outerRef} className={styles.outer}>
            <div className={styles.pin}>
                {head}
                <div ref={trackRef} className={styles.track}>
                    {children}
                </div>
                <div className={styles.progress} aria-hidden="true">
                    <span ref={barRef} />
                </div>
            </div>
        </div>
    );
}
