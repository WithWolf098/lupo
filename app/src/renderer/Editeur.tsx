import { useContext, useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { api, messageErreur, nomDe } from './api';
import { langage, monaco, nonEnregistres, uriDe } from './monaco';
import { IAppareil, ICube, IEtincelle, IPersonnage, ITelephone, IX } from './icones';
import { estAnimation, estCinematique, estMecanique, estModele3D, estModeleJson } from '../shared/api';
import { ApercuCinematique } from './ApercuCinematique';
import { ApercuMecanique } from './ApercuMecanique';
import { Apercu3D } from './Apercu3D';
import { ApercuAnimation } from './ApercuAnimation';
import { ApercuEcran } from './ApercuEcran';
import { estEcranJson } from './ecranRoblox';
import { estEffetJson } from './effetRoblox';
import { ApercuEffet } from './ApercuEffet';
import { t } from './i18n';

/** Un `.model.json` ouvert en aperçu : écran d'interface ou effet visuel. */
function genreModele(c: string, texte: string): { ecran?: boolean; effet?: boolean; cine?: boolean; meca?: boolean } {
  if (estCinematique(c)) return { cine: true };
  if (estMecanique(c)) return { meca: true };
  if (!estModeleJson(c)) return {};
  if (estEcranJson(texte)) return { ecran: true };
  return estEffetJson(texte) ? { effet: true } : {};
}
import { ProjetContexte } from './agents';
import { lirePrefs, usePrefs } from './prefs';

interface Fichier {
  sauve: string;
  binaire?: boolean;
  modele?: boolean; // modèle 3D ou animation : aperçu au lieu de l'éditeur de texte
  animation?: boolean; // animation de personnage (.anim.json)
  ecran?: boolean; // interface Roblox (.model.json d'un ScreenGui) : aperçu dans un appareil simulé, texte sur demande
  effet?: boolean; // effet visuel (.model.json avec ParticleEmitter, Beam…) : aperçu 3D, texte sur demande
  cine?: boolean; // cinématique (.cine.json)
  meca?: boolean; // mécanique jouable au clavier (.meca.json)
  erreur?: string;
}

/** Ligne à montrer dans un fichier (ouverture depuis la carte du jeu). `n` change à chaque demande. */
export interface Revele {
  chemin: string;
  ligne: number;
  n: number;
}

interface Props {
  onglets: string[];
  actif: string | null;
  onActif: (c: string) => void;
  onFermer: (c: string) => void;
  revele?: Revele | null;
}

export function Editeur({ onglets, actif, onActif, onFermer, revele }: Props) {
  const [fichiers, setFichiers] = useState<Record<string, Fichier>>({});
  const [modifies, setModifies] = useState<Set<string>>(new Set());
  /** Écrans affichés en texte au lieu de l'aperçu. */
  const [enTexte, setEnTexte] = useState<Set<string>>(new Set());
  const projet = useContext(ProjetContexte);
  const ref = useRef({ fichiers, modifies, actif });
  ref.current = { fichiers, modifies, actif };
  const editeur = useRef<Parameters<OnMount>[0] | null>(null);
  const aReveler = useRef<Revele | null>(null);
  const prefs = usePrefs();
  const minuteurAuto = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(minuteurAuto.current), []);

  // Tient à jour la liste globale des fichiers non enregistrés (vérifiée à la fermeture d'un projet).
  const signales = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const c of signales.current) if (!modifies.has(c)) nonEnregistres.delete(c);
    for (const c of modifies) nonEnregistres.add(c);
    signales.current = new Set(modifies);
  }, [modifies]);
  useEffect(() => () => signales.current.forEach((c) => nonEnregistres.delete(c)), []);

  /** Va à la ligne demandée dès que le bon fichier est affiché dans Monaco. */
  function reveler() {
    const r = aReveler.current;
    const ed = editeur.current;
    const m = ed?.getModel();
    if (!r || !ed || !m || m.uri.toString() !== monaco.Uri.parse(uriDe(r.chemin)).toString()) return;
    aReveler.current = null;
    ed.revealLineInCenter(r.ligne);
    ed.setPosition({ lineNumber: r.ligne, column: 1 });
    ed.focus();
  }

  useEffect(() => {
    if (revele) aReveler.current = revele;
  }, [revele]);
  useEffect(() => reveler());

  // Charge les fichiers nouvellement ouverts.
  useEffect(() => {
    for (const c of onglets) {
      if (fichiers[c]) continue;
      if (estAnimation(c)) {
        setFichiers((f) => ({ ...f, [c]: { sauve: '', modele: true, animation: true } }));
        continue;
      }
      if (estModele3D(c)) {
        setFichiers((f) => ({ ...f, [c]: { sauve: '', modele: true } }));
        continue;
      }
      api
        .lireFichier(c)
        .then((r) => setFichiers((f) => ({ ...f, [c]: 'binaire' in r ? { sauve: '', binaire: true } : { sauve: r.texte, ...genreModele(c, r.texte) } })))
        .catch((e) => setFichiers((f) => ({ ...f, [c]: { sauve: '', erreur: messageErreur(e) } })));
    }
  }, [onglets, fichiers]);

  // Un fichier ouvert change sur le disque (Claude l'a modifié) : on recharge s'il n'a pas de modification en cours.
  useEffect(
    () =>
      api.surFichiersChanges(async (chemins) => {
        for (const c of chemins) {
          const f = ref.current.fichiers[c];
          if (!f || f.binaire || f.modele || ref.current.modifies.has(c)) continue;
          try {
            const r = await api.lireFichier(c);
            if ('binaire' in r || r.texte === f.sauve) continue;
            // Mise à jour immédiate de la référence : le onChange déclenché ci-dessous ne doit pas marquer l'onglet « modifié ».
            const neuf = { ...f, ecran: undefined, effet: undefined, cine: undefined, meca: undefined, sauve: r.texte, ...genreModele(c, r.texte) };
            ref.current.fichiers = { ...ref.current.fichiers, [c]: neuf };
            setFichiers((x) => ({ ...x, [c]: neuf }));
            const modele = monaco.editor.getModel(monaco.Uri.parse(uriDe(c)));
            if (modele && modele.getValue() !== r.texte) modele.pushEditOperations([], [{ range: modele.getFullModelRange(), text: r.texte }], () => null);
          } catch {
            /* fichier supprimé : on garde l'onglet */
          }
        }
      }),
    [],
  );

  async function sauver(c: string) {
    const modele = monaco.editor.getModel(monaco.Uri.parse(uriDe(c)));
    if (!modele) return;
    const texte = modele.getValue();
    await api.ecrireFichier(c, texte);
    setFichiers((f) => ({
      ...f,
      [c]: { ...f[c], ecran: undefined, effet: undefined, cine: undefined, meca: undefined, sauve: texte, ...genreModele(c, texte) },
    }));
    setModifies((m) => {
      const n = new Set(m);
      n.delete(c);
      return n;
    });
  }

  const auMontage: OnMount = (ed) => {
    editeur.current = ed;
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const c = ref.current.actif;
      if (c) void sauver(c);
    });
    reveler();
  };

  function fermer(c: string) {
    if (modifies.has(c) && !confirm(t('« {nom} » a des modifications non enregistrées. Fermer quand même ?', { nom: nomDe(c) }))) return;
    monaco.editor.getModel(monaco.Uri.parse(uriDe(c)))?.dispose();
    setFichiers(({ [c]: _x, ...reste }) => reste);
    setModifies((m) => {
      const n = new Set(m);
      n.delete(c);
      return n;
    });
    onFermer(c);
  }

  if (!onglets.length || !actif) {
    return (
      <div className="editeur-vide">
        <ICube width={48} height={48} />
        <p>{t('Ouvre un fichier à gauche, ou demande quelque chose à Claude à droite.')}</p>
        <p className="aide">{t('Ctrl+S enregistrer · Ctrl+` terminal · Ctrl+B fermer les fichiers')}</p>
      </div>
    );
  }

  const f = fichiers[actif];
  return (
    <div className="editeur">
      <div className="onglets">
        {onglets.map((c) => (
          <div key={c} className={`onglet ${c === actif ? 'actif' : ''}`} onClick={() => onActif(c)} onAuxClick={(e) => e.button === 1 && fermer(c)} title={c}>
            {(estModele3D(c) || estAnimation(c)) && <ICube width={13} height={13} className="icone-onglet" />}
            {fichiers[c]?.ecran && <ITelephone width={13} height={13} className="icone-onglet" />}
            {fichiers[c]?.effet && <IEtincelle width={13} height={13} className="icone-onglet" />}
            {fichiers[c]?.cine && <IAppareil width={13} height={13} className="icone-onglet" />}
            {fichiers[c]?.meca && <IPersonnage width={13} height={13} className="icone-onglet" />}
            <span>{nomDe(c)}</span>
            <button
              className={`fermer-onglet ${modifies.has(c) ? 'modifie' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                fermer(c);
              }}
              title={t('Fermer')}
            >
              <IX width={12} height={12} />
            </button>
          </div>
        ))}
      </div>
      <div className="editeur-contenu">
        {(f?.ecran || f?.effet || f?.cine || f?.meca) && enTexte.has(actif) && (
          <button
            className="bouton-retour-apercu"
            title={t("Revenir à l'aperçu")}
            onClick={() =>
              setEnTexte((s) => {
                const n = new Set(s);
                n.delete(actif);
                return n;
              })
            }
          >
            {f.ecran ? (
              <ITelephone width={14} height={14} />
            ) : f.cine ? (
              <IAppareil width={14} height={14} />
            ) : f.meca ? (
              <IPersonnage width={14} height={14} />
            ) : (
              <IEtincelle width={14} height={14} />
            )}{' '}
            {t('Aperçu')}
          </button>
        )}
        {!f ? null : f.ecran && !enTexte.has(actif) && !modifies.has(actif) ? (
          <ApercuEcran key={actif} chemin={actif} projet={projet} onTexte={() => setEnTexte((s) => new Set(s).add(actif))} />
        ) : f.effet && !enTexte.has(actif) && !modifies.has(actif) ? (
          <ApercuEffet key={actif} chemin={actif} projet={projet} onTexte={() => setEnTexte((s) => new Set(s).add(actif))} />
        ) : f.cine && !enTexte.has(actif) && !modifies.has(actif) ? (
          <ApercuCinematique key={actif} chemin={actif} projet={projet} onTexte={() => setEnTexte((s) => new Set(s).add(actif))} />
        ) : f.meca && !enTexte.has(actif) && !modifies.has(actif) ? (
          <ApercuMecanique key={actif} chemin={actif} projet={projet} onTexte={() => setEnTexte((s) => new Set(s).add(actif))} />
        ) : f.animation ? (
          <ApercuAnimation key={actif} chemin={actif} />
        ) : f.modele ? (
          <Apercu3D key={actif} source={{ chemin: actif }} />
        ) : f.erreur ? (
          <div className="editeur-vide">
            <p>{f.erreur}</p>
          </div>
        ) : f.binaire ? (
          <div className="editeur-vide">
            <p>{t("Fichier binaire : il ne s'ouvre pas dans l'éditeur.")}</p>
          </div>
        ) : (
          <Editor
            path={uriDe(actif)}
            defaultValue={f.sauve}
            defaultLanguage={langage(actif)}
            theme="logiciel"
            keepCurrentModel // sinon Monaco jette le texte non enregistré quand l'éditeur se démonte (ouverture d'un autre fichier, aperçu 3D…) ; les modèles sont libérés à la fermeture de l'onglet / du projet
            onMount={auMontage}
            onChange={(v) => {
              setModifies((m) => {
                const n = new Set(m);
                if ((v ?? '') !== ref.current.fichiers[actif]?.sauve) n.add(actif);
                else n.delete(actif);
                return n;
              });
              // Sauvegarde automatique (Réglages → Éditeur) : 1 s après la dernière frappe.
              if (lirePrefs().sauvegardeAuto) {
                window.clearTimeout(minuteurAuto.current);
                const c = actif;
                minuteurAuto.current = window.setTimeout(() => void sauver(c).catch(() => {}), 1000);
              }
            }}
            options={{
              fontFamily: "'Cascadia Code', Consolas, monospace",
              fontSize: prefs.policeEditeur,
              fontLigatures: true,
              minimap: { enabled: prefs.minimap },
              wordWrap: prefs.retourLigne ? 'on' : 'off',
              smoothScrolling: true,
              scrollBeyondLastLine: false,
              tabSize: 4,
              renderWhitespace: 'selection',
              padding: { top: 10 },
            }}
          />
        )}
      </div>
    </div>
  );
}
