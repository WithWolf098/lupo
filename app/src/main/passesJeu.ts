// Outil d'agent `passes_jeu` : lister et créer les Game Passes du jeu relié. La clé Roblox reste dans Lupo (l'agent ne la voit pas).
// Sans Electron : testable avec Node.

export interface DemandePasses {
  action: 'lister' | 'creer';
  nom?: string;
  description?: string;
  prix?: number;
}

interface Passe {
  id: string;
  nom: string;
  prix?: number;
  enVente: boolean;
}

const API = 'https://apis.roblox.com/game-passes/v1/universes';
const PAGES_MAX = 10;

async function appeler(url: string, init?: RequestInit): Promise<{ statut: number; json: Record<string, unknown> }> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error('Pas de réponse de Roblox (connexion internet ?).');
  }
  return { statut: r.status, json: ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** Deux formes chez Roblox : liste publique (`id`, `price`) et liste du créateur (`gamePassId`, `priceInformation`). */
function lirePasse(p: Record<string, unknown>): Passe {
  const prix = p.price ?? (p.priceInformation as { defaultPriceInRobux?: unknown } | undefined)?.defaultPriceInRobux;
  return { id: String(p.id ?? p.gamePassId ?? '?'), nom: String(p.name ?? ''), prix: typeof prix === 'number' ? prix : undefined, enVente: p.isForSale !== false };
}

async function lirePages(adresse: string, init?: RequestInit): Promise<Passe[] | null> {
  const passes: Passe[] = [];
  let page = '';
  for (let i = 0; i < PAGES_MAX; i++) {
    const { statut, json } = await appeler(adresse + (page && `&pageToken=${encodeURIComponent(page)}`), init);
    if (statut !== 200 || !Array.isArray(json.gamePasses)) return null;
    passes.push(...(json.gamePasses as Record<string, unknown>[]).map(lirePasse));
    page = typeof json.nextPageToken === 'string' ? json.nextPageToken : '';
    if (!page) break;
  }
  return passes;
}

/** Liste du créateur (tous les passes, même hors vente) ; clé sans ce droit → liste publique. */
async function lister(cle: string | undefined, universeId: string): Promise<Passe[]> {
  const complete = cle ? await lirePages(`${API}/${universeId}/game-passes/creator?pageSize=50`, { headers: { 'x-api-key': cle } }) : null;
  const passes = complete ?? (await lirePages(`${API}/${universeId}/game-passes?passView=Full&pageSize=50`));
  if (!passes) throw new Error('Roblox n’a pas donné la liste des Game Passes. Réessaie dans une minute.');
  return passes;
}

const plier = (s: string) => s.trim().toLowerCase();

export async function passesJeu(cle: string | undefined, universeId: string | undefined, d: DemandePasses): Promise<string> {
  if (!universeId || !/^[1-9]\d*$/.test(universeId)) throw new Error('Ce projet n’est relié à aucun jeu Roblox : demande à l’utilisateur de le relier (panneau Roblox de Lupo).');
  if (d.action === 'lister') {
    const passes = await lister(cle, universeId);
    if (!passes.length) return 'Aucun Game Pass dans ce jeu.';
    return passes.map((p) => `- ${p.nom} : id ${p.id}, ${p.prix === undefined ? 'prix inconnu' : `${p.prix} R$`}${p.enVente ? '' : ' (hors vente)'}`).join('\n');
  }
  if (!cle) throw new Error('Pas de clé Roblox active : Réglages → Services → « Roblox Open Cloud ». Sinon, l’utilisateur crée le pass dans Creator Hub (Monétisation → Passes) et te donne l’id.');
  const nom = d.nom?.trim() ?? '';
  if (!nom || nom.length > 50) throw new Error('Donne un nom de 1 à 50 caractères.');
  if (!Number.isInteger(d.prix) || d.prix! < 1) throw new Error('Donne un prix en Robux (nombre entier, 1 ou plus).');
  // Un pass ne se supprime pas : jamais deux fois le même.
  const deja = (await lister(cle, universeId)).find((p) => plier(p.nom) === plier(nom));
  if (deja) return `Pas créé : un Game Pass « ${deja.nom} » existe déjà (id ${deja.id}). Utilise cet id.`;
  const corps = new FormData();
  corps.set('name', nom);
  corps.set('description', d.description?.trim().slice(0, 1000) ?? '');
  corps.set('price', String(d.prix));
  corps.set('isForSale', 'true');
  const { statut, json } = await appeler(`${API}/${universeId}/game-passes`, { method: 'POST', headers: { 'x-api-key': cle }, body: corps });
  if (statut === 401 || statut === 403)
    throw new Error('La clé Roblox n’a pas le droit de créer des Game Passes sur ce jeu. À dire à l’utilisateur : create.roblox.com → Clés API → sa clé → ajouter « game-passes » (écriture) et choisir ce jeu.');
  if (statut < 200 || statut >= 300) {
    const m = json.message ?? json.errorMessage ?? (json.errors as { message?: string }[] | undefined)?.[0]?.message;
    throw new Error(`Roblox a refusé la création (code ${statut})${m ? ` : ${String(m).slice(0, 200)}` : ''}. Liste les passes avant de réessayer.`);
  }
  return `Game Pass « ${nom} » créé (${d.prix} R$) : id ${lirePasse(json).id}. Il est en vente tout de suite, avec l'image par défaut.`;
}
