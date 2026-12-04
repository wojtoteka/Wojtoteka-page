'use client';

import { useEffect, useRef } from 'react';
import styles from './Shelf.module.css';

/** Ile pikseli w bok na piksel przewinięcia w dół. */
const SPEED = 1.5;

/**
 * Półka przypięta do ekranu: przewijanie w dół przesuwa tor z grami w bok.
 * Tor jedzie SPEED razy szybciej niż strona, więc wysokość sekcji to ekran
 * + długość toru / SPEED: pionowy scroll "zużywa się" dokładnie na przejechanie
 * całej półki, a sekcja nie ciągnie się przez kilka ekranów. Na telefonie
 * i w bardzo niskim oknie (karty by się nie zmieściły) zwykłe przewijanie w bok.
 *
 * Karta najbliżej punktu skupienia dostaje [data-active] (kolor, obrót).
 * Punkt jedzie od 30% do 70% szerokości ekranu, więc na początku aktywna jest
 * pierwsza karta, a na końcu ostatnia. W trakcie przewijania tor ma
 * [data-scrolling] i nie reaguje na kursor: karty przejeżdżające pod stojącą
 * myszką nie migają po kolei efektem najechania.
 */
export function Shelf({ children, head }: { children: React.ReactNode; head: React.ReactNode }) {
    const outerRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const outer = outerRef.current;
        const track = trackRef.current;
        if (!outer || !track) return;

        const media = window.matchMedia('(min-width: 900px) and (min-height: 540px) and (prefers-reduced-motion: no-preference)');
        const cards = Array.from(track.children) as HTMLElement[];
        /** Długość toru w bok i długość przewijania w dół, która ją przejeżdża. */
        let distance = 0;
        let scroll = 0;
        let frame = 0;
        let idle = 0;
        /** Środek każdej karty w px od lewej krawędzi toru (bez przesunięcia). */
        let centers: number[] = [];
        let active = -1;

        const setActive = (index: number) => {
            if (index === active) return;
            cards[active]?.removeAttribute('data-active');
            cards[index]?.setAttribute('data-active', '');
            active = index;
        };

        const update = () => {
            frame = 0;
            if (!media.matches || distance <= 0) return;
            const progress = Math.min(1, Math.max(0, -outer.getBoundingClientRect().top / scroll));
            const x = -progress * distance;
            track.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
            outer.style.setProperty('--shelf-p', progress.toFixed(3));

            const focus = window.innerWidth * (0.3 + 0.4 * progress) - x;
            let nearest = 0;
            centers.forEach((center, i) => {
                if (Math.abs(center - focus) < Math.abs(centers[nearest] - focus)) nearest = i;
            });
            setActive(nearest);
        };

        const measure = () => {
            if (!media.matches) {
                outer.style.height = '';
                track.style.transform = '';
                distance = 0;
                setActive(-1);
                return;
            }
            distance = Math.max(0, track.scrollWidth - window.innerWidth);
            scroll = distance / SPEED;
            outer.style.height = `${window.innerHeight + scroll}px`;
            centers = cards.map(card => card.offsetLeft + card.offsetWidth / 2);
            update();
        };

        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(update);
            if (!media.matches) return;
            track.setAttribute('data-scrolling', '');
            clearTimeout(idle);
            idle = window.setTimeout(() => track.removeAttribute('data-scrolling'), 200);
        };

        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(track);
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', schedule, { passive: true });
        media.addEventListener('change', measure);
        return () => {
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
                    <span />
                </div>
            </div>
        </div>
    );
}
