// Odpowiedź na wiadomość z formularza („Odpowiedz” w /admin): gotowy szkic do dopisania.
// Bez zależności od serwera, bo szkic układa przeglądarka.

/** Dalsza rozmowa toczy się już zwykłą pocztą, pod tym adresem. */
export const REPLY_ADDRESS = 'kontakt@wojtoteka.ovh';

export type ReplySource = 'form' | 'api';

export interface ReplyTarget {
    name: string | null;
    email: string | null;
    subject: string | null;
    message: string | null;
}

export interface ReplyDraft {
    to: string;
    subject: string;
    body: string;
}

export function replySubject(subject: string | null): string {
    const clean = (subject ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return 'Re: Twoja wiadomość';
    return (/^(re|odp)\s*:/i.test(clean) ? clean : `Re: ${clean}`).slice(0, 255);
}

/** Miejsce na odpowiedź, cytat z „>” jak w poczcie i na samym końcu adres do dalszej rozmowy. */
export function replyDraft(target: ReplyTarget, sentAt: string): ReplyDraft {
    const author = (target.name ?? '').replace(/\s+/g, ' ').trim() || target.email || 'Nadawca';
    const text = (target.message ?? '').replace(/\r\n?/g, '\n').trim();
    const quote = text ? [`${sentAt}, ${author}:`, ...text.split('\n').map(line => `> ${line}`.trimEnd()), ''] : [];
    return {
        to: (target.email ?? '').trim().toLowerCase(),
        subject: replySubject(target.subject),
        body: ['', '', '', ...quote, `Prosimy odpowiadać na adres ${REPLY_ADDRESS}`].join('\n')
    };
}
