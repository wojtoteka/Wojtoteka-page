import type { Metadata } from 'next';
import { EmailView, type ReplyRef } from '@/components/admin/EmailView';

export const metadata: Metadata = { title: 'Wyślij email' };

/** ?odpowiedz=12 to odpowiedź na wiadomość z formularza, a ?odpowiedz-api=12 na wiadomość z API. */
function replyFrom(params: Record<string, string | string[] | undefined>): ReplyRef | undefined {
    for (const [key, source] of [['odpowiedz', 'form'], ['odpowiedz-api', 'api']] as const) {
        const id = Number(params[key]);
        if (Number.isInteger(id) && id > 0) return { source, id };
    }
    return undefined;
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const reply = replyFrom(await searchParams);
    return <EmailView key={reply ? `${reply.source}-${reply.id}` : 'new'} reply={reply} />;
}
