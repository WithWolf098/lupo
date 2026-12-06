import { useEffect, useState } from 'react';
import type { EtatStudio, Projet } from '../shared/api';
import { api } from './api';
import { nomAgent, useAgents } from './agents';
import { useReservationStudio } from './reservationStudio';
import { t } from './i18n';

/**
 * Voyant de la barre d'état : le plugin Lupo de Roblox Studio est-il connecté ?
 * Si le projet est relié à un jeu (panneau Roblox), on vérifie aussi que Studio a la bonne place ouverte.
 */
export function VoyantStudio({ projet, rafraichir }: { projet: Projet; rafraichir?: unknown }) {
  const [etat, setEtat] = useState<EtatStudio | null>(null);
  const [placeProjet, setPlaceProjet] = useState<string | null>(null);
  const reservation = useReservationStudio(projet.chemin);
  const { agents } = useAgents();

  useEffect(() => {
    void api.etatStudio().then(setEtat);
    return api.surEtatStudio(setEtat);
  }, []);

  // Place du jeu relié (relue quand l'état change ou quand le panneau Roblox s'ouvre / se ferme).
  useEffect(() => {
    void api
      .infosJeuRoblox(projet.chemin)
      .then((i) => setPlaceProjet(i.jeu?.placeId ?? null))
      .catch(() => {});
  }, [projet.chemin, etat, rafraichir]);

  if (!etat) return null;

  // Réservation : quel agent pilote Studio, combien attendent leur tour.
  const nom = (id: string | null) => {
    const a = agents.find((x) => x.id === id);
    return a ? nomAgent(a) : t('un agent');
  };
  const occupe = reservation.pilote ? (
    <span
      className={`badge-studio ${reservation.attente.length ? 'attente' : 'pilote'}`}
      title={`${t('{nom} utilise Studio (un agent à la fois).', { nom: nom(reservation.pilote) })}${reservation.attente.length ? `\n${t('En attente : {liste}.', { liste: reservation.attente.map(nom).join(', ') })}` : ''}`}
    >
      {reservation.attente.length ? t('Studio occupé · {n} en attente', { n: reservation.attente.length }) : nom(reservation.pilote)}
    </span>
  ) : null;

  const studios = etat.studios;
  const bonne = placeProjet ? studios.filter((s) => s.placeId === placeProjet) : studios;
  const aRedemarrer = bonne.some((s) => !s.aJour);

  let classe = '';
  let texte: string;
  let aide: string;
  if (etat.erreur && !etat.installe && !studios.length) {
    texte = 'Studio';
    aide = etat.erreur;
  } else if (etat.erreur && !studios.length) {
    classe = 'erreur';
    texte = 'Studio';
    aide = etat.erreur;
  } else if (!studios.length) {
    texte = t('Studio non connecté');
    aide = t('Ouvre ta place dans Roblox Studio : le plugin Lupo se connecte tout seul.');
  } else if (!bonne.length) {
    classe = 'attente';
    texte = t('Studio : autre place ouverte');
    aide = t('Ce projet est relié à la place {place}. Studio a ouvert : {liste}.', { place: placeProjet ?? '', liste: studios.map((s) => s.nom).join(', ') });
  } else if (aRedemarrer) {
    classe = 'attente';
    texte = t('Redémarre Studio');
    aide = t('Lupo a mis à jour son plugin. Ferme et rouvre Roblox Studio pour le charger.');
  } else {
    classe = 'ok';
    texte = bonne.length === 1 ? t('Studio connecté · {nom}', { nom: bonne[0].nom }) : t('Studio connecté ({n})', { n: bonne.length });
    aide = bonne.map((s) => `${s.nom}${s.placeId !== '0' ? ` (${t('place {id}', { id: s.placeId })})` : ` (${t('pas encore publiée')})`}`).join('\n');
  }

  return (
    <span className={`voyant-studio ${classe}`} title={aide}>
      <span className="point" /> {texte}
      {occupe}
    </span>
  );
}
