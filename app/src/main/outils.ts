// Petits utilitaires communs au process principal.

/** Attend `ms` millisecondes. */
export const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
