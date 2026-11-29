export type NavLink = { href: string; label: string; icon: string };

/** Secciones de la app (el ícono se usa en el menú del celular) */
export const NAV_LINKS: NavLink[] = [
  { href: '/terminal', label: 'Terminal', icon: '🧾' },
  { href: '/pedidos', label: 'En curso', icon: '⏱️' },
  { href: '/ventas', label: 'Ventas', icon: '📈' },
  { href: '/clientes', label: 'Clientes', icon: '👥' },
  { href: '/plataformas', label: 'Plataformas', icon: '🛵' },
  { href: '/caja', label: 'Caja', icon: '💵' },
  { href: '/inventario', label: 'Inventario', icon: '📦' },
  { href: '/compras-gastos', label: 'Compras y gastos', icon: '🧮' },
  { href: '/proveedores', label: 'Proveedores', icon: '🚚' },
  { href: '/productos', label: 'Productos', icon: '🏷️' },
  { href: '/costeos', label: 'Costeos', icon: '💲' },
  { href: '/reportes', label: 'Reportes', icon: '📊' },
];
