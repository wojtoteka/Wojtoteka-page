'use client';

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { plural } from '@/lib/client/format';
import { scaleTop, type VisitDay } from '@/lib/visits';
import styles from './VisitsChart.module.css';

const longDay = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const number = new Intl.NumberFormat('pl-PL');

const views = (n: number) => `${number.format(n)} ${plural(n, 'odsłona', 'odsłony', 'odsłon')}`;

/**
 * Odsłony dzień po dniu. Liczbę z wybranego dnia pokazuje dymek: po najechaniu, dotknięciu
 * albo strzałkami. Celem jest cała kolumna dnia, a nie sam słupek, więc niski też łatwo trafić.
 */
export function VisitsChart({ days }: { days: VisitDay[] }) {
    const [active, setActive] = useState<number | null>(null);
    const last = days.length - 1;
    const top = scaleTop(Math.max(...days.map(d => d.total)));
    const ticks = [top, top / 2, 0];
    const axis = Math.max(...ticks.map(t => number.format(t).length));

    const dayName = (i: number) => {
        const name = longDay.format(new Date(days[i].date));
        return i === last ? `dziś, ${name}` : i === last - 1 ? `wczoraj, ${name}` : name;
    };

    function pick(event: PointerEvent<HTMLDivElement>) {
        const box = event.currentTarget.getBoundingClientRect();
        const i = Math.floor(((event.clientX - box.left) / box.width) * days.length);
        setActive(Math.min(last, Math.max(0, i)));
    }

    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const now = active ?? last;
        const next = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: last }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setActive(Math.min(last, Math.max(0, next)));
    }

    const spot = active === null ? 0 : ((active + 0.5) / days.length) * 100;

    return (
        <figure className={styles.chart} style={{ '--axis': `${axis}ch` } as React.CSSProperties}>
            {/* Dymek pojawia się w miejscu tej podpowiedzi, więc niczego na wykresie nie zasłania. */}
            <figcaption className={`hint ${styles.hint}`} data-hidden={active !== null || undefined}>
                Najedź na słupek albo go dotknij, żeby zobaczyć liczbę z tego dnia.
            </figcaption>
            <div className={styles.frame}>
                {ticks.map(tick => (
                    <span key={tick} className={styles.tick} style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden="true">
                        <span className={styles.tickLabel}>{number.format(tick)}</span>
                    </span>
                ))}
                <div
                    className={styles.plot}
                    role="slider"
                    tabIndex={0}
                    aria-label="Odsłony dzień po dniu, ostatnie 30 dni"
                    aria-valuemin={0}
                    aria-valuemax={last}
                    aria-valuenow={active ?? last}
                    aria-valuetext={`${dayName(active ?? last)}: ${views(days[active ?? last].total)}`}
                    onPointerDown={pick}
                    onPointerMove={pick}
                    // Po dotknięciu dymek zostaje, żeby dało się go przeczytać po podniesieniu palca.
                    onPointerLeave={event => event.pointerType === 'mouse' && setActive(null)}
                    onFocus={() => setActive(now => now ?? last)}
                    onBlur={() => setActive(null)}
                    onKeyDown={onKeyDown}
                >
                    {days.map((day, i) => (
                        <span key={day.date} className={styles.day} data-active={i === active || undefined}>
                            {day.total > 0 && <span className={styles.bar} style={{ height: `${(day.total / top) * 100}%` }} />}
                        </span>
                    ))}
                </div>
                {active !== null && (
                    // Przesunięcie o ten sam procent, co pozycja: dymek przy brzegu nie wychodzi poza wykres.
                    <p className={styles.tip} style={{ left: `${spot}%`, translate: `-${spot}% 0` }} aria-hidden="true">
                        <strong>{views(days[active].total)}</strong>
                        <span>{dayName(active)}</span>
                    </p>
                )}
            </div>
            <div className={styles.dates} aria-hidden="true">
                <span>{shortDay.format(new Date(days[0].date))}</span>
                <span>{shortDay.format(new Date(days[Math.floor(days.length / 2)].date))}</span>
                <span>dziś</span>
            </div>
        </figure>
    );
}
