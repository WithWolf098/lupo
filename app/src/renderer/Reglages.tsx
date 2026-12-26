import Choix from './Choix';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  SERVICES,
  THEMES,
  type CategorieService,
  type Detections,
  type EtatDictee,
  type ModePermission,
  type Preferences,
  type Reglages as R,
  type ServeurMcp,
  type TexteTout,
} from '../shared/api';
import { sansAccents } from '../shared/texte';
import type { BilanRoutage } from '../shared/routage';
import { api, messageErreur } from './api';
import { CarteClaude, CarteNode, CarteService } from './Assistant';
import { CarteChatgpt } from './Chatgpt';
import { MODES } from './Chat';
import {
  IBoite,
  ICle,
  ICloche,
  IClavier,
  ICorbeille,
  ICrayon,
  ICube,
  IDisque,
  IDossier,
  IEcran,
  IEtincelle,
  IGlobe,
  ILoupe,
  ILoupePlus,
  IMicro,
  INote,
  IPrise,
  IReglages,
  IReglettes,
  ILecture,
  IRestaurer,
  ISon,
  IX,
} from './icones';
import { definirPrefs } from './prefs';
import { FenetreSkill } from './SkillsPerso';
import { notifierBureau } from './notifier';
import { dispositionOrigine } from './disposition';
import { t, tn } from './i18n';

const CATEGORIES: [CategorieService, string][] = [
  ['modele', 'Modèles 3D'],
  ['son', 'Sons et musiques'],
  ['image', 'Images'],
  ['recherche', 'Recherche de marché'],
  ['ia', 'Autres IA'],
];

export type PageReglages =
  | 'apparence'
  | 'espace'
  | 'dictee'
  | 'agents'
  | 'consignes'
  | 'outils'
  | 'services'
  | 'roblox'
  | 'programmes'
  | 'stockage'
  | 'application';

type Icone = (p: React.SVGProps<SVGSVGElement>) => React.ReactElement;
const GROUPES: { titre: string; pages: [PageReglages, string, Icone][] }[] = [
  {
    titre: 'Préférences',
    pages: [
      ['apparence', 'Apparence et confort', IReglettes],
      ['espace', 'Espace de travail', IEcran],
      ['dictee', 'Dictée vocale', IMicro],
    ],
  },
  {
    titre: 'Agents',
    pages: [
      ['agents', 'Connexion et agents', IEtincelle],
      ['consignes', 'Consignes et mémoire', INote],
      ['outils', 'Outils et skills', IPrise],
    ],
  },
  {
    titre: 'Connexions',
    pages: [
      ['services', 'Clés et génération', ICle],
      ['roblox', 'Roblox', ICube],
      ['programmes', 'Programmes', IBoite],
    ],
  },
  {
    titre: 'Lupo',
    pages: [
      ['stockage', 'Stockage', IDisque],
      ['application', 'Application', IReglages],
    ],
  },
];
const PAGES = GROUPES.flatMap((g) => g.pages);

/** Une ligne de réglage : (icône) titre + explication à gauche, contrôle à droite. */
function Ligne({ titre, aide, icone: I, children }: { titre: string; aide: React.ReactNode; icone?: Icone; children?: React.ReactNode }) {
  return (
    <div className="ligne-reglage">
      {I && <I className="ligne-icone" width={18} height={18} />}
      <span className="skill-texte">
        <strong>{t(titre)}</strong>
        <span className="aide">{typeof aide === 'string' ? t(aide) : aide}</span>
      </span>
      {children}
    </div>
  );
}

/** Choix automatique du modèle et de l'effort (voie rapide / agent complet) + bilan des 30 derniers jours. */
function ChoixAutomatique({ p, regler, parCle }: { p: Preferences; regler: (m: Partial<Preferences>) => void; parCle: boolean }) {
  const [bilan, setBilan] = useState<BilanRoutage | null>(null);
  useEffect(() => {
    void api
      .bilanRoutage(30)
      .then(setBilan)
      .catch(() => {});
  }, []);
  return (
    <section className="section-reglages">
      <h3>{t('Choix automatique')}</h3>
      <div className="liste-reglages">
        <Ligne
          titre="Réponses rapides et effort automatique"
          aide="Une question générale reçoit une réponse rapide d’un modèle léger, sans outils (l’agent la reçoit avec ton message suivant). Le reste part à l’agent, avec un effort adapté au message. Dans le doute : l’agent complet. Le modèle de l’agent ne change jamais (pas de cache perdu). ChatGPT : seulement l’effort."
        >
          <input type="checkbox" className="interrupteur" checked={p.routageAuto} onChange={(e) => regler({ routageAuto: e.target.checked })} />
        </Ligne>
        {p.routageAuto && (
          <Ligne titre="Modèle des réponses rapides" aide="Sonnet répond mieux ; Haiku est plus rapide et coûte moins.">
            <Choix value={p.voieLegere} onChange={(e) => regler({ voieLegere: e.target.value === 'haiku' ? 'haiku' : 'sonnet' })}>
              <option value="sonnet">Sonnet 5.6</option>
              <option value="haiku">Haiku 5.5</option>
            </Choix>
          </Ligne>
        )}
      </div>
      {bilan && bilan.total > 0 && (
        <p className="aide">
          {t('30 derniers jours : {rapides} réponses rapides, {agent} messages à l’agent ({haut} en effort élevé, {bas} en effort faible), {esc} passés à l’agent par la voie rapide, {corr} corrigés par toi.', {
            rapides: bilan.rapides,
            agent: bilan.agent,
            haut: bilan.effortHaut,
            bas: bilan.effortBas,
            esc: bilan.escalades,
            corr: bilan.corrections,
          })}
          {parCle && bilan.coutUsd > 0 ? ` ${t('Coût du choix automatique : {c} $.', { c: bilan.coutUsd.toFixed(3) })}` : ''}
        </p>
      )}
    </section>
  );
}

/** − 14 + : taille de texte. */
function Taille({ valeur, onChange }: { valeur: number; onChange: (v: number) => void }) {
  return (
    <span className="reglage-taille">
      <button className="bouton-icone" disabled={valeur <= 10} onClick={() => onChange(Math.max(10, Math.round(valeur) - 1))}>
        −
      </button>
      <span>{valeur}</span>
      <button className="bouton-icone" disabled={valeur >= 24} onClick={() => onChange(Math.min(24, Math.round(valeur) + 1))}>
        +
      </button>
    </span>
  );
}

/** Exemple de code (roblox-ts) coloré comme dans l'éditeur. [classe, texte] ; '' = texte normal. */
const EXEMPLE_CODE: [string, string][][] = [
  [['co', '// Donne des pièces au joueur qui touche la pièce d’or']],
  [
    ['kw', 'import'],
    ['', ' { Players } '],
    ['kw', 'from'],
    ['st', ' "@rbxts/services"'],
    ['de', ';'],
  ],
  [],
  [
    ['kw', 'const'],
    ['', ' RECOMPENSE '],
    ['de', '='],
    ['nb', ' 25'],
    ['de', ';'],
  ],
  [
    ['kw', 'export function'],
    ['', ' donnerPieces(joueur: Player, nombre '],
    ['de', '='],
    ['', ' RECOMPENSE) {'],
  ],
  [
    ['', '  '],
    ['kw', 'const'],
    ['', ' stats '],
    ['de', '='],
    ['', ' joueur.FindFirstChild('],
    ['st', '"leaderstats"'],
    ['', ');'],
  ],
  [
    ['', '  '],
    ['kw', 'if'],
    ['', ' (!stats) '],
    ['kw', 'return'],
    ['de', ';'],
    ['co', ' // pas encore chargé, on attendra la prochaine fois'],
  ],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: exemple de code affiché dans l'aperçu de l'éditeur
  [
    ['', '  print('],
    ['st', '`${joueur.Name} gagne ${nombre} pièces`'],
    ['', ');'],
  ],
  [['', '}']],
];

/** Aperçu à droite de la page Éditeur : suit la taille du texte, le retour à la ligne et la mini-carte. */
function ApercuEditeur({ p }: { p: Preferences }) {
  return (
    <aside className="apercu-reglages">
      <span className="apercu-titre">{t('Aperçu')}</span>
      <div className="apercu-fenetre">
        <div className="apercu-onglet">pieces.ts</div>
        <div className="apercu-corps">
          <pre className={`apercu-code ${p.retourLigne ? 'retour' : ''}`} style={{ fontSize: p.policeEditeur }}>
            {EXEMPLE_CODE.map((ligne, i) => (
              <div key={i} className="apercu-ligne">
                <span className="num">{i + 1}</span>
                <span className="contenu">
                  {ligne.length
                    ? ligne.map(([c, x], j) => (
                        <span key={j} className={c}>
                          {x}
                        </span>
                      ))
                    : ' '}
                </span>
              </div>
            ))}
          </pre>
          {p.minimap && (
            <div className="apercu-minimap" aria-hidden>
              {EXEMPLE_CODE.map((ligne, i) => (
                <div key={i} className="mm-ligne">
                  {ligne.map(([c, x], j) => (
                    <span key={j} className={c} style={{ width: x.length * 1.4 }} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="apercu-fenetre">
        <div className="apercu-onglet">Terminal</div>
        <pre className="apercu-terminal" style={{ fontSize: p.policeTerminal }}>
          <span className="invite">PS D:\MonJeu&gt;</span> npm run build{'\n'}
          <span className="ok">✓</span> {t('Compilé en 1,2 s')}
        </pre>
      </div>
    </aside>
  );
}

/** Consignes ajoutées à tous les nouveaux agents. */
function Consignes({ valeur, onEnregistrer }: { valeur: string; onEnregistrer: (v: string) => void }) {
  const [texte, setTexte] = useState(valeur);
  useEffect(() => setTexte(valeur), [valeur]);
  const change = texte !== valeur;
  return (
    <section className="section-reglages">
      <h3>{t('Consignes pour tous les agents')}</h3>
      <div className="rg-bloc">
        <textarea
          className="consignes"
          rows={4}
          maxLength={4000}
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          placeholder={t('Ex. : explique-moi chaque changement simplement · mets des commentaires en français · demande avant d’ajouter un gros système')}
        />
        <div className="ligne">
          <span className="aide">{t('Lues par chaque nouvel agent, dans tous les projets.')}</span>
          <span className="pousse" />
          {change && (
            <button className="bouton" onClick={() => setTexte(valeur)}>
              {t('Annuler')}
            </button>
          )}
          <button className="bouton principal" disabled={!change} onClick={() => onEnregistrer(texte)}>
            {t('Enregistrer')}
          </button>
        </div>
      </div>
    </section>
  );
}

/** Mémoire des agents pour tous les projets (« souviens-toi que… ») : voir, ajouter, effacer. */
function Memoire() {
  const [liste, setListe] = useState<string[] | null>(null);
  const [nouveau, setNouveau] = useState('');
  useEffect(() => {
    void api
      .memoireGlobale()
      .then(setListe)
      .catch(() => setListe([]));
  }, []);
  const ecrire = (l: string[]) => void api.ecrireMemoireGlobale(l).then(setListe);
  function ajouter() {
    if (!nouveau.trim() || !liste) return;
    ecrire([...liste, nouveau.trim()]);
    setNouveau('');
  }
  return (
    <section className="section-reglages">
      <h3>
        {t('Mémoire des agents')} {liste && <span className="compte-skills">{tn(liste.length, '{n} souvenir', '{n} souvenirs')}</span>}
      </h3>
      <div className="rg-bloc">
        {liste && liste.length > 0 && (
          <ul className="liste-memoire">
            {liste.map((s, i) => (
              <li key={`${i}-${s}`}>
                <span>{s}</span>
                <button className="bouton-icone" title={t('Oublier')} aria-label={t('Oublier')} onClick={() => ecrire(liste.filter((_, j) => j !== i))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="ligne">
          <input
            value={nouveau}
            maxLength={400}
            placeholder={t('Ex. : explique toujours le code comme à un débutant')}
            onChange={(e) => setNouveau(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ajouter()}
          />
          <button className="bouton" disabled={!nouveau.trim()} onClick={ajouter}>
            {t('Ajouter')}
          </button>
        </div>
        <p className="aide">
          {t(
            'Dis à un agent « souviens-toi que… » : il l’enregistre. Ici, ce qui vaut dans tous tes projets ; ce qui vaut pour un seul jeu est dans sa note « Mémoire des agents » (panneau Notes). Lu par chaque nouvel agent.',
          )}
        </p>
      </div>
    </section>
  );
}

/** Textes tout prêts : bouton bulle du chat et menu Ctrl+K. */
function TextesTout({ liste, onChange }: { liste: TexteTout[]; onChange: (l: TexteTout[]) => void }) {
  const [edition, setEdition] = useState<TexteTout | null>(null);
  const enregistrer = () => {
    if (!edition || !edition.texte.trim()) return;
    const e = { ...edition, titre: edition.titre.trim() || edition.texte.trim().slice(0, 40) };
    onChange(liste.some((x) => x.id === e.id) ? liste.map((x) => (x.id === e.id ? e : x)) : [...liste, e]);
    setEdition(null);
  };
  return (
    <section className="section-reglages">
      <h3>
        {t('Textes tout prêts')} <span className="compte-skills">{liste.length}</span>
      </h3>
      <div className="rg-bloc">
        <ul className="liste-memoire liste-textes">
          {liste.map((x) => (
            <li key={x.id}>
              <span>
                <strong>{x.titre}</strong> <span className="aide">{x.texte.replace(/\s+/g, ' ').slice(0, 110)}</span>
              </span>
              <button className="bouton-icone" title={t('Modifier')} onClick={() => setEdition(x)}>
                ✎
              </button>
              <button className="bouton-icone" title={t('Supprimer')} aria-label={t('Supprimer')} onClick={() => onChange(liste.filter((y) => y.id !== x.id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
        {edition ? (
          <div className="saisie-groupe">
            <input
              placeholder={t('Titre (ex. Vérifie avec un playtest)')}
              maxLength={80}
              value={edition.titre}
              onChange={(e) => setEdition({ ...edition, titre: e.target.value })}
            />
            <textarea
              className="consignes"
              rows={3}
              maxLength={8000}
              autoFocus
              placeholder={t('Le texte inséré dans le message')}
              value={edition.texte}
              onChange={(e) => setEdition({ ...edition, texte: e.target.value })}
            />
            <div className="ligne">
              <span className="pousse" />
              <button className="bouton" onClick={() => setEdition(null)}>
                {t('Annuler')}
              </button>
              <button className="bouton principal" disabled={!edition.texte.trim()} onClick={enregistrer}>
                {t('Enregistrer')}
              </button>
            </div>
          </div>
        ) : (
          <div className="ligne">
            <button className="bouton" onClick={() => setEdition({ id: `texte-${Date.now().toString(36)}`, titre: '', texte: '' })}>
              {t('Ajouter un texte…')}
            </button>
          </div>
        )}
        <p className="aide">{t('Des phrases que tu envoies souvent : bouton bulle à côté du trombone dans le chat, ou Ctrl+K puis « Insérer ».')}</p>
      </div>
    </section>
  );
}

/** Dictée vocale : moteur et installation du moteur local. */
function ReglageDictee({ p, r, regler }: { p: Preferences; r: R; regler: (m: Partial<Preferences>) => void }) {
  const [etat, setEtat] = useState<EtatDictee | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    void api.etatDictee().then(setEtat);
    return api.surEtatDictee(setEtat);
  }, []);
  const cle = (id: 'openai' | 'elevenlabs') => !!(r.services[id]?.actif && r.services[id]?.cleDefinie);
  const installe = !!etat?.programme && !!etat.modeles[p.dictee.modele];
  return (
    <section className="section-reglages">
      <h3>{t('Dictée vocale')}</h3>
      <div className="rg-bloc">
        <div className="liste-reglages">
          <Ligne
            titre="Moteur"
            aide="Sur ce PC : gratuit, illimité, marche sans Internet. OpenAI et ElevenLabs : un peu plus précis, payants (ta clé), l’enregistrement part sur Internet."
          >
            <Choix value={p.dictee.moteur} onChange={(e) => regler({ dictee: { ...p.dictee, moteur: e.target.value as Preferences['dictee']['moteur'] } })}>
              <option value="local">{t('Sur ce PC (Whisper)')}</option>
              <option value="openai" disabled={!cle('openai')}>
                OpenAI{cle('openai') ? '' : ` (${t('clé manquante')})`}
              </option>
              <option value="elevenlabs" disabled={!cle('elevenlabs')}>
                ElevenLabs{cle('elevenlabs') ? '' : ` (${t('clé manquante')})`}
              </option>
            </Choix>
          </Ligne>
          {p.dictee.moteur === 'local' && (
            <Ligne titre="Qualité" aide="Rapide : 150 Mo, bien pour des phrases courtes. Précise : 470 Mo, comprend mieux, un peu plus lente.">
              <Choix value={p.dictee.modele} onChange={(e) => regler({ dictee: { ...p.dictee, modele: e.target.value === 'small' ? 'small' : 'base' } })}>
                <option value="base">{t('Rapide')}</option>
                <option value="small">{t('Précise')}</option>
              </Choix>
            </Ligne>
          )}
        </div>
        {p.dictee.moteur === 'local' && etat && (
          <div className="ligne">
            {etat.telechargement ? (
              <>
                <span className="aide">
                  {t(etat.telechargement.texte)} {etat.telechargement.pourcent} %
                </span>
                <div className="maj-barre petite">
                  <div className="maj-rempli" style={{ width: `${etat.telechargement.pourcent}%` }} />
                </div>
              </>
            ) : installe ? (
              <span className="pastille-etat travail">
                <span className="point" />
                {t('Prête')}
              </span>
            ) : (
              <button
                className="bouton"
                onClick={() => {
                  setErreur('');
                  void api.installerDictee(p.dictee.modele).catch((e) => setErreur(messageErreur(e)));
                }}
              >
                {t('Télécharger le moteur de voix')}
              </button>
            )}
          </div>
        )}
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <p className="aide">
          {t(
            'Bouton micro dans le chat, ou Ctrl+Maj+Espace : parle, puis reclique pour finir. Le texte s’ajoute au message, tu peux le corriger avant d’envoyer.',
          )}
        </p>
      </div>
    </section>
  );
}

/** Lit une configuration MCP collée (format Claude Desktop / Claude Code / VS Code). */
function lireConfigMcp(texte: string): ServeurMcp[] {
  let j: unknown;
  try {
    j = JSON.parse(texte);
  } catch {
    // « "nom": { … } » sans accolades autour
    j = JSON.parse(`{${texte.trim().replace(/,$/, '')}}`);
  }
  const o = j as Record<string, unknown>;
  const table = (o.mcpServers ?? o.servers ?? (o.command || o.url ? { serveur: o } : o)) as Record<string, Record<string, unknown>>;
  return Object.entries(table).map(([nom, s], i) => {
    const url = typeof s.url === 'string' ? s.url : typeof s.serverUrl === 'string' ? s.serverUrl : undefined;
    return {
      id: `mcp-${Date.now().toString(36)}-${i}`,
      nom,
      actif: true,
      type: url ? 'web' : 'commande',
      ...(url
        ? { url, entetes: s.headers as Record<string, string> | undefined }
        : { commande: String(s.command ?? ''), args: Array.isArray(s.args) ? s.args.map(String) : [], env: s.env as Record<string, string> | undefined }),
    } as ServeurMcp;
  });
}

/** Outils ajoutés pour les agents : serveurs MCP. */
function ServeursMcp({ liste, onChange }: { liste: ServeurMcp[]; onChange: (l: ServeurMcp[]) => void }) {
  const [ajout, setAjout] = useState<'' | 'simple' | 'json'>('');
  const [nom, setNom] = useState('');
  const [type, setType] = useState<'commande' | 'web'>('commande');
  const [ligne, setLigne] = useState('');
  const [json, setJson] = useState('');
  const [erreur, setErreur] = useState('');

  function ajouterSimple() {
    setErreur('');
    if (type === 'web') {
      if (!/^https?:\/\//i.test(ligne.trim())) return setErreur(t('L’adresse doit commencer par https://'));
      onChange([...liste, { id: `mcp-${Date.now().toString(36)}`, nom: nom.trim(), actif: true, type: 'web', url: ligne.trim() }]);
    } else {
      // « npx -y @truc/serveur --option "avec espace" » → commande + arguments
      const morceaux = [...ligne.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
      if (!morceaux.length) return setErreur(t('Écris la commande qui lance le serveur.'));
      onChange([
        ...liste,
        { id: `mcp-${Date.now().toString(36)}`, nom: nom.trim(), actif: true, type: 'commande', commande: morceaux[0], args: morceaux.slice(1) },
      ]);
    }
    setAjout('');
    setNom('');
    setLigne('');
  }

  function ajouterJson() {
    setErreur('');
    try {
      const l = lireConfigMcp(json);
      if (!l.length) throw new Error();
      onChange([...liste, ...l]);
      setAjout('');
      setJson('');
    } catch {
      setErreur(t('Configuration illisible : colle le bloc JSON donné par la documentation du serveur (avec « mcpServers » ou « command »).'));
    }
  }

  return (
    <section className="section-reglages">
      <h3>
        {t('Outils ajoutés (serveurs MCP)')}{' '}
        <span className="compte-skills">
          {liste.filter((s) => s.actif).length}/{liste.length}
        </span>
      </h3>
      <div className="rg-bloc">
        {liste.length > 0 && (
          <div className="liste-skills">
            {liste.map((s) => (
              <label key={s.id} className={`skill ${s.actif ? 'actif' : ''}`}>
                <span className="skill-texte">
                  <strong>{s.nom}</strong>
                  <span className="aide mono">{s.type === 'web' ? s.url : [s.commande, ...(s.args ?? [])].join(' ')}</span>
                </span>
                <button
                  className="bouton-icone"
                  title={t('Retirer')}
                  aria-label={t('Retirer')}
                  onClick={(e) => {
                    e.preventDefault();
                    onChange(liste.filter((x) => x.id !== s.id));
                  }}
                >
                  ×
                </button>
                <input
                  type="checkbox"
                  className="interrupteur"
                  checked={s.actif}
                  onChange={(e) => onChange(liste.map((x) => (x.id === s.id ? { ...x, actif: e.target.checked } : x)))}
                />
              </label>
            ))}
          </div>
        )}
        {ajout === 'simple' ? (
          <div className="saisie-groupe">
            <div className="ligne">
              <input
                placeholder={t('Nom (ex. blender, github)')}
                maxLength={40}
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                style={{ maxWidth: 200 }}
              />
              <Choix value={type} onChange={(e) => setType(e.target.value as 'commande' | 'web')}>
                <option value="commande">{t('Programme sur ce PC')}</option>
                <option value="web">{t('Adresse web')}</option>
              </Choix>
            </div>
            <input
              className="mono"
              placeholder={type === 'web' ? 'https://exemple.com/mcp' : 'npx -y @modelcontextprotocol/server-memory'}
              value={ligne}
              onChange={(e) => setLigne(e.target.value)}
            />
            <div className="ligne">
              <span className="pousse" />
              <button className="bouton" onClick={() => setAjout('')}>
                {t('Annuler')}
              </button>
              <button className="bouton principal" disabled={!nom.trim() || !ligne.trim()} onClick={ajouterSimple}>
                {t('Ajouter')}
              </button>
            </div>
          </div>
        ) : ajout === 'json' ? (
          <div className="saisie-groupe">
            <textarea
              className="consignes mono"
              rows={6}
              autoFocus
              placeholder={'{\n  "mcpServers": {\n    "blender": { "command": "uvx", "args": ["blender-mcp"] }\n  }\n}'}
              value={json}
              onChange={(e) => setJson(e.target.value)}
            />
            <div className="ligne">
              <span className="pousse" />
              <button className="bouton" onClick={() => setAjout('')}>
                {t('Annuler')}
              </button>
              <button className="bouton principal" disabled={!json.trim()} onClick={ajouterJson}>
                {t('Ajouter')}
              </button>
            </div>
          </div>
        ) : (
          <div className="ligne">
            <button
              className="bouton"
              onClick={() => {
                setAjout('simple');
                setErreur('');
              }}
            >
              {t('Ajouter un outil…')}
            </button>
            <button
              className="bouton"
              onClick={() => {
                setAjout('json');
                setErreur('');
              }}
            >
              {t('Coller une configuration JSON…')}
            </button>
          </div>
        )}
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <p className="aide">
          {t(
            'Un serveur MCP donne de nouveaux outils aux agents (Blender, GitHub, Notion, recherche web…). Il en existe des milliers : leur documentation donne la commande ou le bloc JSON à coller ici. Chaque outil demande ton accord avant de servir. N’ajoute que des serveurs de confiance : ce sont des programmes qui tournent sur ton PC. Valable pour les nouveaux agents.',
          )}
        </p>
      </div>
    </section>
  );
}

/** Envoi des modèles pour un groupe Roblox : il faut une clé créée dans le groupe. */
function GroupeRoblox({ r, onChange }: { r: R; onChange: (r: R) => void }) {
  const [edition, setEdition] = useState(false);
  const [id, setId] = useState('');
  const [cle, setCle] = useState('');
  const [etat, setEtat] = useState<{ t: 'cours' | 'erreur'; m: string } | null>(null);
  const g = r.robloxGroupe;

  async function enregistrer() {
    setEtat({ t: 'cours', m: t('Vérification de la clé…') });
    try {
      onChange(await api.reglerGroupeRoblox({ id, cle }));
      setEdition(false);
      setCle('');
      setEtat(null);
    } catch (e) {
      setEtat({ t: 'erreur', m: messageErreur(e) });
    }
  }

  return (
    <section className="section-reglages">
      <h3>{t('Roblox : envoi pour un groupe')}</h3>
      <div className="rg-bloc">
        {g && !edition ? (
          <div className="ligne">
            <input readOnly value={`${g.nom ?? t('Groupe')} (id ${g.id})`} />
            <button
              className="bouton"
              onClick={() => {
                setId(g.id);
                setEdition(true);
              }}
            >
              {t('Changer…')}
            </button>
            <button className="bouton" onClick={() => void api.reglerGroupeRoblox(null).then(onChange)}>
              {t('Retirer')}
            </button>
          </div>
        ) : edition ? (
          <div className="saisie-groupe">
            <input placeholder={t('ID du groupe (ou l’adresse de sa page)')} value={id} onChange={(e) => setId(e.target.value)} />
            <input type="password" placeholder={t('Clé API créée dans le groupe')} value={cle} onChange={(e) => setCle(e.target.value)} />
            <div className="ligne">
              <button className="bouton principal" disabled={!id.trim() || !cle.trim() || etat?.t === 'cours'} onClick={() => void enregistrer()}>
                {t('Vérifier et enregistrer')}
              </button>
              <button
                className="bouton"
                onClick={() => {
                  setEdition(false);
                  setEtat(null);
                }}
              >
                {t('Annuler')}
              </button>
            </div>
            {etat && <p className={`etat-test ${etat.t === 'erreur' ? 'echec' : ''}`}>{etat.m}</p>}
          </div>
        ) : (
          <div className="ligne">
            <button className="bouton" onClick={() => setEdition(true)}>
              {t('Ajouter un groupe…')}
            </button>
          </div>
        )}
        <p className="aide">
          {t(
            'Pour envoyer tes modèles au nom d’un groupe. Roblox demande une clé créée dans le groupe : create.roblox.com → choisis le groupe en haut → Clés API, permission « Assets » (lecture + écriture). Dans l’aperçu 3D, le bouton nuage propose alors « Mon compte » ou le groupe.',
          )}
        </p>
      </div>
    </section>
  );
}

/** Skills de Lupo : un onglet par IA, un interrupteur par skill (choix séparés). */
function Skills({ r, onChange }: { r: R; onChange: (r: R) => void }) {
  const [ia, setIa] = useState<'claude' | 'chatgpt'>('claude');
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  useEffect(() => api.surSkills(() => void api.lireReglages().then(onChange)), [onChange]);
  if (!r.skills.length) return null;
  const gpt = ia === 'chatgpt';
  const liste = gpt ? r.skills.filter((s) => s.chatgpt !== undefined) : r.skills;
  const estActif = (s: R['skills'][number]) => (gpt ? !!s.chatgpt : s.actif);
  return (
    <section className={`section-reglages ${gpt ? 'ia-chatgpt' : ''}`}>
      <h3>
        {t('Skills des agents')} <span className="compte-skills">{t('{a}/{n} actifs', { a: liste.filter(estActif).length, n: liste.length })}</span>
      </h3>
      <div className="rg-segments skills-onglets" role="tablist">
        <button role="tab" aria-selected={!gpt} className={gpt ? '' : 'actif'} onClick={() => setIa('claude')}>
          Claude
        </button>
        <button role="tab" aria-selected={gpt} className={gpt ? 'actif' : ''} onClick={() => setIa('chatgpt')}>
          ChatGPT
        </button>
      </div>
      <div className="rg-bloc">
        <div className="liste-skills">
          {liste.map((s) => (
            <label key={s.id} className={`skill ${estActif(s) ? 'actif' : ''}`} onMouseLeave={() => aSupprimer === s.id && setASupprimer(null)}>
              <span className="skill-texte">
                <strong>
                  {s.titre}
                  {s.perso && (
                    <span className="badge-perso" title={t('Écrit pour toi depuis une recette (Assets → Recettes). Reste sur ce PC.')}>
                      {t('perso')}
                    </span>
                  )}
                </strong>
                <span className="aide">{s.resume}</span>
              </span>
              {s.perso && (
                <span className="skill-actions">
                  <button
                    className="bouton"
                    onClick={(e) => {
                      e.preventDefault();
                      setOuvert(s.id);
                    }}
                    title={t('Relire ou modifier le skill')}
                    aria-label={t('Modifier')}
                  >
                    <ICrayon width={11} height={11} />
                  </button>
                  <button
                    className={`bouton ${aSupprimer === s.id ? 'danger' : ''}`}
                    onClick={(e) => {
                      e.preventDefault();
                      if (aSupprimer !== s.id) return setASupprimer(s.id);
                      setASupprimer(null);
                      void api.supprimerSkillPerso(s.id).then(onChange);
                    }}
                    title={t('Supprime le skill (la recette reste)')}
                    aria-label={t('Supprimer')}
                  >
                    <ICorbeille width={11} height={11} /> {aSupprimer === s.id && t('Confirmer')}
                  </button>
                </span>
              )}
              <input type="checkbox" className="interrupteur" checked={estActif(s)} onChange={(e) => void api.reglerSkill(s.id, e.target.checked, gpt ? 'chatgpt' : undefined).then(onChange)} />
            </label>
          ))}
        </div>
        <p className="aide">
          {gpt ? (
            t('Les fiches que ChatGPT lit avant de donner son avis. Celles pour coder ou fabriquer restent à Claude.')
          ) : (
            <>
              {t('Des fiches de savoir-faire que les agents lisent quand le sujet arrive. Les changements valent pour les nouveaux agents.')}{' '}
              {t('Les skills « perso » viennent de tes recettes (Assets → Recettes → En faire un skill).')}
            </>
          )}
        </p>
      </div>
      {ouvert && <FenetreSkill skill={ouvert} onFermer={() => setOuvert(null)} />}
    </section>
  );
}

/** Minuscules sans accents. */
const plier = (s: string) => sansAccents(s).toLowerCase();

interface Resultat {
  page: PageReglages;
  titre: string;
  aide: string;
  el: HTMLElement;
}

export function Reglages({
  pageDepart = 'apparence',
  onFermer,
  onRelancerAssistant,
  onRaccourcis,
}: {
  pageDepart?: PageReglages;
  onFermer: () => void;
  onRelancerAssistant: () => void;
  onRaccourcis: () => void;
}) {
  const [r, setR] = useState<R | null>(null);
  const [det, setDet] = useState<Detections | null>(null);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState<PageReglages>(pageDepart);
  const [requete, setRequete] = useState('');
  const [resultats, setResultats] = useState<Resultat[]>([]);
  const pagesRef = useRef<Partial<Record<PageReglages, HTMLDivElement | null>>>({});
  const [eclaire, setEclaire] = useState<HTMLElement | null>(null);

  useEffect(() => {
    void api.lireReglages().then(setR);
    void api.detecter().then(setDet);
  }, []);
  useEffect(() => {
    if (r) definirPrefs(r.prefs);
  }, [r]); // éditeur, terminal et agents suivent tout de suite
  useEffect(() => {
    const echap = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (requete) setRequete('');
      else onFermer();
    };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [requete, onFermer]);

  // Recherche : toutes les pages sont dans la page (cachées) ; on cherche dans leurs lignes, titres et cartes.
  useLayoutEffect(() => {
    const mots = plier(requete).split(/\s+/).filter(Boolean);
    if (!mots.length) return setResultats([]);
    const l: Resultat[] = [];
    for (const [id] of PAGES) {
      const racine = pagesRef.current[id];
      if (!racine) continue;
      for (const el of racine.querySelectorAll<HTMLElement>('.ligne-reglage, h3, .carte-service, .skill, .theme-carte')) {
        const texte = plier(el.textContent ?? '');
        if (!mots.every((m) => texte.includes(m))) continue;
        const titre =
          (el.matches('h3') ? el.childNodes[0]?.textContent : el.querySelector('strong, h4, .carte-service-tete, .theme-nom')?.textContent) ??
          el.textContent ??
          '';
        const aide = el.matches('h3') ? '' : (el.querySelector('.aide')?.textContent ?? '');
        l.push({ page: id, titre: titre.trim().slice(0, 80), aide: aide.trim().slice(0, 120), el });
      }
    }
    setResultats(l.slice(0, 40));
  }, [requete, r, det, page]);

  useEffect(() => {
    if (!eclaire) return;
    eclaire.scrollIntoView({ block: 'center', behavior: 'smooth' });
    eclaire.classList.add('reglage-eclaire');
    const t2 = setTimeout(() => eclaire.classList.remove('reglage-eclaire'), 1600);
    return () => clearTimeout(t2);
  }, [eclaire]);

  async function changerDossier() {
    const d = await api.choisirDossier(r?.racine);
    if (!d) return;
    try {
      setR(await api.changerRacine(d));
      setMessage(t('Dossier de stockage changé.'));
    } catch (e) {
      setMessage(messageErreur(e));
    }
  }

  async function changerBlender(mode: 'choisir' | 'auto') {
    try {
      setR(await api.reglerBlender(mode));
      setDet(await api.detecter());
      setMessage('');
    } catch (e) {
      setMessage(messageErreur(e));
    }
  }

  /** Nouveau son : on le fait entendre tout de suite avec une notification d'essai. */
  async function changerSon(mode: 'choisir' | 'base') {
    try {
      const avant = r?.sonNotification;
      const n = await api.changerSonNotification(mode);
      setR(n);
      setMessage('');
      if (n.sonNotification !== avant) void notifierBureau(t('Essai'), n.sonNotification ? t('Ton nouveau son.') : t('Le son de base est revenu.'));
    } catch (e) {
      setMessage(messageErreur(e));
    }
  }

  if (!r) return null;
  const p = r.prefs;
  const regler = (m: Partial<Preferences>) =>
    void api
      .reglerPrefs(m)
      .then(setR)
      .catch((e) => setMessage(messageErreur(e)));

  const pastille = (ok: boolean, oui: string, non: string) =>
    ok ? (
      <span className="pastille-etat travail">
        <span className="point" />
        {t(oui)}
      </span>
    ) : (
      <span className="pastille-etat attente">{t(non)}</span>
    );

  const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

  const pages: Record<PageReglages, React.ReactNode> = {
    apparence: (
      <>
        <section className="section-reglages">
          <h3>{t('Thème')}</h3>
          <div className="rg-bloc">
            <div className="grille-themes">
              {THEMES.map((th) => (
                <button key={th.id} className={`theme-carte ${p.theme === th.id ? 'actif' : ''}`} onClick={() => regler({ theme: th.id })}>
                  <span className="theme-apercu" style={{ '--f': th.couleurs[0], '--p': th.couleurs[1], '--a': th.couleurs[2] } as React.CSSProperties}>
                    <span className="ta-cote" />
                    <span className="ta-corps">
                      <i />
                      <i />
                      <b />
                    </span>
                  </span>
                  <span className="theme-nom">{t(th.nom)}</span>
                  <span className="aide">{t(th.aide)}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="section-reglages">
          <h3>{t('Langue')}</h3>
          <div className="rg-bloc">
            <div className="rg-options">
              {(
                [
                  ['fr', 'Français'],
                  ['en', 'English'],
                ] as const
              ).map(([id, nom]) => (
                <button key={id} className={`rg-option ${p.langue === id ? 'actif' : ''}`} onClick={() => regler({ langue: id })}>
                  <IGlobe width={18} height={18} />
                  {nom}
                </button>
              ))}
            </div>
            <p className="aide">{t('Langue de l’interface et des réponses des agents (pour les nouveaux agents).')}</p>
          </div>
        </section>

        <section className="section-reglages">
          <h3>{t('Confort')}</h3>
          <div className="liste-reglages">
            <Ligne icone={ILoupePlus} titre="Taille de l’interface" aide="Agrandit ou réduit tout Lupo.">
              <span className="rg-segments">
                {ZOOMS.map((z) => (
                  <button key={z} className={p.zoom === z ? 'actif' : ''} onClick={() => regler({ zoom: z })}>
                    {Math.round(z * 100)} %
                  </button>
                ))}
              </span>
            </Ligne>
            <Ligne
              icone={ICloche}
              titre="Me prévenir sur mon bureau"
              aide="Notification Lupo quand un agent a fini ou attend ta réponse, si Lupo est en arrière-plan."
            >
              <input type="checkbox" className="interrupteur" checked={p.notifications} onChange={(e) => regler({ notifications: e.target.checked })} />
            </Ligne>
            <Ligne icone={ICloche} titre="Afficher Lupo sur Discord" aide="Ton profil Discord montre « Joue à Lupo » (Discord doit être ouvert sur ce PC).">
              <input type="checkbox" className="interrupteur" checked={p.discord} onChange={(e) => regler({ discord: e.target.checked })} />
            </Ligne>
            <Ligne
              icone={ISon}
              titre="Son des notifications"
              aide={r.sonNotification ? <span title={r.sonNotification}>{t('Ton son : {nom}', { nom: r.sonNotification })}</span> : 'Le son de base de Lupo.'}
            >
              <button className="bouton" onClick={() => void notifierBureau(t('Essai'), t('Voici une notification Lupo.'))}>
                <ILecture width={13} height={13} /> {t('Essayer')}
              </button>
              <button className="bouton" onClick={() => void changerSon('choisir')}>
                <IDossier width={15} height={15} /> {t('Changer…')}
              </button>
              {r.sonNotification && (
                <button className="bouton" onClick={() => void changerSon('base')}>
                  <IRestaurer width={15} height={15} /> {t('Son de base')}
                </button>
              )}
            </Ligne>
            <Ligne icone={ISon} titre="Volume des notifications" aide="0 % = muet. Le son d’essai utilise ce volume.">
              <div className="modele-curseur">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(p.volumeNotification * 100)}
                  style={{ ['--pc' as string]: `${Math.round(p.volumeNotification * 100)}%` }}
                  onChange={(e) => regler({ volumeNotification: Number(e.target.value) / 100 })}
                />
                <span className="modele-valeur">{Math.round(p.volumeNotification * 100)} %</span>
              </div>
            </Ligne>
          </div>
        </section>
      </>
    ),
    espace: (
      <div className="page-avec-apercu">
        <div className="reglages-colonne">
          <section className="section-reglages">
            <h3>{t('Éditeur de code')}</h3>
            <div className="liste-reglages">
              <Ligne titre="Taille du texte" aide="Dans l’éditeur de code.">
                <Taille valeur={p.policeEditeur} onChange={(policeEditeur) => regler({ policeEditeur })} />
              </Ligne>
              <Ligne titre="Retour à la ligne" aide="Les lignes trop longues passent à la ligne au lieu de dépasser.">
                <input type="checkbox" className="interrupteur" checked={p.retourLigne} onChange={(e) => regler({ retourLigne: e.target.checked })} />
              </Ligne>
              <Ligne titre="Mini-carte" aide="Vue réduite du fichier à droite, pour s’y déplacer vite.">
                <input type="checkbox" className="interrupteur" checked={p.minimap} onChange={(e) => regler({ minimap: e.target.checked })} />
              </Ligne>
              <Ligne titre="Enregistrement automatique" aide="Enregistre le fichier une seconde après ta dernière frappe (sinon Ctrl+S).">
                <input type="checkbox" className="interrupteur" checked={p.sauvegardeAuto} onChange={(e) => regler({ sauvegardeAuto: e.target.checked })} />
              </Ligne>
            </div>
          </section>

          <section className="section-reglages">
            <h3>{t('Terminal')}</h3>
            <div className="liste-reglages">
              <Ligne titre="Taille du texte" aide="Dans les terminaux du bas.">
                <Taille valeur={p.policeTerminal} onChange={(policeTerminal) => regler({ policeTerminal })} />
              </Ligne>
            </div>
          </section>

          <section className="section-reglages">
            <h3>{t('Fenêtre')}</h3>
            <div className="liste-reglages">
              <Ligne
                icone={IRestaurer}
                titre="Disposition des panneaux"
                aide="Tailles, panneaux ouverts et boutons des barres. Clic droit sur une barre pour la personnaliser."
              >
                <button className="bouton" onClick={() => regler({ disposition: dispositionOrigine() })}>
                  {t('Réinitialiser')}
                </button>
              </Ligne>
              <Ligne icone={IClavier} titre="Raccourcis clavier" aide="Ctrl+K pour tout trouver, Ctrl+P pour un fichier, Ctrl+/ pour la liste complète.">
                <button className="bouton" onClick={onRaccourcis}>
                  {t('Voir la liste')}
                </button>
              </Ligne>
            </div>
          </section>
        </div>
        <ApercuEditeur p={p} />
      </div>
    ),
    dictee: <ReglageDictee p={p} r={r} regler={regler} />,
    agents: (
      <>
        <section className="section-reglages">
          <h3>{t('Connexion à Claude')}</h3>
          <div className="rg-pile">
            <CarteClaude reglages={r} det={det} onChange={setR} onDetections={setDet} />
            <CarteNode det={det} onDetections={setDet} />
          </div>
          <p className="aide">{t('Changer la connexion termine les conversations en cours.')}</p>
        </section>

        <section className="section-reglages">
          <h3>ChatGPT</h3>
          <CarteChatgpt />
        </section>

        <section className="section-reglages">
          <h3>{t('Nouveaux agents')}</h3>
          <div className="liste-reglages">
            <Ligne titre="Autorisations au départ" aide={MODES.find((m) => m.id === p.modeDefaut)?.aide ?? ''}>
              <Choix value={p.modeDefaut} onChange={(e) => regler({ modeDefaut: e.target.value as ModePermission })}>
                {MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {t(m.nom)}
                  </option>
                ))}
              </Choix>
            </Ligne>
            <Ligne
              titre="Nettoyage des vieilles conversations"
              aide="Efface les conversations sans activité depuis ce temps, à l’ouverture du projet. Celles des agents ouverts sont toujours gardées."
            >
              <Choix value={String(p.nettoyageJours)} onChange={(e) => regler({ nettoyageJours: Number(e.target.value) })}>
                <option value="0">{t('Jamais')}</option>
                <option value="7">{t('Après 7 jours')}</option>
                <option value="30">{t('Après 30 jours')}</option>
                <option value="90">{t('Après 3 mois')}</option>
                <option value="180">{t('Après 6 mois')}</option>
                <option value="365">{t('Après 1 an')}</option>
              </Choix>
            </Ligne>
          </div>
        </section>

        <ChoixAutomatique p={p} regler={regler} parCle={r.auth === 'cle'} />
      </>
    ),
    consignes: (
      <>
        <Consignes valeur={p.instructions} onEnregistrer={(instructions) => regler({ instructions })} />
        <Memoire />
        <TextesTout liste={p.textes} onChange={(textes) => regler({ textes })} />
      </>
    ),
    outils: (
      <>
        <ServeursMcp liste={p.serveursMcp} onChange={(serveursMcp) => regler({ serveursMcp })} />
        <Skills r={r} onChange={setR} />
      </>
    ),
    services: (
      <>
        {CATEGORIES.map(([c, titre]) => (
          <section key={c} className="section-reglages">
            <h3>{t(titre)}</h3>
            <div className="grille-services">
              {SERVICES.filter((s) => s.categorie === c).map((s) => (
                <CarteService key={s.id} s={s} reglages={r} det={det} onChange={setR} onDetections={setDet} />
              ))}
            </div>
          </section>
        ))}
        <section className="section-reglages">
          <h3>{t('Images, 3D et sons')}</h3>
          <div className="liste-reglages">
            <Ligne
              titre="Améliorer les prompts"
              aide="Avant l’envoi à ChatGPT, OpenAI, Gemini, Meshy ou ElevenLabs, Lupo réécrit la demande (anglais, direction artistique du jeu, cadrage). Le prompt envoyé est visible dans l’onglet Assets."
            >
              <input type="checkbox" className="interrupteur" checked={p.ameliorerPrompts} onChange={(e) => regler({ ameliorerPrompts: e.target.checked })} />
            </Ligne>
          </div>
        </section>
      </>
    ),
    roblox: (
      <>
        <section className="section-reglages">
          <h3>{t('Roblox Studio')}</h3>
          <div className="liste-reglages">
            <Ligne icone={ICube} titre="Roblox Studio" aide="Les agents voient ta place quand Studio est ouvert (plugin Lupo).">
              {pastille(!!det?.studio, 'Installé', 'Introuvable')}
            </Ligne>
          </div>
        </section>
        <GroupeRoblox r={r} onChange={setR} />
      </>
    ),
    programmes: (
      <>
        <section className="section-reglages">
          <h3>{t('Blender')}</h3>
          <div className="liste-reglages">
            <Ligne
              icone={IBoite}
              titre="Blender"
              aide={
                <>
                  <span className="mono rg-chemin" title={det?.blender}>
                    {det ? (det.blender ?? t('Introuvable sur ce PC')) : t('Recherche…')}
                  </span>
                  {r.blenderManuel
                    ? det?.blender === r.blenderManuel
                      ? t('Choisi à la main.')
                      : t('Le fichier choisi n’existe plus : détection automatique en attendant.')
                    : t('Trouvé automatiquement. Si tu as plusieurs Blender, ou un Blender portable, choisis son blender.exe.')}{' '}
                  {t('Sert à l’aperçu 3D, aux miniatures et à l’export vers Roblox.')}
                </>
              }
            >
              {pastille(!!det?.blender, 'Trouvé', 'Introuvable')}
              <button className="bouton" onClick={() => void changerBlender('choisir')}>
                <IDossier width={15} height={15} /> {t('Choisir…')}
              </button>
              {r.blenderManuel && (
                <button className="bouton" onClick={() => void changerBlender('auto')}>
                  {t('Automatique')}
                </button>
              )}
            </Ligne>
          </div>
        </section>
      </>
    ),
    stockage: (
      <section className="section-reglages">
        <h3>{t('Dossier de stockage')}</h3>
        <div className="liste-reglages">
          <Ligne
            icone={IDossier}
            titre="Dossier de Lupo"
            aide={
              <>
                <span className="mono rg-chemin" title={r.racine}>
                  {r.racine}
                </span>
                {t('Contient la bibliothèque d’assets et la liste des projets.')}
              </>
            }
          >
            <button className="bouton" onClick={changerDossier}>
              <IDossier width={15} height={15} /> {t('Changer…')}
            </button>
          </Ligne>
        </div>
      </section>
    ),
    application: (
      <section className="section-reglages">
        <h3>{t('Assistant')}</h3>
        <div className="liste-reglages">
          <Ligne icone={IEtincelle} titre="Assistant de premier lancement" aide="Refaire les choix du début : stockage, IA, modélisation, sons et images.">
            <button className="bouton" onClick={onRelancerAssistant}>
              {t('Relancer')}
            </button>
          </Ligne>
        </div>
      </section>
    ),
  };

  const recherche = requete.trim().length > 0;
  return (
    <div className="reglages-ecran">
      <nav className="reglages-nav">
        <h2>{t('Réglages')}</h2>
        <label className="recherche-reglages">
          <ILoupe width={15} height={15} />
          <input autoFocus type="search" placeholder={t('Chercher un réglage')} value={requete} onChange={(e) => setRequete(e.target.value)} />
        </label>
        {GROUPES.map((g) => (
          <div key={g.titre} className="reglages-groupe">
            <span className="reglages-groupe-titre">{t(g.titre)}</span>
            {g.pages.map(([id, titre, I]) => (
              <button
                key={id}
                className={`reglages-onglet ${page === id && !recherche ? 'actif' : ''}`}
                onClick={() => {
                  setPage(id);
                  setRequete('');
                }}
              >
                <I width={18} height={18} />
                <span>{t(titre)}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="reglages-page">
        <button className="bouton-icone reglages-fermer" title={t('Fermer (Échap)')} aria-label={t('Fermer')} onClick={onFermer}>
          <IX />
        </button>
        <div className={`reglages-contenu ${page === 'espace' && !recherche ? 'large' : ''}`}>
          {recherche && (
            <div className="resultats-reglages rg-page">
              <h1 className="rg-titre">{tn(resultats.length, '{n} résultat', '{n} résultats')}</h1>
              {resultats.map((x, i) => (
                <button
                  key={i}
                  className="resultat-reglage"
                  onClick={() => {
                    setPage(x.page);
                    setRequete('');
                    setEclaire(null);
                    setTimeout(() => setEclaire(x.el), 30);
                  }}
                >
                  <span className="skill-texte">
                    <strong>{x.titre}</strong>
                    {x.aide && <span className="aide">{x.aide}</span>}
                  </span>
                  <span className="palette-groupe">{t(PAGES.find(([id]) => id === x.page)![1])}</span>
                </button>
              ))}
              {!resultats.length && <p className="aide">{t('Aucun réglage ne correspond.')}</p>}
            </div>
          )}
          {PAGES.map(([id, titre]) => (
            <div
              key={id}
              className="rg-page"
              ref={(el) => {
                pagesRef.current[id] = el;
              }}
              style={page === id && !recherche ? undefined : { display: 'none' }}
            >
              <h1 className="rg-titre">{t(titre)}</h1>
              {pages[id]}
            </div>
          ))}
          {message && <p className="aide">{message}</p>}
        </div>
      </div>
    </div>
  );
}
