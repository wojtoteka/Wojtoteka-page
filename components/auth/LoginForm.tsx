'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { signIn } from 'next-auth/react';
import { Icon } from '@/components/Icon';
import { CODE_REQUIRED, LOGIN_ERRORS } from '@/lib/auth/constants';
import styles from './Login.module.css';

type Provider = 'admin' | 'panel';

interface Credentials {
    id: string;
    password: string;
}

function LoginError({ text }: { text: string }) {
    return (
        <div aria-live="assertive">
            {text && (
                <p className="notice notice-error">
                    <strong>Nie zalogowano. </strong>
                    {text}
                </p>
            )}
        </div>
    );
}

/** Drugi etap: kod z aplikacji. Sześć cyfr wysyła się samo, kod zapasowy ma też litery. */
function CodeStep({ account, busy, error, onSubmit, onSwitch, onBack }: { account: string; busy: boolean; error: string; onSubmit: (code: string) => Promise<boolean>; onSwitch: () => void; onBack: () => void }) {
    const [backup, setBackup] = useState(false);
    const [code, setCode] = useState('');
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => input.current?.focus(), [backup]);

    async function send(value: string) {
        if (busy || !value.trim()) return;
        if (await onSubmit(value)) return;
        setCode('');
        input.current?.focus();
    }

    function change(value: string) {
        setCode(value);
        const digits = value.replace(/\s/g, '');
        if (!backup && /^\d{6}$/.test(digits)) void send(digits);
    }

    return (
        <form
            className={styles.form}
            onSubmit={event => {
                event.preventDefault();
                void send(code);
            }}
        >
            <p className="muted">
                Hasło się zgadza. Logujesz się jako <strong className={styles.account}>{account}</strong>.
            </p>
            <div className="field">
                <label htmlFor="login-code">{backup ? 'Kod zapasowy' : 'Kod z aplikacji'}</label>
                <input
                    key={backup ? 'backup' : 'app'}
                    ref={input}
                    id="login-code"
                    name="code"
                    className={`input ${backup ? styles.backupCode : styles.code}`}
                    required
                    value={code}
                    onChange={event => change(event.target.value)}
                    readOnly={busy}
                    inputMode={backup ? 'text' : 'numeric'}
                    maxLength={backup ? 16 : 7}
                    autoComplete={backup ? 'off' : 'one-time-code'}
                    autoCapitalize="characters"
                    spellCheck={false}
                />
                <p className="hint">{backup ? 'Jeden z 8 kodów zapisanych przy włączaniu. Każdy działa raz.' : '6 cyfr z aplikacji w telefonie, zmieniają się co 30 sekund.'}</p>
            </div>

            <LoginError text={error} />

            <div>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                    <Icon name="lock" size={20} />
                    {busy ? 'Sprawdzanie...' : 'Potwierdź'}
                </button>
            </div>
            <div className={styles.links}>
                <button
                    type="button"
                    className={styles.textButton}
                    onClick={() => {
                        setBackup(!backup);
                        setCode('');
                        onSwitch();
                    }}
                >
                    {backup ? 'Mam telefon, wpiszę kod z aplikacji' : 'Nie mam telefonu, użyję kodu zapasowego'}
                </button>
                <button type="button" className={styles.textButton} onClick={onBack}>
                    Zaloguj się na inne konto
                </button>
            </div>
        </form>
    );
}

export function LoginForm({ provider, redirectTo, children }: { provider: Provider; redirectTo: string; children?: React.ReactNode }) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    /** Ustawione po przyjęciu hasła, gdy konto wymaga jeszcze kodu. */
    const [waiting, setWaiting] = useState<Credentials | null>(null);
    const idField = provider === 'admin' ? 'username' : 'email';

    async function login(credentials: Credentials, code?: string): Promise<boolean> {
        setBusy(true);
        setError('');
        const result = await signIn(provider, {
            [idField]: credentials.id,
            password: credentials.password,
            ...(code ? { code } : {}),
            redirect: false
        }).catch(() => null);

        if (result && !result.error) {
            // Pełne przeładowanie: serwer od razu widzi nowe ciasteczko sesji.
            window.location.assign(redirectTo);
            return true;
        }
        setBusy(false);
        if (result?.code === CODE_REQUIRED) setWaiting(credentials);
        else if (!result) setError('Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.');
        else setError(LOGIN_ERRORS[result.code || 'credentials'] || LOGIN_ERRORS.credentials);
        return false;
    }

    if (waiting) {
        return (
            <CodeStep
                account={waiting.id}
                busy={busy}
                error={error}
                onSubmit={code => login(waiting, code)}
                onSwitch={() => setError('')}
                onBack={() => {
                    setWaiting(null);
                    setError('');
                }}
            />
        );
    }

    return (
        <>
            <form
                className={styles.form}
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    void login({ id: String(data.get(idField) || '').trim(), password: String(data.get('password') || '') });
                }}
            >
                {provider === 'admin' ? (
                    <div className="field">
                        <label htmlFor="username">Login</label>
                        <input id="username" name="username" className="input" required maxLength={100} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
                    </div>
                ) : (
                    <div className="field">
                        <label htmlFor="email">Adres email</label>
                        <input id="email" name="email" type="email" className="input" required maxLength={255} autoComplete="email" autoFocus />
                    </div>
                )}
                <div className="field">
                    <label htmlFor="password">Hasło</label>
                    <input id="password" name="password" type="password" className="input" required maxLength={100} autoComplete="current-password" />
                </div>

                <LoginError text={error} />

                <div>
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                        <Icon name="key" size={20} />
                        {busy ? 'Sprawdzanie...' : 'Zaloguj się'}
                    </button>
                </div>
            </form>
            {children}
        </>
    );
}
