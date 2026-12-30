'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/client/api';
import { formatDate } from '@/lib/client/format';
import { useFeedback } from '@/components/panel/Feedback';
import { useResource } from '@/components/panel/hooks';
import { FormEnd, Modal } from '@/components/panel/Modal';
import { AddButton, Empty, LoadError, PanelHeader, RefreshButton, ui } from '@/components/panel/ui';

interface Ban {
    id: number;
    ip_address: string;
    reason: string | null;
    banned_at: string;
}

const LOGIN = '/panel/logowanie';

function NewBanDialog({ onDone, onClose }: { onDone: (message: string) => void; onClose: () => void }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function add(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        setBusy(true);
        const result = await api('/api/panel/ban-ip', {
            method: 'POST',
            loginPath: LOGIN,
            json: { ipAddress: String(values.get('ip') || '').trim(), reason: values.get('reason') }
        });
        setBusy(false);
        if (result.ok) onDone(result.data.message || 'Zablokowano.');
        else setError(result.data.message || 'Nie udało się zablokować.');
    }

    return (
        <Modal title="Zablokuj adres" onClose={onClose}>
            <form className={ui.form} onSubmit={add}>
                <div className="field">
                    <label htmlFor="pban-ip">Adres IP</label>
                    <input id="pban-ip" name="ip" className="input" required autoComplete="off" spellCheck={false} />
                </div>
                <div className="field">
                    <label htmlFor="pban-reason">Powód</label>
                    <input id="pban-reason" name="reason" className="input" defaultValue="Spam/Abuse" maxLength={255} />
                </div>
                <FormEnd busy={busy} error={error} icon="ban" label="Zablokuj" busyLabel="Blokowanie..." danger />
            </form>
        </Modal>
    );
}

export function PanelBansView() {
    const { data, error, loading, reload } = useResource<{ bannedIPs: Ban[] }>('/api/panel/banned-ips', LOGIN);
    const { toast, confirm } = useFeedback();
    const [adding, setAdding] = useState(false);

    async function unban(entry: Ban) {
        const ok = await confirm({ title: `Zdjąć blokadę z ${entry.ip_address}?`, confirmLabel: 'Zdejmij blokadę' });
        if (!ok) return;
        const result = await api('/api/panel/unban-ip', { method: 'POST', loginPath: LOGIN, json: { ipAddress: entry.ip_address } });
        toast(result.data.message || 'Gotowe.', result.ok ? 'ok' : 'error');
        if (result.ok) void reload();
    }

    return (
        <>
            <PanelHeader
                title="Blokady"
                description="Zablokowane adresy nie mogą wysłać wiadomości do Twojej skrzynki. Blokada nie wpływa na inne strony."
                actions={
                    <>
                        <AddButton icon="ban" onClick={() => setAdding(true)}>
                            Zablokuj adres
                        </AddButton>
                        <RefreshButton onClick={reload} loading={loading} />
                    </>
                }
            />

            {error && <LoadError message={error} onRetry={reload} />}
            {data &&
                (data.bannedIPs.length === 0 ? (
                    <Empty>Nie masz żadnych blokad.</Empty>
                ) : (
                    <div className={`table-wrap ${ui.stack}`}>
                        <table>
                            <thead>
                                <tr>
                                    <th scope="col">Adres</th>
                                    <th scope="col">Powód</th>
                                    <th scope="col">Od</th>
                                    <th scope="col">
                                        <span className="sr-only">Akcje</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.bannedIPs.map(entry => (
                                    <tr key={entry.id}>
                                        <td className={ui.mono}>{entry.ip_address}</td>
                                        <td data-label="Powód">{entry.reason || 'bez powodu'}</td>
                                        <td className={ui.nowrap} data-label="Od">
                                            {formatDate(entry.banned_at)}
                                        </td>
                                        <td>
                                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => unban(entry)}>
                                                Odblokuj
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ))}

            {adding && (
                <NewBanDialog
                    onClose={() => setAdding(false)}
                    onDone={message => {
                        setAdding(false);
                        toast(message);
                        void reload();
                    }}
                />
            )}
        </>
    );
}
