// Petits utilitaires de texte, communs au process principal et à l'interface.

/** Retire les accents (sans changer la casse). */
export function sansAccents(texte: string): string {
  return texte.normalize('NFD').replace(/[\u{300}-\u{36f}]/gu, '');
}
