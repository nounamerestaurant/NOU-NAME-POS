'use client';
import { useEffect, useState } from 'react';

export type ViewMode = 'auto' | 'mobile' | 'desktop';

const KEY = 'viewMode';
const EVENT = 'viewmode-change';
const DESKTOP_WIDTH = 1100; // ancho con el que un celular dibuja la vista de escritorio

export function getViewMode(): ViewMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'mobile' || v === 'desktop') return v;
  } catch {}
  return 'auto';
}

/** Pone la clase view-desktop / view-mobile en <html> y ajusta el viewport del celular */
export function applyViewMode(mode: ViewMode) {
  const root = document.documentElement;
  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'viewport');
    document.head.appendChild(meta);
  }
  const smallScreen = window.screen.width < 1024;
  meta.setAttribute(
    'content',
    mode === 'desktop' && smallScreen ? `width=${DESKTOP_WIDTH}` : 'width=device-width, initial-scale=1, maximum-scale=1'
  );
  // Automático: escritorio solo si la pantalla Y la ventana son anchas
  const desktop = mode === 'desktop' || (mode === 'auto' && window.screen.width >= 1024 && window.innerWidth >= 1024);
  root.classList.toggle('view-desktop', desktop);
  root.classList.toggle('view-mobile', !desktop);
  // Columna angosta solo si se eligió "Celular" en una pantalla grande (computadora)
  root.classList.toggle('view-narrow', mode === 'mobile' && window.screen.width >= 1024);
}

export function setViewMode(mode: ViewMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {}
  applyViewMode(mode);
  window.dispatchEvent(new Event(EVENT));
  // El celular tarda un instante en aplicar el nuevo viewport
  setTimeout(() => applyViewMode(mode), 250);
}

/** Se monta una vez en el layout raíz */
export default function ViewMode() {
  useEffect(() => {
    applyViewMode(getViewMode());
    const onResize = () => applyViewMode(getViewMode());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return null;
}

/** Selector Auto / Celular / Escritorio. Cada dispositivo guarda su propia elección. */
export function ViewToggle({ light = false }: { light?: boolean }) {
  const [mode, setMode] = useState<ViewMode>('auto');
  useEffect(() => {
    const sync = () => setMode(getViewMode());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);

  const opts: [ViewMode, string][] = [
    ['auto', 'Auto'],
    ['mobile', '📱 Celular'],
    ['desktop', '🖥️ Escritorio'],
  ];
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Vista de la pantalla">
      {opts.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={mode === id}
          onClick={() => setViewMode(id)}
          className={light ? 'btn btn-pay min-h-[44px] flex-1 px-2 text-sm' : 'nav-link px-2'}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
