import { activiteLupo, type SituationLupo, PresenceDiscord } from './discord';
import { projetsOuverts } from './etat';
import { partieEnCours, etatStudio } from './pluginStudio';
import { lireReglagesFichier, prefsDe } from './reglages';

const debut = Date.now();
let presence: PresenceDiscord | null = null;

/** Playtest > Studio relié > projet ouvert > accueil. */
function situation(): SituationLupo {
  const studios = etatStudio().studios;
  if (studios.some((s) => partieEnCours(s))) return 'playtest';
  if (studios.length) return 'studio';
  return projetsOuverts.size ? 'projet' : 'accueil';
}

/** Rich Presence Discord de Lupo (réglage Réglages → Système → Confort ; coupé en mode test sauf LOGICIEL_TEST_DISCORD). */
export function brancherDiscord(): void {
  if (process.env.LOGICIEL_CAPTURE && !process.env.LOGICIEL_TEST_DISCORD) return;
  presence = new PresenceDiscord(() => (prefsDe(lireReglagesFichier()).discord ? activiteLupo({ situation: situation(), debut }) : null));
  presence.demarrer();
}

export function arreterDiscord(): void {
  presence?.arreter();
  presence = null;
}
