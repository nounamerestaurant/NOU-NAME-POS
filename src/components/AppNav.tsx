'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import BrandLogo from '@/components/BrandLogo';
import NavMenu from '@/components/NavMenu';
import { ViewToggle } from '@/components/ViewMode';
import { NAV_LINKS } from '@/lib/nav';

export default function AppNav() {
  const path = usePathname();
  const current = NAV_LINKS.find((l) => l.href === path);
  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 bg-brand-black px-3 py-2 desk:px-4">
      <Link href="/terminal" aria-label="Nou Name, ir a la terminal" className="shrink-0">
        <BrandLogo className="h-9 w-auto desk:h-10" />
      </Link>

      {/* Celular: nombre de la sección + menú */}
      <span className="min-w-0 flex-1 truncate font-semibold text-white desk:hidden">{current ? `${current.icon} ${current.label}` : ''}</span>
      <NavMenu />

      {/* Escritorio: barra completa */}
      <nav aria-label="Secciones" className="hidden min-w-0 flex-1 gap-2 overflow-x-auto desk:flex">
        {NAV_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="nav-link shrink-0" aria-current={path === l.href ? 'page' : undefined}>
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="hidden shrink-0 desk:block">
        <ViewToggle />
      </div>
    </header>
  );
}
