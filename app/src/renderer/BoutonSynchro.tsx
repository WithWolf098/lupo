import { useEffect, useRef, useState } from 'react';
import type { ChangementManuel, EtatStudio, EtatSynchro, Projet } from '../shared/api';
import { api } from './api';
import { t, tn } from './i18n';
import { ISync } from './icones';

const MOTS_MANUELS: Record<ChangementManuel['type'], string> = { modifie: 'modifié', supprime: 'supprimé', ajoute: 'ajouté', renomme: 'renommé' };

/** « Dossier.Ancien » ou, pour un renommage, « Dossier.Ancien → Nouveau ». */
const cheminManuel = (m: ChangementManuel) => (m.type === 'renomme' && m.nouveauNom !== undefined ? `${m.chemin} → ${m.nouveauNom}` : m.chemin);

const memeProjet = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

/**
 * Bouton « Synchro » de la barre d'état (remplace Rojo). La synchro démarre toute seule à l'ouverture
 * du projet (compilateur caché + envoi du code qui compile) ; clic = menu (Studios, tout renvoyer, arrêter).
 * Une place qui contient le code d'un autre projet n'est jamais touchée sans confirmation.
 */
export function BoutonSynchro({ projet }: { projet: Projet }) {
  const [etat, setEtat] = useState<EtatSynchro | null>(null);
  const [studio, setStudio] = useState<EtatStudio | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirmer, setConfirmer] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api
      .etatSynchro(projet.chemin)
      .then(setEtat)
      .catch(() => {});
    const a = api.surEtatSynchro((p, e) => memeProjet(p, projet.chemin) && setEtat(e));
    void api.etatStudio().then(setStudio);
    const b = api.surEtatStudio(setStudio);
    return () => {
      a();
      b();
    };
  }, [projet.chemin]);

  useEffect(() => {
    if (!menu) {
      setConfirmer(null);
      return;
    }
    const hors = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(null);
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    window.addEventListener('mousedown', hors);
    window.addEventListener('keydown', echap);
    return () => {
      window.removeEventListener('mousedown', hors);
      window.removeEventListener('keydown', echap);
    };
  }, [menu]);

  const agir = (p: Promise<EtatSynchro>) => void p.then(setEtat).catch((e: Error) => api.journaliser('erreur', `synchro : ${e.message}`));

  // Texte et couleur du bouton.
  let classe = '';
  let texte = t('Synchro');
  let aide = t('Synchro arrêtée. Clic : envoyer de nouveau le code compilé dans Roblox Studio à chaque modification.');
  const lies = etat?.studios ?? [];
  // Code de Lupo changé à la main dans Studio (signalé par le plugin).
  const manuels = lies.flatMap((s) => s.manuels ?? []);
  const totalManuels = lies.reduce((n, s) => n + (s.manuelsTotal ?? s.manuels?.length ?? 0), 0);
  if (etat?.actif) {
    const conflit = lies.find((s) => s.etat === 'conflit');
    if (conflit) {
      classe = 'erreur';
      texte = t('Synchro · autre projet dans Studio');
      aide = `${conflit.nom} : ${conflit.message ?? ''}\n${t('Clique pour choisir.')}`;
    } else if (etat.compilation === 'erreurs') {
      classe = 'erreur';
      texte = tn(etat.erreurs ?? 0, 'Synchro · {n} erreur', 'Synchro · {n} erreurs');
      aide = `${t('Le TypeScript ne compile pas : Studio garde l’ancienne version tant que ce n’est pas corrigé.')}${etat.details ? `\n\n${etat.details}` : ''}`;
    } else if (etat.probleme && !etat.scripts) {
      classe = 'erreur';
      texte = t('Synchro · problème');
      aide = etat.probleme;
    } else if (etat.compilation === 'encours') {
      classe = 'attente';
      texte = t('Synchro · compilation…');
      aide = t('Compilation du TypeScript en cours.');
    } else if (!lies.length) {
      classe = 'attente';
      if (studio?.studios.length) {
        texte = t('Synchro · choisis le Studio');
        aide = t('Un Studio est ouvert, mais Lupo n’est pas sûr que ce soit la place de ce projet : clique pour la choisir.');
      } else {
        texte = t('Synchro · en attente de Studio');
        aide = t('Ouvre la place de ce projet dans Roblox Studio : le code y sera envoyé tout seul.');
      }
    } else if (lies.some((s) => s.etat === 'erreur')) {
      classe = 'erreur';
      texte = t('Synchro · erreur');
      aide = lies.map((s) => `${s.nom} : ${s.message ?? t('erreur')}`).join('\n');
    } else if (lies.some((s) => s.etat === 'envoi' || s.etat === 'attente')) {
      classe = 'attente';
      texte = t('Synchro · envoi…');
      aide = t('Envoi du code dans Studio.');
    } else if (totalManuels) {
      classe = 'attente';
      texte = tn(totalManuels, 'Synchro · {n} changé dans Studio', 'Synchro · {n} changés dans Studio');
      aide = `${t('Du code de Lupo a été changé à la main dans Studio :')}\n${manuels
        .slice(0, 6)
        .map((m) => `• ${cheminManuel(m)} (${t(MOTS_MANUELS[m.type])})`)
        .join('\n')}${totalManuels > 6 ? `\n${t('… et {n} autre(s)', { n: totalManuels - 6 })}` : ''}\n\n${t('Clique pour remettre le code de Lupo.')}`;
    } else {
      classe = 'ok';
      texte = t('Synchro · à jour');
      const messages = lies.filter((s) => s.message).map((s) => s.message);
      aide = `${tn(etat.scripts, '{n} script dans', '{n} scripts dans')} ${lies.map((s) => (s.place ? `${s.nom} (${t('place {place}', { place: s.place })}${s.placeDevinee ? ' ?' : ''})` : s.nom)).join(', ')}.${etat.probleme ? `\n${etat.probleme}` : ''}${messages.length ? `\n${messages.join('\n')}` : ''}`;
      if (lies.some((s) => s.placeDevinee)) {
        classe = 'attente';
        texte = t('Synchro · choisis la place');
        aide = `${t('Lupo ne reconnaît pas la place de ce Studio : il reçoit le code de la place de départ. Clique pour choisir la bonne place.')}\n\n${aide}`;
      }
    }
  }

  function clic(e: React.MouseEvent<HTMLButtonElement>) {
    if (!etat?.actif) {
      agir(api.demarrerSynchro(projet.chemin));
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(menu ? null : { x: r.left, y: r.top - 6 });
  }

  const parSession = new Map(lies.map((s) => [s.session, s]));

  return (
    <>
      <button className={`bouton-synchro ${etat?.actif ? 'actif' : ''} ${classe}`} onClick={clic} title={aide}>
        {etat?.actif ? <span className="point" /> : <ISync width={13} height={13} />} {texte}
      </button>
      {menu && etat?.actif && (
        <div ref={menuRef} className="menu-contexte menu-synchro" style={{ left: menu.x, bottom: window.innerHeight - menu.y }}>
          {etat.compilation === 'erreurs' && etat.details && <pre className="menu-erreurs">{etat.details}</pre>}
          {totalManuels > 0 && (
            <div className="manuels-synchro">
              <p>{t('Changé à la main dans Studio. Ce code vient de Lupo : modifie plutôt les fichiers du projet, sinon ces changements seront remplacés.')}</p>
              <ul>
                {manuels.slice(0, 8).map((m) => (
                  <li key={`${m.type}:${m.chemin}`} title={cheminManuel(m)}>
                    <span className={`type-manuel ${m.type}`}>{t(MOTS_MANUELS[m.type])}</span>
                    <span className="chemin-manuel">{cheminManuel(m)}</span>
                  </li>
                ))}
                {totalManuels > 8 && <li className="attenue">{tn(totalManuels - 8, '… et {n} autre', '… et {n} autres')}</li>}
              </ul>
              <button onClick={() => (agir(api.renvoyerSynchro(projet.chemin)), setMenu(null))}>{t('Remettre le code de Lupo')}</button>
            </div>
          )}
          <div className="menu-titre">{t('Studio qui reçoit le code')}</div>
          {studio?.studios.length ? (
            studio.studios.map((s) => {
              const l = parSession.get(s.session);
              const enConflit = l?.etat === 'conflit';
              return (
                <div key={s.session}>
                  <button
                    disabled={!s.aJour}
                    onClick={() =>
                      enConflit ? setConfirmer(confirmer === s.session ? null : s.session) : agir(api.lierStudioSynchro(projet.chemin, s.session, !l))
                    }
                    title={!s.aJour ? t('Redémarre ce Studio pour charger le nouveau plugin Lupo.') : enConflit ? l?.message : ''}
                  >
                    <span className={`coche ${l && !enConflit ? 'oui' : ''} ${enConflit ? 'conflit' : ''}`} />
                    <span className="nom-studio">{s.nom}</span>
                    <span className="attenue">
                      {!s.aJour
                        ? t('à redémarrer')
                        : enConflit
                          ? t('autre projet')
                          : s.placeId !== '0'
                            ? t('place {place}', { place: s.placeId })
                            : t('pas publiée')}
                    </span>
                  </button>
                  {/* Projet à plusieurs places : quelle place ce Studio reçoit. */}
                  {/* Reliés, ou ouverts sur une autre place du même jeu (nouvelle place pas encore attribuée). */}
                  {(l || (!!etat.universeId && s.gameId === etat.universeId && s.placeId !== '0')) && s.aJour && !enConflit && !!etat.places?.length && (
                    <div
                      className="places-studio"
                      title={
                        !l
                          ? t('Place de ton jeu, pas encore attribuée : choisis laquelle c’est (son numéro sera retenu).')
                          : l.placeDevinee
                            ? t('Lupo ne reconnaît pas cette place : il envoie le code de la place de départ. Choisis la bonne.')
                            : t('Code de la place envoyé dans ce Studio')
                      }
                    >
                      {(!l || l.placeDevinee) && <span className="place-devinee">{l ? t('place ?') : t('quelle place ?')}</span>}
                      {etat.places.map((nom) => (
                        <button
                          key={nom}
                          className={l?.place === nom ? (l.placeDevinee ? 'devinee' : 'actif') : ''}
                          onClick={() => agir(api.choisirPlaceStudio(projet.chemin, s.session, nom))}
                        >
                          {nom}
                        </button>
                      ))}
                    </div>
                  )}
                  {enConflit && confirmer === s.session && (
                    <div className="confirmer-synchro">
                      <p>
                        {l?.message} {t('Remplacer ses scripts par ceux de')} <strong>{projet.nom}</strong> ?
                      </p>
                      <div>
                        <button className="danger" onClick={() => (agir(api.lierStudioSynchro(projet.chemin, s.session, true, true)), setMenu(null))}>
                          {t('Oui, remplacer')}
                        </button>
                        <button onClick={() => (agir(api.lierStudioSynchro(projet.chemin, s.session, false)), setMenu(null))}>{t('Ne pas toucher')}</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="menu-vide">{t('Aucun Studio ouvert')}</div>
          )}
          <div className="menu-sep" />
          <button
            onClick={() => (agir(api.renvoyerSynchro(projet.chemin)), setMenu(null))}
            title={t('Compare tout et remet les scripts modifiés ou supprimés dans Studio')}
          >
            {t('Tout renvoyer')}
          </button>
          <button
            className="danger"
            onClick={() => (agir(api.arreterSynchro(projet.chemin)), setMenu(null))}
            title={t('Jusqu’à la prochaine ouverture du projet')}
          >
            {t('Arrêter la synchro')}
          </button>
        </div>
      )}
    </>
  );
}
