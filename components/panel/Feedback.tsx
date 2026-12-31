'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import styles from './Feedback.module.css';

// Powiadomienia (toast) i okno potwierdzenia dla paneli.
// Zastępują alert() i confirm() z poprzedniej wersji.

type Toast = { id: number; text: string; kind: 'ok' | 'error' };

export interface ConfirmOptions {
    title: string;
    body?: string;
    confirmLabel: string;
    /** Domyślnie „Anuluj”. Podany napis dostaje też fokus: Enter niczego wtedy nie kasuje. */
    cancelLabel?: string;
    danger?: boolean;
}

interface FeedbackApi {
    toast: (text: string, kind?: 'ok' | 'error') => void;
    confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);

export function useFeedback(): FeedbackApi {
    const value = useContext(FeedbackContext);
    if (!value) throw new Error('useFeedback musi być użyte wewnątrz <FeedbackProvider>');
    return value;
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const [pending, setPending] = useState<ConfirmOptions | null>(null);
    const resolver = useRef<((value: boolean) => void) | null>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const nextId = useRef(1);
    const toastsRef = useRef<HTMLDivElement>(null);
    const lastToast = toasts.at(-1)?.id;

    // Otwarte okno zasłania zwykłe elementy strony. Popover pokazany po nim stoi wyżej,
    // więc powiadomienie widać także nad oknem.
    useEffect(() => {
        const box = toastsRef.current;
        if (!lastToast || !box?.showPopover || !document.querySelector('dialog[open]')) return;
        if (box.matches(':popover-open')) box.hidePopover();
        box.showPopover();
    }, [lastToast]);

    const toast = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
        const id = nextId.current++;
        setToasts(list => [...list, { id, text, kind }]);
        window.setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), kind === 'error' ? 7000 : 4500);
    }, []);

    const confirm = useCallback((options: ConfirmOptions) => {
        setPending(options);
        window.setTimeout(() => {
            dialogRef.current?.showModal();
            // showModal() wybiera pierwszy przycisk, a tu Enter nie może skasować wpisanych danych.
            if (options.cancelLabel) cancelRef.current?.focus();
        }, 0);
        return new Promise<boolean>(resolve => {
            resolver.current = resolve;
        });
    }, []);

    function settle(value: boolean) {
        resolver.current?.(value);
        resolver.current = null;
        dialogRef.current?.close();
        setPending(null);
    }

    return (
        <FeedbackContext.Provider value={{ toast, confirm }}>
            {children}

            <div ref={toastsRef} popover="manual" className={styles.toasts} aria-live="polite" aria-atomic="false">
                {toasts.map(t => (
                    <p key={t.id} className={`${styles.toast} ${t.kind === 'error' ? styles.toastError : ''}`}>
                        <Icon name={t.kind === 'error' ? 'close' : 'check'} size={18} />
                        {t.text}
                    </p>
                ))}
            </div>

            <dialog ref={dialogRef} className={styles.dialog} onCancel={() => settle(false)} aria-labelledby="confirm-title">
                {pending && (
                    <form
                        method="dialog"
                        onSubmit={event => {
                            event.preventDefault();
                            settle(true);
                        }}
                    >
                        <h2 id="confirm-title" className={styles.title}>
                            {pending.title}
                        </h2>
                        {pending.body && <p className={styles.body}>{pending.body}</p>}
                        <div className={styles.buttons}>
                            <button type="submit" className={`btn ${pending.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus>
                                {pending.confirmLabel}
                            </button>
                            <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={() => settle(false)}>
                                {pending.cancelLabel ?? 'Anuluj'}
                            </button>
                        </div>
                    </form>
                )}
            </dialog>
        </FeedbackContext.Provider>
    );
}
