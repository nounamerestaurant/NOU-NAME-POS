/** Canales que son plataformas de reparto (ponen su propio repartidor y te depositan después). */
export const PLATFORM_CODES = ['rappi', 'uber', 'didi'];

export const isPlatformChannel = (c?: { code: string } | null): boolean => !!c && PLATFORM_CODES.includes(c.code);
