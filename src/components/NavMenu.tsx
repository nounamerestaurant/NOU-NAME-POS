'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_LINKS } from '@/lib/nav';
import { ViewToggle } from '@/components/ViewMode';

/** Botón "Menú" para la vista de celular: abre una hoja con las secciones en mosaicos grandes. */
export default function NavMenu({
  badges = {},
  extra,
  className = 'desk:hidden',
}: {
  badges?: Record<string, number>;
  extra?: React.ReactNode; // herramientas propias de la pantalla (ej. reimprimir ticket)
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const path = usePathname();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button type="button" className={`nav-link ${className}`} onClick={() => setOpen(true)} aria-haspopup="dialog">
        ☰ Menú
      </button>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50" onClick={() => setOpen(false)} role="dialog" aria-modal="true" aria-label="Menú">
          <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-[var(--paper)] p-4 text-[var(--ink)]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Menú</h2>
              <button className="btn min-h-[40px] px-3" onClick={() => setOpen(false)}>
                Cerrar
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {NAV_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  aria-current={path === l.href ? 'page' : undefined}
                  className="relative flex min-h-[84px] flex-col items-center justify-center gap-1 rounded-xl border bg-[var(--panel)] p-2 text-center text-xs font-semibold aria-[current=page]:border-[var(--ink)] aria-[current=page]:bg-[var(--brand-yellow)]"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="text-2xl" aria-hidden>
                    {l.icon}
                  </span>
                  {l.label}
                  {badges[l.href] > 0 && (
                    <span className="absolute right-1 top-1 rounded-full bg-[var(--brand-red)] px-1.5 text-[11px] text-white">{badges[l.href]}</span>
                  )}
                </Link>
              ))}
            </div>

            {extra && <div className="mt-4 grid gap-2">{extra}</div>}

            <div className="mt-4">
              <p className="mb-1 text-sm text-[var(--muted)]">Vista de este dispositivo</p>
              <ViewToggle light />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
