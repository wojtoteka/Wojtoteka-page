import Link from 'next/link';
import { RequestedPath } from './RequestedPath';
import { Scramble } from './Scramble';
import styles from './ErrorPage.module.css';

export interface Way {
    href: string;
    label: string;
    note: string;
}

/** Wspólny układ 404 i strony przerwy (/budowa). `code` to wielki kod błędu z własną animacją. */
export function ErrorPage({
    tag,
    label,
    code,
    title,
    waysLabel,
    ways,
    actions,
    children
}: {
    tag: string;
    label: string;
    code: React.ReactNode;
    title: string;
    waysLabel: string;
    ways: Way[];
    actions?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <div className={`wrap ${styles.page}`}>
            <p className="v2-label">
                <b>{`[${tag}]`}</b> {label}
            </p>

            {code}

            <div className={styles.copy}>
                <h1 className={styles.title}>
                    <Scramble text={title} delay={250} duration={900} />
                </h1>
                <p className={styles.path}>
                    <span className={styles.prompt}>&gt; GET</span> <RequestedPath />
                    <span className={styles.caret} aria-hidden="true" />
                </p>
                <div className={styles.text}>{children}</div>
                {actions && <div className={styles.actions}>{actions}</div>}
            </div>

            <nav aria-label={waysLabel} className={styles.ways}>
                <p className="v2-label">
                    <b>[ → ]</b> {waysLabel}
                </p>
                <ul role="list">
                    {ways.map((way, i) => (
                        <li key={way.href}>
                            <Link href={way.href} className={styles.way}>
                                <span className={styles.wayNum}>0{i + 1}</span>
                                <span className={styles.wayLabel}>{way.label}</span>
                                <span className={styles.wayNote}>{way.note}</span>
                                <span aria-hidden="true">→</span>
                            </Link>
                        </li>
                    ))}
                </ul>
            </nav>
        </div>
    );
}
