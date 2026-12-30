'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { isUnderMaintenance, type MaintenanceScope } from '@/lib/maintenance';
import styles from './PreviewBadge.module.css';

/**
 * Znacznik dla administratora z włączonym podglądem: tę stronę goście widzą teraz jako przerwę.
 * Sam sprawdza ścieżkę, bo przejście między podstronami nie renderuje układu od nowa.
 */
export function PreviewBadge({ mode, paths }: MaintenanceScope) {
    const pathname = usePathname();
    const [hidden, setHidden] = useState(false);

    if (hidden || !isUnderMaintenance({ mode, paths }, pathname)) return null;
    return (
        <aside className={styles.badge} aria-label="Podgląd administratora">
            <p>
                <b>[Podgląd]</b> Goście widzą tu 503.{' '}
                {/* Zwykły odnośnik: panel ma inny układ, więc i tak przeładowuje stronę. */}
                <a href="/admin/ustawienia">Zmień</a>
            </p>
            <button type="button" onClick={() => setHidden(true)} aria-label="Ukryj znacznik" title="Ukryj">
                <Icon name="close" size={16} />
            </button>
        </aside>
    );
}
