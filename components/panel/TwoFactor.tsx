'use client';

import { useState, type FormEvent } from 'react';
import { CopyButton } from '@/components/CopyButton';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/client/api';
import { formatDate, plural } from '@/lib/client/format';
import { useFeedback } from './Feedback';
import { useResource } from './hooks';
import { FormEnd, Modal } from './Modal';
import styles from './TwoFactor.module.css';
import { LoadError, Tag, ui } from './ui';

interface Status {
    enabled: boolean;
    enabledAt: string | null;
    codesLeft: number;
}

interface Setup {
    secret: string;
    uri: string;
    qr: { size: number; path: string };
}

type Result = { message?: string; codes?: string[] };

/** Klucz albo kod w grupach po 4 znaki, łatwiejszy do przepisania. */
const spaced = (text: string) => text.replace(/(.{4})(?=.)/g, '$1 ');

function PasswordField() {
    return (
        <div className="field">
            <label htmlFor="tf-password">Hasło do konta</label>
            <input id="tf-password" name="password" type="password" className="input" required maxLength={100} autoComplete="current-password" />
        </div>
    );
}

function CodeField({ label, hint }: { label: string; hint?: string }) {
    return (
        <div className="field">
            <label htmlFor="tf-code">{label}</label>
            <input id="tf-code" name="code" className={`input ${styles.code}`} required maxLength={12} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} />
            {hint && <p className="hint">{hint}</p>}
        </div>
    );
}

/** Kody zapasowe, pokazywane tylko raz: zaraz po włączeniu albo po wygenerowaniu nowych. */
function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
    const text = codes.join('\n');

    function download() {
        const url = URL.createObjectURL(new Blob([`Wojtoteka: kody zapasowe do logowania\nKażdy działa jeden raz.\n\n${text}\n`], { type: 'text/plain;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'wojtoteka-kody-zapasowe.txt';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return (
        <div className={ui.form}>
            <p>
                Zapisz te kody poza telefonem, np. na kartce albo w menedżerze haseł. Gdy stracisz dostęp do aplikacji, zalogujesz się jednym z nich. Każdy działa raz, a drugi raz ich
                nie pokażemy.
            </p>
            <ul role="list" className={styles.codes}>
                {codes.map(code => (
                    <li key={code}>{code}</li>
                ))}
            </ul>
            <div className={ui.formActions}>
                <CopyButton text={text} label="Kopiuj kody" />
                <button type="button" className="btn btn-ghost btn-sm" onClick={download}>
                    <Icon name="download" size={16} />
                    Pobierz plik
                </button>
            </div>
            <div className={ui.formActions}>
                <button type="button" className="btn btn-primary" onClick={onDone}>
                    <Icon name="check" size={20} />
                    Mam zapisane
                </button>
            </div>
        </div>
    );
}

const LEAVE_CODES = {
    title: 'Masz zapisane kody?',
    body: 'Po zamknięciu okna nie zobaczysz ich drugi raz.',
    confirmLabel: 'Tak, zamknij',
    cancelLabel: 'Wróć do kodów'
};

/** Włączanie: hasło, potem kod QR i pierwszy kod z aplikacji, na końcu kody zapasowe. */
function EnableDialog({ base, loginPath, onEnabled, onClose }: { base: string; loginPath: string; onEnabled: () => void; onClose: () => void }) {
    const [setup, setSetup] = useState<Setup | null>(null);
    const [codes, setCodes] = useState<string[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function send<T>(event: FormEvent<HTMLFormElement>, path: string): Promise<T | null> {
        event.preventDefault();
        const json = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        setError('');
        const result = await api<T>(`${base}/${path}`, { method: 'POST', loginPath, json });
        setBusy(false);
        if (result.ok) return result.data;
        setError(result.data.message || 'Coś poszło nie tak. Spróbuj ponownie.');
        return null;
    }

    async function start(event: FormEvent<HTMLFormElement>) {
        const data = await send<Setup>(event, 'setup');
        if (data) setSetup(data);
    }

    async function enable(event: FormEvent<HTMLFormElement>) {
        const data = await send<Result>(event, 'enable');
        if (!data) return;
        setCodes(data.codes ?? []);
        onEnabled();
    }

    if (codes) {
        return (
            <Modal key="codes" title="Kody zapasowe" dirty leave={LEAVE_CODES} onClose={onClose}>
                <BackupCodes codes={codes} onDone={onClose} />
            </Modal>
        );
    }

    if (setup) {
        return (
            <Modal key="scan" title="Zeskanuj kod" onClose={onClose}>
                <form className={ui.form} onSubmit={enable}>
                    <p>
                        W aplikacji z kodami (np. Google Authenticator, Microsoft Authenticator, Aegis, 2FAS) dodaj nowe konto i zeskanuj ten kod.
                    </p>
                    <svg className={styles.qr} viewBox={`-3 -3 ${setup.qr.size + 6} ${setup.qr.size + 6}`} role="img" aria-label="Kod QR do zeskanowania w aplikacji" shapeRendering="crispEdges">
                        <path d={setup.qr.path} />
                    </svg>
                    <a href={setup.uri} className={`btn btn-ghost btn-sm ${styles.openApp}`}>
                        <Icon name="phone" size={16} />
                        Otwórz w aplikacji
                    </a>
                    <div className="field">
                        <span className="label">Nie da się zeskanować? Wpisz klucz ręcznie</span>
                        <div className={styles.secret}>
                            <code>{spaced(setup.secret)}</code>
                            <CopyButton text={setup.secret} />
                        </div>
                    </div>
                    <CodeField label="Kod z aplikacji" hint="6 cyfr, które aplikacja pokazuje teraz." />
                    <FormEnd busy={busy} error={error} icon="check" label="Włącz" busyLabel="Sprawdzanie..." />
                </form>
            </Modal>
        );
    }

    return (
        <Modal key="password" title="Włącz weryfikację" onClose={onClose}>
            <form className={ui.form} onSubmit={start}>
                <p className="muted">Najpierw potwierdź hasłem, że to Ty. W następnym kroku pokażemy kod QR do zeskanowania telefonem.</p>
                <PasswordField />
                <FormEnd busy={busy} error={error} icon="key" label="Dalej" busyLabel="Sprawdzanie..." />
            </form>
        </Modal>
    );
}

/** Wyłączenie i nowe kody zapasowe wymagają tego samego: hasła i aktualnego kodu. */
function ConfirmDialog({ kind, base, loginPath, onDone, onClose }: { kind: 'disable' | 'backup-codes'; base: string; loginPath: string; onDone: (message?: string) => void; onClose: () => void }) {
    const [codes, setCodes] = useState<string[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const off = kind === 'disable';

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const json = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        setError('');
        const result = await api<Result>(`${base}/${kind}`, { method: 'POST', loginPath, json });
        setBusy(false);
        if (!result.ok) {
            setError(result.data.message || 'Coś poszło nie tak. Spróbuj ponownie.');
            return;
        }
        if (off) onClose();
        else setCodes(result.data.codes ?? []);
        onDone(off ? result.data.message : undefined);
    }

    if (codes) {
        return (
            <Modal key="codes" title="Nowe kody zapasowe" dirty leave={LEAVE_CODES} onClose={onClose}>
                <BackupCodes codes={codes} onDone={onClose} />
            </Modal>
        );
    }

    return (
        <Modal title={off ? 'Wyłącz weryfikację' : 'Nowe kody zapasowe'} onClose={onClose}>
            <form className={ui.form} onSubmit={submit}>
                <p className="muted">{off ? 'Do logowania znowu wystarczy samo hasło.' : 'Dostaniesz 8 nowych kodów. Poprzednie przestaną działać.'}</p>
                <PasswordField />
                <CodeField label="Kod z aplikacji" hint="Może być też kod zapasowy." />
                <FormEnd busy={busy} error={error} icon={off ? 'unlock' : 'refresh'} label={off ? 'Wyłącz' : 'Utwórz nowe kody'} busyLabel="Sprawdzanie..." danger={off} />
            </form>
        </Modal>
    );
}

/** Sekcja ustawień konta: ta sama w panelu administratora i w panelu skrzynki. */
export function TwoFactorSection({ base, loginPath, lostAccess }: { base: string; loginPath: string; lostAccess: string }) {
    const { data, error, reload } = useResource<Status>(base, loginPath);
    const { toast } = useFeedback();
    const [dialog, setDialog] = useState<'enable' | 'disable' | 'backup-codes' | null>(null);
    const close = () => setDialog(null);

    return (
        <section className={ui.block} aria-labelledby="two-factor-title">
            <div className={styles.head}>
                <h2 id="two-factor-title" className={ui.blockTitle}>
                    Weryfikacja dwuetapowa
                </h2>
                {data && (data.enabled ? <Tag tone="strong">Włączona</Tag> : <Tag tone="muted">Wyłączona</Tag>)}
            </div>

            {error && <LoadError message={error} onRetry={reload} />}

            {data && !data.enabled && (
                <>
                    <p className="muted">
                        Po haśle strona zapyta jeszcze o 6-cyfrowy kod z aplikacji w telefonie. Samo hasło nie wystarczy wtedy do zalogowania, nawet gdy ktoś je pozna.
                    </p>
                    <div className={ui.formActions}>
                        <button type="button" className="btn btn-primary" onClick={() => setDialog('enable')}>
                            <Icon name="lock" size={20} />
                            Włącz
                        </button>
                    </div>
                </>
            )}

            {data?.enabled && (
                <>
                    <p className="muted">
                        Włączona {formatDate(data.enabledAt)}. Przy logowaniu podajesz hasło i kod z aplikacji. {lostAccess}
                    </p>
                    <p className={data.codesLeft < 3 ? 'notice' : undefined}>
                        {data.codesLeft === 0
                            ? 'Nie masz już kodów zapasowych. Utwórz nowe, żeby nie stracić dostępu bez telefonu.'
                            : `Zostało ${data.codesLeft} ${plural(data.codesLeft, 'kod zapasowy', 'kody zapasowe', 'kodów zapasowych')}.${data.codesLeft < 3 ? ' Warto utworzyć nowe.' : ''}`}
                    </p>
                    <div className={ui.formActions}>
                        <button type="button" className="btn btn-ghost" onClick={() => setDialog('backup-codes')}>
                            <Icon name="refresh" size={18} />
                            Nowe kody zapasowe
                        </button>
                        <button type="button" className="btn btn-danger" onClick={() => setDialog('disable')}>
                            <Icon name="unlock" size={18} />
                            Wyłącz
                        </button>
                    </div>
                </>
            )}

            {dialog === 'enable' && <EnableDialog base={base} loginPath={loginPath} onEnabled={reload} onClose={close} />}
            {(dialog === 'disable' || dialog === 'backup-codes') && (
                <ConfirmDialog
                    kind={dialog}
                    base={base}
                    loginPath={loginPath}
                    onClose={close}
                    onDone={message => {
                        if (message) toast(message);
                        void reload();
                    }}
                />
            )}
        </section>
    );
}
