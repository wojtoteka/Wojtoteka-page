'use client';

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { plural } from '@/lib/plural';
import styles from './GithubActivity.module.css';

interface Tip {
    count: number;
    day: string;
    /** Środek kratki i jej górna krawędź, względem kalendarza. */
    x: number;
    y: number;
}

/**
 * Dymek nad kratką kalendarza kontrybucji: liczba i dzień, od razu po najechaniu
 * (podpowiedź przeglądarki z title pojawia się dopiero po chwili).
 * Kratki niosą data-count i data-day.
 */
export function CalendarTip({ children }: { children: ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    const bubble = useRef<HTMLDivElement>(null);
    const [tip, setTip] = useState<Tip | null>(null);

    const show = (event: PointerEvent) => {
        const cell = (event.target as Element).closest<HTMLElement>('[data-day]');
        // Między kratkami (w odstępach siatki) dymek zostaje na poprzedniej, żeby nie migał.
        if (!cell || !box.current) return;
        const area = box.current.getBoundingClientRect();
        const rect = cell.getBoundingClientRect();
        setTip({
            count: Number(cell.dataset.count),
            day: cell.dataset.day ?? '',
            x: rect.left + rect.width / 2 - area.left,
            y: rect.top - area.top
        });
    };

    // Na dotyk pointerleave przychodzi zaraz po puszczeniu palca: wtedy dymek zostaje.
    const hide = (event: PointerEvent) => {
        if (event.pointerType !== 'touch') setTip(null);
    };

    // Na dotyk dymek znika dopiero po dotknięciu czegoś poza kalendarzem.
    useEffect(() => {
        if (!tip) return;
        const away = (event: globalThis.PointerEvent) => {
            if (!box.current?.contains(event.target as Node)) setTip(null);
        };
        document.addEventListener('pointerdown', away);
        return () => document.removeEventListener('pointerdown', away);
    }, [tip]);

    // Dymek nie wychodzi poza kalendarz: przy krawędzi przesuwa się do środka,
    // a kreska pod nim dalej wskazuje kratkę.
    useLayoutEffect(() => {
        const el = bubble.current;
        if (!el || !tip || !box.current) return;
        const half = el.offsetWidth / 2;
        const left = Math.min(Math.max(tip.x, half), box.current.offsetWidth - half);
        el.style.left = `${left}px`;
        el.style.setProperty('--pin', `${tip.x - left}px`);
    }, [tip]);

    return (
        <div ref={box} className={styles.tipArea} onPointerOver={show} onPointerLeave={hide}>
            {children}
            {tip && (
                <div ref={bubble} className={styles.tip} style={{ left: tip.x, top: tip.y }} data-zero={tip.count === 0 || undefined} aria-hidden="true">
                    <b className={styles.tipNum}>{tip.count}</b>
                    <span className={styles.tipText}>
                        <span>{plural(tip.count, ['kontrybucja', 'kontrybucje', 'kontrybucji'])}</span>
                        <span className={styles.tipDay}>{tip.day}</span>
                    </span>
                </div>
            )}
        </div>
    );
}
