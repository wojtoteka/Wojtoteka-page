'use client';

import { forwardRef, useImperativeHandle, useState, type FormEvent } from 'react';
import { api } from '@/lib/client/api';
import { useFeedback } from '@/components/panel/Feedback';
import { FormEnd, Modal } from '@/components/panel/Modal';
import { notifyPanelChanged } from '@/components/panel/PanelShell';
import { ui } from '@/components/panel/ui';

export interface BanDialogHandle {
    open: (ip: string) => void;
}

export const BAN_DURATIONS = [
    { value: '0', label: 'Na stałe' },
    { value: '1', label: '1 dzień' },
    { value: '3', label: '3 dni' },
    { value: '7', label: '7 dni' },
    { value: '30', label: '30 dni' },
    { value: '90', label: '90 dni' },
    { value: '365', label: '1 rok' }
];

/** Okno blokady IP otwierane z listy wiadomości. */
export const BanDialog = forwardRef<BanDialogHandle, { onBanned?: () => void }>(function BanDialog({ onBanned }, ref) {
    const [ip, setIp] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const { toast } = useFeedback();

    useImperativeHandle(ref, () => ({
        open(value: string) {
            setError('');
            setIp(value);
        }
    }));

    async function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        const result = await api('/api/admin/ban-ip', {
            method: 'POST',
            loginPath: '/admin/logowanie',
            json: { ipAddress: ip, reason: data.get('reason'), scope: data.get('scope'), days: Number(data.get('days')) }
        });
        setBusy(false);
        if (!result.ok) {
            setError(result.data.message || 'Nie udało się zablokować.');
            return;
        }
        toast(result.data.message || 'Zablokowano.');
        setIp('');
        notifyPanelChanged();
        onBanned?.();
    }

    if (!ip) return null;

    return (
        <Modal title={`Zablokuj ${ip}`} onClose={() => setIp('')}>
            <form className={ui.form} onSubmit={onSubmit}>
                <div className="field">
                    <label htmlFor="ban-reason">Powód (widzisz go tylko Ty)</label>
                    <input id="ban-reason" name="reason" className="input" defaultValue="Spam/Abuse" maxLength={255} />
                </div>
                <fieldset className={ui.fieldset}>
                    <legend>Co blokujemy</legend>
                    <label className="check">
                        <input type="radio" name="scope" value="form" defaultChecked /> Tylko formularz kontaktowy
                    </label>
                    <label className="check">
                        <input type="radio" name="scope" value="site" /> Całą stronę (ten adres nic nie otworzy)
                    </label>
                </fieldset>
                <div className="field">
                    <label htmlFor="ban-days">Na jak długo</label>
                    <select id="ban-days" name="days" className="select" defaultValue="0">
                        {BAN_DURATIONS.map(option => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                </div>
                <FormEnd busy={busy} error={error} icon="ban" label="Zablokuj adres" busyLabel="Blokowanie..." danger />
            </form>
        </Modal>
    );
});
