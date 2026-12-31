'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/client/api';
import { formatDate, formatFullDate } from '@/lib/client/format';
import { REPLY_ADDRESS, replyDraft, type ReplyDraft, type ReplySource, type ReplyTarget } from '@/lib/reply';
import { useFeedback } from '@/components/panel/Feedback';
import { useResource } from '@/components/panel/hooks';
import { LoadError, PanelHeader, ui } from '@/components/panel/ui';
import { useUnsavedGuard } from '@/components/panel/unsaved';
import styles from './admin.module.css';

const LOGIN = '/admin/logowanie';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface ReplyRef {
    source: ReplySource;
    id: number;
}

const INBOX = { form: { href: '/admin', api: 'messages' }, api: { href: '/admin/wiadomosci-api', api: 'api-messages' } };

export function EmailView({ reply }: { reply?: ReplyRef }) {
    if (reply) return <ReplyView reply={reply} />;
    return (
        <>
            <PanelHeader
                title="Wyślij email"
                description="Wiadomość idzie z serwera SMTP strony. Każdy odbiorca dostaje osobny mail i nie widzi pozostałych."
            />
            <Composer />
        </>
    );
}

/** „Odpowiedz” przy wiadomości: ten sam formularz, ale z gotowym odbiorcą, tematem i cytatem. */
function ReplyView({ reply }: { reply: ReplyRef }) {
    const inbox = INBOX[reply.source];
    const { data, error, reload } = useResource<{ item: ReplyTarget & { created_at: string; replied_at: string | null } }>(`/api/admin/${inbox.api}/${reply.id}`, LOGIN);
    const item = data?.item;
    const draft = useMemo(() => item && replyDraft(item, formatFullDate(item.created_at)), [item]);

    return (
        <>
            <PanelHeader
                title="Odpowiedź"
                description={`Dopisz odpowiedź nad cytatem i wyślij. Gdy ktoś na nią odpisze, jego mail trafi już na ${REPLY_ADDRESS}.`}
                actions={
                    <Link href={inbox.href} className="btn btn-ghost btn-sm">
                        <Icon name="inbox" size={16} />
                        Wróć do wiadomości
                    </Link>
                }
            />
            {error && <LoadError message={error} onRetry={reload} />}
            {item?.replied_at && <p className={`notice ${styles.repliedNote}`}>Na tę wiadomość odpowiedziano już {formatDate(item.replied_at)}.</p>}
            {draft && <Composer reply={reply} draft={draft} />}
        </>
    );
}

const NOT_SENT = {
    title: 'Wyjść bez wysyłania?',
    body: 'Ta wiadomość nie jest jeszcze wysłana. Jeśli wyjdziesz, stracisz to, co jest w niej wpisane.',
    confirmLabel: 'Wyjdź bez wysyłania',
    cancelLabel: 'Wróć do pisania',
    danger: true
};

const STILL_SENDING = {
    title: 'Wyjść w trakcie wysyłania?',
    body: 'Wiadomość właśnie się wysyła. Jeśli teraz wyjdziesz, nie zobaczysz, czy doszła do wszystkich.',
    confirmLabel: 'Wyjdź',
    cancelLabel: 'Poczekaj na wynik'
};

/** Czy w polach formularza jest coś innego niż na początku. Same spacje i puste linie się nie liczą. */
function isEdited(form: HTMLFormElement): boolean {
    const clean = (text: string) => text.replace(/\r\n?/g, '\n').trim();
    return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[name]:not([type="radio"]), textarea')].some(field => clean(field.value) !== clean(field.defaultValue));
}

function Composer({ reply, draft: initial }: { reply?: ReplyRef; draft?: ReplyDraft }) {
    const { toast } = useFeedback();
    const bodyRef = useRef<HTMLTextAreaElement>(null);
    const [recipients, setRecipients] = useState<string[]>(initial?.to ? [initial.to] : []);
    const [draft, setDraft] = useState('');
    const [html, setHtml] = useState(false);
    const [busy, setBusy] = useState(false);
    const [edited, setEdited] = useState(false);
    const [result, setResult] = useState<{ message: string; failed: { email: string }[] } | null>(null);

    const replied = !!initial && !!result && result.failed.length === 0;
    const unsent = !replied && (edited || !!draft.trim() || recipients.join() !== (initial?.to ?? ''));
    useUnsavedGuard(busy ? STILL_SENDING : unsent ? NOT_SENT : null, reply ? INBOX[reply.source].href : '/admin');

    // Kursor od razu nad cytatem, w miejscu na odpowiedź.
    useEffect(() => {
        const field = bodyRef.current;
        if (!initial || !field) return;
        field.focus({ preventScroll: true });
        field.setSelectionRange(0, 0);
        field.scrollTop = 0;
    }, [initial]);

    function addRecipients(raw: string): boolean {
        const parts = raw.split(/[,;\s]+/).map(p => p.trim().toLowerCase()).filter(Boolean);
        const bad = parts.filter(p => !EMAIL.test(p));
        if (bad.length) {
            toast(`To nie wygląda na adres email: ${bad.join(', ')}`, 'error');
            return false;
        }
        setRecipients(list => [...new Set([...list, ...parts])]);
        return true;
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            if (draft.trim() && addRecipients(draft)) setDraft('');
        } else if (event.key === 'Backspace' && !draft && recipients.length) {
            setRecipients(list => list.slice(0, -1));
        }
    }

    async function send(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        let list = recipients;
        if (draft.trim()) {
            if (!addRecipients(draft)) return;
            list = [...new Set([...recipients, ...draft.split(/[,;\s]+/).map(p => p.trim().toLowerCase()).filter(Boolean)])];
            setDraft('');
        }
        if (!list.length) {
            toast('Dodaj co najmniej jednego odbiorcę.', 'error');
            return;
        }
        const values = new FormData(form);
        if (initial && String(values.get('body')).replace(/\r\n/g, '\n').trim() === initial.body.trim()) {
            toast('Dopisz odpowiedź nad cytatem.', 'error');
            bodyRef.current?.focus();
            return;
        }
        setBusy(true);
        const response = await api<{ message: string; failed: { email: string }[] }>('/api/admin/send-email', {
            method: 'POST',
            loginPath: LOGIN,
            json: { fromName: values.get('fromName'), recipients: list, subject: values.get('subject'), body: values.get('body'), isHtml: html, reply }
        });
        setBusy(false);
        if (!response.ok) {
            toast(response.data.message || 'Nie udało się wysłać.', 'error');
            return;
        }
        setResult({ message: response.data.message, failed: response.data.failed || [] });
        if (initial) return;
        setRecipients([]);
        form.reset();
        setEdited(false);
        setHtml(false);
    }

    // Odpowiedź wysłana: formularz znika, żeby nie wysłać jej drugi raz.
    if (reply && replied) {
        return (
            <div className={`notice ${styles.replySent}`} role="status">
                <p>
                    <strong>Odpowiedź wysłana</strong> do {recipients.join(', ')}.
                </p>
                <Link href={INBOX[reply.source].href} className="btn btn-primary">
                    <Icon name="inbox" size={20} />
                    Wróć do wiadomości
                </Link>
            </div>
        );
    }

    return (
        <>
            <form className={ui.block} onSubmit={send} onInput={event => setEdited(isEdited(event.currentTarget))}>
                <div className={ui.grid2}>
                    <div className="field">
                        <label htmlFor="mail-from">Od (nazwa nadawcy)</label>
                        <input id="mail-from" name="fromName" className="input" required maxLength={100} defaultValue="Wojtoteka" />
                    </div>
                    <div className="field">
                        <label htmlFor="mail-subject">Temat</label>
                        <input id="mail-subject" name="subject" className="input" required maxLength={255} defaultValue={initial?.subject} />
                    </div>
                </div>

                <div className="field">
                    <label htmlFor="mail-to">Do</label>
                    <div className={styles.chips}>
                        {recipients.map(email => (
                            <span key={email} className={styles.chip}>
                                {email}
                                <button type="button" onClick={() => setRecipients(list => list.filter(e => e !== email))} aria-label={`Usuń ${email}`}>
                                    <Icon name="close" size={14} />
                                </button>
                            </span>
                        ))}
                        <input
                            id="mail-to"
                            className={styles.chipInput}
                            value={draft}
                            onChange={event => setDraft(event.target.value)}
                            onKeyDown={onKeyDown}
                            onBlur={() => {
                                if (draft.trim() && addRecipients(draft)) setDraft('');
                            }}
                            autoComplete="off"
                            inputMode="email"
                        />
                    </div>
                    <p className="hint">Wpisz adres i naciśnij Enter albo przecinek. Możesz też wkleić kilka adresów naraz. Najwyżej 100 odbiorców.</p>
                </div>

                {!initial && (
                    <fieldset className={ui.fieldset}>
                        <legend>Format treści</legend>
                        <div className={ui.options}>
                            <label className="check">
                                <input type="radio" name="format" checked={!html} onChange={() => setHtml(false)} /> Zwykły tekst
                            </label>
                            <label className="check">
                                <input type="radio" name="format" checked={html} onChange={() => setHtml(true)} /> HTML
                            </label>
                        </div>
                    </fieldset>
                )}

                <div className="field">
                    <label htmlFor="mail-body">Treść</label>
                    <textarea
                        ref={bodyRef}
                        id="mail-body"
                        name="body"
                        className="textarea"
                        required
                        rows={initial ? Math.min(24, initial.body.split('\n').length + 6) : 10}
                        defaultValue={initial?.body}
                        placeholder={html ? '<p>Cześć!</p>' : ''}
                    />
                </div>

                <div className={ui.formActions}>
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                        <Icon name="send" size={20} />
                        {busy ? `Wysyłanie do ${recipients.length || 1}...` : 'Wyślij'}
                    </button>
                </div>
            </form>

            {result && (
                <div className="notice" role="status">
                    <p>{result.message}</p>
                    {result.failed.length > 0 && <p className="muted">Nie doszło do: {result.failed.map(f => f.email).join(', ')}</p>}
                </div>
            )}
        </>
    );
}
