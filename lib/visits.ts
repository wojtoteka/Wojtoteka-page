// Dane do wykresu odwiedzin w Ustawieniach (/admin). Bez zależności od serwera.

export interface VisitDay {
    /** YYYY-MM-DD */
    date: string;
    total: number;
}

const DAY_MS = 86_400_000;

/** Pełny ciąg dni aż do dzisiaj. Baza nie ma wiersza dla dnia bez odsłon, a na wykresie to też jest dzień. */
export function fillDays(rows: { date: string; total: string | number }[], today: string, count: number): VisitDay[] {
    const totals = new Map(rows.map(row => [row.date, Number(row.total)]));
    const end = Date.parse(`${today}T00:00:00Z`);
    return Array.from({ length: count }, (_, i) => {
        const date = new Date(end - (count - 1 - i) * DAY_MS).toISOString().slice(0, 10);
        return { date, total: totals.get(date) ?? 0 };
    });
}

/** Góra skali: okrągła liczba nie mniejsza od największej wartości, zawsze parzysta, żeby połowa też była całkowita. */
export function scaleTop(max: number): number {
    const power = 10 ** Math.floor(Math.log10(Math.max(1, max)));
    return [1, 2, 4, 6, 8, 10].map(step => step * power).find(top => top >= max && top % 2 === 0)!;
}
