/** Canales que son plataformas de reparto (ponen su propio repartidor y te depositan después). */
export const PLATFORM_CODES = ['rappi', 'uber', 'didi'];

export const isPlatformChannel = (c?: { code: string } | null): boolean => !!c && PLATFORM_CODES.includes(c.code);

/** Para tickets ya guardados (solo se conoce el nombre del canal): Rappi, Uber Eats, DiDi Food. */
export const isPlatformName = (name?: string | null): boolean => /rappi|uber|didi/i.test(name ?? '');
