'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFeedback, type ConfirmOptions } from './Feedback';

// Pytanie „na pewno?” przed wyjściem ze strony, na której jest coś niewysłanego.
// Next.js nie ma na to gotowego rozwiązania, więc pilnujemy każdej drogi wyjścia osobno:
//  - link w panelu: nasze okno, a po zgodzie przejście tam, gdzie prowadził,
//  - przycisk wstecz: nasze okno (patrz niżej, zapasowy wpis w historii),
//  - wylogowanie: PanelShell pyta przez askToLeave(),
//  - zamknięcie karty, odświeżenie, wpisany adres: okno przeglądarki. Jego treści strona nie może zmienić.

const SPARE = 'unsavedSpare';

let activeGuard: (() => Promise<boolean>) | null = null;

/** Dla wyjść, które nie są linkiem (np. wylogowanie). Bez niewysłanych rzeczy od razu zwraca true. */
export function askToLeave(): Promise<boolean> {
    return activeGuard ? activeGuard() : Promise.resolve(true);
}

function pageOf(url: { pathname: string; search: string }): string {
    return url.pathname + url.search;
}

/**
 * @param question treść pytania albo null, gdy nie ma czego stracić
 * @param exit dokąd wyjść przyciskiem wstecz, gdy karta nie ma wcześniejszej strony
 */
export function useUnsavedGuard(question: ConfirmOptions | null, exit: string): void {
    const router = useRouter();
    const { confirm } = useFeedback();
    const latest = useRef(question);
    const [armed, setArmed] = useState(false);
    if (question && !armed) setArmed(true);

    useEffect(() => {
        latest.current = question;
    });

    useEffect(() => {
        if (!armed) return;

        // Cofnięcia nie da się zatrzymać, więc dokładamy do historii drugi wpis tej samej strony.
        // Wstecz zdejmuje tylko jego: formularz zostaje, a my mamy czas zapytać.
        const page = pageOf(window.location);
        const href = window.location.href;
        const state = { ...window.history.state, [SPARE]: true };
        const addSpare = () => window.history.pushState(state, '', href);
        addSpare();

        let asking = false;
        let leaving = false;

        async function ask(): Promise<boolean> {
            if (!latest.current || leaving) return true;
            if (asking) return false;
            asking = true;
            leaving = await confirm(latest.current);
            asking = false;
            return leaving;
        }

        async function onClick(event: MouseEvent) {
            if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
            if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
            if (link.origin !== window.location.origin || pageOf(link) === page) return;
            event.preventDefault();
            event.stopPropagation();
            // replace, bo nowa strona ma zająć miejsce zapasowego wpisu.
            if (await ask()) router.replace(pageOf(link) + link.hash);
        }

        async function onPopState(event: PopStateEvent) {
            // Bez stanu to skok do kotwicy (#...), a nie cofnięcie.
            if (!event.state) return;
            const here = pageOf(window.location) === page;
            if (here && event.state[SPARE]) {
                event.stopImmediatePropagation();
                return;
            }
            if (leaving || !latest.current) {
                if (!here) return;
                event.stopImmediatePropagation();
                window.history.back();
                return;
            }
            event.stopImmediatePropagation();
            addSpare();
            const steps = here ? 2 : 1;
            if (!(await ask())) return;
            if (window.history.length > steps) window.history.go(-steps);
            else router.replace(exit);
        }

        function onBeforeUnload(event: BeforeUnloadEvent) {
            if (!latest.current || leaving) return;
            event.preventDefault();
            event.returnValue = '';
        }

        // Ktoś zgodził się wyjść, ale został (np. wylogowanie się nie udało) i pisze dalej.
        function onInput() {
            leaving = false;
        }

        // Nasłuch na window w fazie „capture” działa przed linkami i historią Next.js.
        window.addEventListener('click', onClick, true);
        window.addEventListener('popstate', onPopState, true);
        window.addEventListener('input', onInput, true);
        window.addEventListener('beforeunload', onBeforeUnload);
        activeGuard = ask;
        return () => {
            window.removeEventListener('click', onClick, true);
            window.removeEventListener('popstate', onPopState, true);
            window.removeEventListener('input', onInput, true);
            window.removeEventListener('beforeunload', onBeforeUnload);
            if (activeGuard === ask) activeGuard = null;
        };
    }, [armed, confirm, router, exit]);
}
