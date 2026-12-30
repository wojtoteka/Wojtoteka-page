'use client';

import { useEffect, useId, useRef } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { useFeedback } from './Feedback';
import styles from './Modal.module.css';
import { ui } from './ui';

/**
 * Okno z formularzem dla obu paneli. Krzyżyk, Escape i cofnięcie na telefonie pytają
 * o potwierdzenie, gdy ktoś zdążył coś wpisać albo zmienić. Po zapisaniu okno zamyka rodzic.
 */
export function Modal({ title, wide, dirty = false, busy = false, leave, onClose, children }: {
    title: string;
    wide?: boolean;
    /** Zmiany spoza zwykłych pól (np. wybrana ikona); wpisywanie w pola okno zauważa samo. */
    dirty?: boolean;
    /** Trwa coś, czego nie wolno przerwać (np. przesyłanie pliku): okna nie da się zamknąć. */
    busy?: boolean;
    /** Inna treść pytania przy zamykaniu, gdy nie chodzi o niezapisany formularz. */
    leave?: { title: string; body: string; confirmLabel: string; cancelLabel: string };
    onClose: () => void;
    children: React.ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const touched = useRef(false);
    const asking = useRef(false);
    const titleId = useId();
    const { confirm } = useFeedback();

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog || dialog.open) return;
        dialog.showModal();
        // Na komputerze od razu można pisać. Na telefonie nie, bo klawiatura zasłoniłaby pół okna.
        if (window.matchMedia('(hover: hover)').matches) dialog.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select')?.focus();
    }, []);

    async function requestClose() {
        if (busy || asking.current) return;
        if (touched.current || dirty) {
            asking.current = true;
            const sure = await confirm({
                title: 'Zamknąć bez zapisywania?',
                body: 'To, co jest wpisane w tym oknie, przepadnie.',
                confirmLabel: 'Zamknij bez zapisu',
                cancelLabel: 'Wróć do edycji',
                danger: true,
                ...leave
            });
            asking.current = false;
            if (!sure) return;
        }
        ref.current?.close();
    }

    return (
        <dialog
            ref={ref}
            className={`${styles.modal} ${wide ? styles.wide : ''}`}
            aria-labelledby={titleId}
            onInput={() => {
                touched.current = true;
            }}
            // Escape obsługujemy sami: drugi z rzędu przeglądarka zamyka bez pytania strony.
            onKeyDown={event => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                void requestClose();
            }}
            onCancel={event => {
                // Zamknięcie wyboru pliku też wysyła „cancel”, ale z pola, a nie z okna.
                if (event.target !== event.currentTarget) return;
                event.preventDefault();
                void requestClose();
            }}
            onClose={onClose}
        >
            <div className={styles.head}>
                <h2 id={titleId} className={styles.title}>
                    {title}
                </h2>
                <button type="button" className={styles.close} onClick={() => void requestClose()} disabled={busy} aria-label="Zamknij" title="Zamknij">
                    <Icon name="close" size={18} />
                </button>
            </div>
            {children}
        </dialog>
    );
}

/** Koniec formularza w oknie: błąd i przyciski. Błąd zostaje przy przycisku, aż ktoś go poprawi. */
export function FormEnd({ busy, error, icon, label, busyLabel = 'Zapisywanie...', disabled, danger, children }: {
    busy: boolean;
    error: string;
    icon: IconName;
    label: string;
    busyLabel?: string;
    disabled?: boolean;
    danger?: boolean;
    children?: React.ReactNode;
}) {
    return (
        <>
            {error && (
                <p className="notice notice-error" role="alert">
                    {error}
                </p>
            )}
            <div className={ui.formActions}>
                <button type="submit" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy || disabled}>
                    <Icon name={icon} size={20} />
                    {busy ? busyLabel : label}
                </button>
                {children}
            </div>
        </>
    );
}
