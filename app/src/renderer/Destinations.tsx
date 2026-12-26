// Lignes d'un menu « à qui envoyer » : Claude (libre, une conversation ouverte ou une nouvelle) et, si demandé, ChatGPT.
import { useEffect, useState } from 'react';
import type { ApercuAgent } from '../shared/api';
import { etatDe, idAgent, magasinCharge, nomAgent, useAgents, type Etat } from './agents';
import { api } from './api';
import type { Destination } from './demandesAgent';
import { ICoche, IPlus } from './icones';
import { t } from './i18n';

type Choisir = (dest: Destination) => void;
type Ligne = ApercuAgent & { id: string; etat: Etat; vide: boolean };
type Options = { projet: string; chatgpt: boolean; titre?: string; onChoisir: Choisir };

function LigneAgent({ a, actif, onChoisir }: { a: Ligne; actif: boolean; onChoisir: Choisir }) {
  const e = a.etat;
  return (
    <button type="button" className="menu-agents-ligne" role="menuitem" onClick={() => onChoisir({ agent: a.id })} title={a.titre || undefined}>
      <span className={`point ${e === 'travail' ? 'ok pulse' : e === 'attente' ? 'attente' : e === 'erreur' ? 'erreur' : ''}`} />
      <span className="confier-nom">{nomAgent(a)}</span>
      <span className="attenue tronque confier-titre">{a.titre || (a.vide ? t('libre') : '')}</span>
      {actif && <ICoche className="confier-coche" width={12} height={12} strokeWidth={2.4} />}
    </button>
  );
}

function LigneNouvelle({ dest, onChoisir }: { dest: Destination; onChoisir: Choisir }) {
  return (
    <button type="button" className="menu-agents-ligne" role="menuitem" onClick={() => onChoisir(dest)}>
      <IPlus width={14} height={14} />
      <span className="confier-nom">{t('Nouvelle conversation')}</span>
    </button>
  );
}

/** Agents du projet, rangés par IA. `chatgpt` : proposer aussi ChatGPT (la demande a un sens sans modifier le jeu). */
export function Destinations(o: Options) {
  return magasinCharge(o.projet) ? <DestinationsOuvert {...o} /> : <DestinationsFerme {...o} />;
}

function DestinationsOuvert(o: Options) {
  const { agents, actif } = useAgents(o.projet);
  const lignes = agents.filter((a) => !a.fiche).map((a) => ({ id: a.id, numero: a.numero, titre: a.titre, fournisseur: a.fournisseur, etat: etatDe(a), vide: !a.elements.length }));
  return <Liste {...o} agents={lignes} actif={actif} />;
}

/** Projet fermé : ses agents sont lus sur le disque, il ne s'ouvrira qu'au choix. */
function DestinationsFerme(o: Options) {
  const [lu, setLu] = useState<{ agents: ApercuAgent[]; actif: number } | null>(null);
  useEffect(() => {
    let fini = false;
    void api.apercuAgents(o.projet).then(
      (r) => !fini && setLu(r),
      () => {}, // liste illisible : « Automatique » et « Nouvelle conversation » suffisent
    );
    return () => {
      fini = true;
    };
  }, [o.projet]);
  const lignes = (lu?.agents ?? []).map((a) => ({ ...a, id: idAgent(a.numero), etat: 'pret' as const, vide: !a.titre }));
  return <Liste {...o} agents={lignes} actif={lu ? idAgent(lu.actif) : ''} />;
}

function Liste({ agents, actif, chatgpt, titre, onChoisir }: Options & { agents: Ligne[]; actif: string }) {
  return (
    <div className="destinations">
      <div className="menu-agents-titre">{chatgpt ? t('Claude · modifie le jeu') : (titre ?? t('Envoyer à'))}</div>
      <button type="button" className="menu-agents-ligne" role="menuitem" onClick={() => onChoisir('auto')} title={t('Un agent libre s’en charge (ou un nouveau)')}>
        <span className="confier-nom">{t('Automatique')}</span>
        <em className="pret">{t('agent libre')}</em>
      </button>
      {agents
        .filter((a) => !a.fournisseur)
        .map((a) => (
          <LigneAgent key={a.id} a={a} actif={a.id === actif} onChoisir={onChoisir} />
        ))}
      {!chatgpt && <div className="menu-agents-titre" />}
      <LigneNouvelle dest="nouvelle" onChoisir={onChoisir} />
      {chatgpt && (
        <div className="destinations ia-chatgpt">
          <div className="menu-agents-titre">{t('ChatGPT · conseille seulement')}</div>
          {agents
            .filter((a) => a.fournisseur === 'chatgpt')
            .map((a) => (
              <LigneAgent key={a.id} a={a} actif={a.id === actif} onChoisir={onChoisir} />
            ))}
          <LigneNouvelle dest="nouvelleChatgpt" onChoisir={onChoisir} />
        </div>
      )}
    </div>
  );
}

/** Projet pas encore créé : aucune conversation à montrer, seulement l'IA. */
export function DestinationsNouveauProjet({ onChoisir }: { onChoisir: Choisir }) {
  return (
    <div className="destinations">
      <div className="menu-agents-titre">{t('Envoyer à')}</div>
      <button type="button" className="menu-agents-ligne" role="menuitem" onClick={() => onChoisir('auto')}>
        <span className="confier-nom">Claude</span>
        <span className="attenue tronque confier-titre">{t('modifie le jeu')}</span>
      </button>
      <button type="button" className="menu-agents-ligne ia-chatgpt" role="menuitem" onClick={() => onChoisir('nouvelleChatgpt')}>
        <span className="confier-nom">ChatGPT</span>
        <span className="attenue tronque confier-titre">{t('conseille seulement')}</span>
      </button>
    </div>
  );
}
