const TZ = 'America/Mexico_City';

/** Fecha de hoy (YYYY-MM-DD) en la zona horaria del negocio */
export const todayMx = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

/** '2026-10-20' -> '20 oct' */
export const fmtDay = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short' });

export const fmtDateTime = (ts: string) =>
  new Date(ts).toLocaleString('es-MX', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });
