import { useEffect, useRef, useState } from 'react';
import type { AffichageAgents, Projet } from '../shared/api';
import { PanneauAgent, PastilleEtat, resumeAgent } from './Chat';
import { etatDe, nomAgent, useAgents, useMagasin, type Agent } from './agents';
import { t } from './i18n';

/** Nombre de chats à partir duquel le mode Focus remplace la grille. */
export const SEUIL_FOCUS = 3;
/** En dessous de cette largeur, un chat ne se lit plus bien : un seul grand chat au lieu de deux. */
const LARGEUR_MIN_CHAT = 480;
const ESPACE = 8;

/** Mode Focus : chats affichés en grand (2 places), dernier chat utilisé, chat épinglé. */
export interface Places {
  places: string[];
  dernier: string;
  epingle: string | null;
}
export const PLACES_VIDES: Places = { places: [], dernier: '', epingle: null };

/**
 * Le chat actif est toujours en grand. S'il ne l'était pas, il prend la place du chat non épinglé, sinon celle du
 * chat utilisé le moins récemment. Rien d'autre ne bouge : un agent qui a besoin d'une réponse ne prend jamais la place d'un chat.
 */
export function placer(p: Places, ids: string[], actif: string): Places {
  const epingle = p.epingle && ids.includes(p.epingle) ? p.epingle : null;
  let places = p.places.filter((id) => ids.includes(id));
  if (ids.includes(actif) && !places.includes(actif)) {
    if (places.length < 2) places = [...places, actif];
    else {
      const i = epingle ? places.findIndex((id) => id !== epingle) : places[0] === p.dernier ? 1 : 0;
      places = places.map((id, k) => (k === i ? actif : id));
    }
  }
  for (const id of ids) if (places.length < 2 && !places.includes(id)) places = [...places, id];
  // Premier affichage : dans l'ordre des numéros.
  if (!p.places.length) places = ids.filter((id) => places.includes(id));
  const pareil = epingle === p.epingle && actif === p.dernier && places.length === p.places.length && places.every((id, k) => id === p.places[k]);
  return pareil ? p : { places, dernier: actif, epingle };
}

/** Prochain agent qui attend une réponse, après l'agent actif (dans l'ordre des numéros, en boucle). */
export function suivantEnAttente(agents: Agent[], actif: string): Agent | undefined {
  const i = agents.findIndex((a) => a.id === actif);
  return [...agents.slice(i + 1), ...agents.slice(0, i + 1)].find((a) => etatDe(a) === 'attente');
}

/** Petite carte d'un agent : nom, état, titre et dernière ligne. Un clic l'affiche en grand. */
function CarteAgent({ agent, affiche, actif, onClick }: { agent: Agent; affiche: boolean; actif: boolean; onClick: () => void }) {
  const etat = etatDe(agent);
  const fini = etat === 'pret' && !!agent.fini;
  const resume = resumeAgent(agent);
  const titre = agent.titre || agent.role?.nom || t('Nouvelle conversation');
  return (
    <button
      className={`carte-agent etat-${etat} ${fini ? 'fini' : ''} ${affiche ? 'affichee' : ''} ${actif ? 'actif' : ''} ${agent.fournisseur === 'chatgpt' ? 'ia-chatgpt' : ''}`}
      title={[titre, resume].filter(Boolean).join('\n')}
      aria-current={actif || undefined}
      onClick={onClick}
    >
      <span className="carte-agent-tete">
        <span className="agent-nom">{nomAgent(agent)}</span>
        {fini ? <span className="pastille-etat travail">✓ {t('Terminé')}</span> : <PastilleEtat etat={etat} />}
      </span>
      <span className="carte-agent-titre">{titre}</span>
      <span className="carte-agent-resume">{resume}</span>
    </button>
  );
}

interface Props {
  projet: Projet;
  visible: boolean;
  affichage: AffichageAgents;
  /** Gardées par `Espace` : cette vue est démontée quand on change de section. */
  places: Places;
  onPlaces: (p: Places) => void;
  agrandi: boolean;
  onAgrandir: (v: boolean) => void;
  onOuvrirFichier: (c: string) => void;
}

/** Section Agents : grille à parts égales, ou mode Focus (1 ou 2 grands chats + cartes) dès 3 chats, ou un seul chat agrandi. */
export function GrilleAgents({ projet, visible, affichage, places, onPlaces, agrandi, onAgrandir, onOuvrirFichier }: Props) {
  const magasin = useMagasin();
  const { agents, actif } = useAgents();
  const zone = useRef<HTMLElement>(null);
  const [largeur, setLargeur] = useState(0);
  useEffect(() => {
    const el = zone.current;
    if (!el) return;
    // Projet caché : largeur 0, on garde la dernière.
    const mesurer = () => el.clientWidth && setLargeur(el.clientWidth);
    mesurer();
    const o = new ResizeObserver(mesurer);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const plusieurs = agents.length > 1;
  const seul = plusieurs && agrandi;
  const focus = !seul && affichage === 'focus' && agents.length >= SEUIL_FOCUS;
  const largCartes = Math.round(Math.min(230, Math.max(160, largeur * 0.2)));
  const deux = largeur - largCartes - 4 * ESPACE >= 2 * LARGEUR_MIN_CHAT;

  let ids = agents.map((a) => a.id);
  if (seul) ids = [actif];
  else if (focus) ids = deux ? places.places : [actif];
  const affiches = ids.flatMap((id) => agents.find((a) => a.id === id) ?? []);

  // « Terminé » s'efface dès que le chat est à l'écran.
  const aVoir = visible
    ? affiches
        .filter((a) => a.fini)
        .map((a) => a.id)
        .join(' ')
    : '';
  useEffect(() => {
    if (aVoir) magasin.marquerVus(aVoir.split(' '));
  }, [aVoir, magasin]);

  const n = affiches.length;
  const colonnes = focus || n <= 1 ? n : n <= 4 ? 2 : 3;
  return (
    <section ref={zone} className="grille-agents" style={{ gridTemplateColumns: `repeat(${colonnes}, minmax(0, 1fr))${focus ? ` ${largCartes}px` : ''}` }}>
      {affiches.map((a) => (
        <PanneauAgent
          key={a.id}
          agentId={a.id}
          projet={projet}
          compact={plusieurs}
          actif={plusieurs && a.id === actif}
          agrandi={seul}
          onAgrandir={plusieurs ? () => onAgrandir(!agrandi) : undefined}
          epingle={places.epingle === a.id}
          onEpingler={focus && deux ? () => onPlaces({ ...places, epingle: places.epingle === a.id ? null : a.id }) : undefined}
          onActiver={() => a.id !== magasin.actif && magasin.activer(a.id)}
          onOuvrirFichier={onOuvrirFichier}
        />
      ))}
      {focus && (
        <nav className="cartes-agents" aria-label={t('Agents')}>
          {agents.map((a) => (
            <CarteAgent key={a.id} agent={a} affiche={ids.includes(a.id)} actif={a.id === actif} onClick={() => magasin.activer(a.id)} />
          ))}
        </nav>
      )}
    </section>
  );
}
