// Panneau ouvert par Alt + clic sur un objet de l'aperçu d'écran : infos, son, animation, action, apparence,
// réglages avancés, et une demande à l'agent pour cet objet. Chaque changement est écrit tout de suite dans le fichier.
import Choix from './Choix';
import { useEffect, useState } from 'react';
import type { FichierSons } from '../shared/api';
import type { Modification } from './editionEcran';
import { booleenRoblox, chaineRoblox, couleurRoblox, nombreRoblox, udim2Roblox, udimRoblox, type NoeudUi, type Probleme } from './ecranRoblox';
import { IChevron, ILecture, IX } from './icones';
import { t } from './i18n';
import { ANIMS_CLIC, ANIMS_SURVOL, ATTR, ATTR_ETAT, ATTR_ETAT_VISUEL, cadresPossibles, cheminDe, reglagesDe, type AnimClic } from './interactionsEcran';

const BOUTONS = new Set(['TextButton', 'ImageButton']);
const TEXTES = new Set(['TextLabel', 'TextButton', 'TextBox']);

const versHex = (c: [number, number, number]) =>
  '#' +
  c
    .map((x) =>
      Math.round(Math.min(1, Math.max(0, x)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const depuisHex = (h: string) => ({ Color3: [1, 3, 5].map((i) => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1000) / 1000) });
const arrondi = (x: number) => Math.round(x * 1000) / 1000;

/** Valeur d'une propriété en texte modifiable (JSON compact). */
const enTexte = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
function depuisTexte(s: string): unknown {
  const x = s.trim();
  try {
    return JSON.parse(x);
  } catch {
    return x;
  }
}

function Section({ titre, children, ouvert: ouvertInitial = true }: { titre: string; children: React.ReactNode; ouvert?: boolean }) {
  const [ouvert, setOuvert] = useState(ouvertInitial);
  return (
    <div className={`insp-section ${ouvert ? 'ouverte' : ''}`}>
      <button className="insp-titre-section" onClick={() => setOuvert(!ouvert)}>
        <IChevron width={12} height={12} />
        {titre}
      </button>
      {ouvert && <div className="insp-corps">{children}</div>}
    </div>
  );
}

function Curseur({
  label,
  valeur,
  min,
  max,
  pas,
  unite,
  onChange,
}: {
  label: string;
  valeur: number;
  min: number;
  max: number;
  pas: number;
  unite?: string;
  onChange: (v: number) => void;
}) {
  const [v, setV] = useState(valeur);
  useEffect(() => setV(valeur), [valeur]);
  return (
    <label className="insp-ligne">
      <span className="insp-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={pas}
        value={v}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={() => v !== valeur && onChange(v)}
        onKeyUp={() => v !== valeur && onChange(v)}
      />
      <span className="insp-valeur">
        {String(Math.round(v * 100) / 100).replace('.', ',')}
        {unite ?? ''}
      </span>
    </label>
  );
}

/** Champ texte appliqué à la sortie du champ ou sur Entrée. */
function Champ({ valeur, onValider, placeholder, large }: { valeur: string; onValider: (v: string) => void; placeholder?: string; large?: boolean }) {
  const [v, setV] = useState(valeur);
  useEffect(() => setV(valeur), [valeur]);
  const valider = () => v !== valeur && onValider(v);
  return (
    <input
      className={`insp-champ ${large ? 'large' : ''}`}
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) => {
        if (e.key === 'Enter') valider();
        if (e.key === 'Escape') setV(valeur);
      }}
    />
  );
}

export function InspecteurEcran({
  noeud,
  racine,
  zone,
  problemes,
  sons,
  onModifier,
  onEssayer,
  onEcouter,
  onDemander,
  onFermer,
}: {
  noeud: NoeudUi;
  racine: NoeudUi;
  /** Place de l'objet sur l'écran (points). */
  zone?: { x: number; y: number; w: number; h: number };
  problemes: Probleme[];
  sons: FichierSons | null;
  onModifier: (m: Modification) => void;
  onEssayer: () => void;
  onEcouter: () => void;
  onDemander: (texte: string) => Promise<string>;
  onFermer: () => void;
}) {
  const n = noeud;
  const r = reglagesDe(n);
  const bouton = BOUTONS.has(n.classe);
  const texte = TEXTES.has(n.classe);
  const actions = Object.keys(sons?.actions ?? {});
  const sonEstId = !!r.son && !actions.includes(r.son);
  const [modeSon, setModeSon] = useState<'action' | 'id'>(sonEstId ? 'id' : 'action');
  const [demande, setDemande] = useState('');
  const [envoi, setEnvoi] = useState('');
  const [nouvelle, setNouvelle] = useState({ nom: '', valeur: '' });
  useEffect(() => {
    setModeSon(sonEstId ? 'id' : 'action');
    setEnvoi('');
  }, [n.id, sonEstId]);

  async function envoyer() {
    const x = demande.trim();
    if (!x) return;
    setDemande('');
    setEnvoi(await onDemander(x));
  }

  const cadres = cadresPossibles(racine).filter((c) => c !== n);
  const attr = (a: Record<string, unknown>) => onModifier({ attributs: a });
  // États dessinés dans l'éditeur d'images (calques « État … » exportés) et état choisi au départ.
  const NOMS_ETATS: Record<string, string> = { survol: t('Survol'), appuye: t('Appuyé'), desactive: t('Désactivé'), selectionne: t('Sélectionné') };
  const etatsVisuels = n.enfants
    .map((e) => e.a?.[ATTR_ETAT_VISUEL])
    .filter((v): v is string => typeof v === 'string')
    .map((v) => NOMS_ETATS[v.toLowerCase()] ?? v);
  const etatBrut = n.a?.[ATTR_ETAT];
  const etatDepart = typeof etatBrut === 'string' && ['desactive', 'selectionne'].includes(etatBrut.toLowerCase()) ? etatBrut.toLowerCase() : undefined;
  const prop = (p: Record<string, unknown>) => onModifier({ proprietes: p });
  const coin = n.enfants.find((e) => e.classe === 'UICorner');
  const contour = n.enfants.find((e) => e.classe === 'UIStroke');
  const [sx, ox, sy, oy] = udim2Roblox(n.p.Size, [0, 100, 0, 100]);
  const [px, ppx, py, ppy] = udim2Roblox(n.p.Position, [0, 0, 0, 0]);
  const proprietes = Object.entries(n.p).filter(([k]) => k !== 'Attributes');

  return (
    <div className="panneau-envoi panneau-inspecteur" onMouseDown={(e) => e.stopPropagation()}>
      <div className="insp-entete">
        <div className="insp-nom">
          <strong>{n.nom}</strong>
          <span className="attenue"> · {n.classe}</span>
          <div className="insp-chemin attenue" title={cheminDe(n)}>
            {cheminDe(n) || t('(racine)')}
          </div>
        </div>
        <button className="bouton-icone" title={t('Fermer (Échap)')} onClick={onFermer}>
          <IX width={13} height={13} />
        </button>
      </div>

      <div className="insp-defile">
        <Section titre={t('Infos')}>
          {zone && (
            <div className="insp-infos">
              <span>{t('Taille')}</span>
              <b>
                {Math.round(zone.w)} × {Math.round(zone.h)} pt
              </b>
              <span>{t('Position')}</span>
              <b>
                {Math.round(zone.x)}, {Math.round(zone.y)} pt
              </b>
            </div>
          )}
          <div className="insp-infos">
            <span>Size</span>
            <code>{`{${arrondi(sx)}, ${arrondi(ox)}}, {${arrondi(sy)}, ${arrondi(oy)}}`}</code>
            <span>Position</span>
            <code>{`{${arrondi(px)}, ${arrondi(ppx)}}, {${arrondi(py)}, ${arrondi(ppy)}}`}</code>
          </div>
          {problemes.length > 0 ? (
            problemes.map((p, i) => (
              <span key={i} className="ligne-probleme">
                {p.texte}
              </span>
            ))
          ) : (
            <span className="insp-ok">{t('Aucun problème trouvé pour cet objet.')}</span>
          )}
        </Section>

        {bouton && (
          <Section titre={t('Son')}>
            <div className="segments insp-segments">
              <button className={modeSon === 'action' ? 'actif' : ''} onClick={() => setModeSon('action')}>
                {t('Onglet Sons')}
              </button>
              <button className={modeSon === 'id' ? 'actif' : ''} onClick={() => setModeSon('id')}>
                {t('Id Roblox')}
              </button>
            </div>
            <div className="insp-ligne">
              {modeSon === 'action' ? (
                <Choix className="insp-champ large" value={r.son && !sonEstId ? r.son : ''} onChange={(e) => attr({ [ATTR.son]: e.target.value })}>
                  <option value="">{t('Aucun son')}</option>
                  {actions.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </Choix>
              ) : (
                <Champ large valeur={sonEstId ? r.son! : ''} placeholder="rbxassetid://…" onValider={(v) => attr({ [ATTR.son]: v.trim() })} />
              )}
              <button className="bouton-icone" title={t('Écouter')} disabled={!r.son} onClick={onEcouter}>
                <ILecture width={14} height={14} />
              </button>
            </div>
            {modeSon === 'action' && !actions.length && (
              <span className="insp-note">{t("Pas encore de sons dans l'onglet Sons : ajoutes-en un, ou colle un id Roblox.")}</span>
            )}
            {sonEstId && <Curseur label={t('Volume')} valeur={r.volume} min={0} max={2} pas={0.05} onChange={(v) => attr({ [ATTR.volume]: v })} />}
          </Section>
        )}

        {bouton && (
          <Section titre={t('Animation')}>
            <span className="insp-label">{t('Au clic')}</span>
            <div className="insp-puces">
              {ANIMS_CLIC.map((a) => (
                <button
                  key={a.id}
                  className={`insp-puce ${r.anim === a.id ? 'actif' : ''}`}
                  onClick={() =>
                    attr({ [ATTR.anim]: a.id === 'aucune' ? undefined : a.id, [ATTR.duree]: undefined, [ATTR.force]: r.force === 1 ? undefined : r.force })
                  }
                >
                  {t(a.nom)}
                </button>
              ))}
            </div>
            {r.anim !== 'aucune' && (
              <>
                <Curseur
                  label={t('Durée')}
                  valeur={r.duree}
                  min={0.05}
                  max={1.5}
                  pas={0.05}
                  unite=" s"
                  onChange={(v) => attr({ [ATTR.duree]: v === ANIMS_CLIC.find((a) => a.id === (r.anim as AnimClic))!.duree ? undefined : v })}
                />
                <Curseur label={t('Force')} valeur={r.force} min={0} max={3} pas={0.1} onChange={(v) => attr({ [ATTR.force]: v === 1 ? undefined : v })} />
              </>
            )}
            <span className="insp-label">{t('Au survol')}</span>
            <div className="insp-puces">
              {ANIMS_SURVOL.map((a) => (
                <button
                  key={a.id}
                  className={`insp-puce ${r.survol === a.id ? 'actif' : ''}`}
                  onClick={() => attr({ [ATTR.survol]: a.id === 'aucune' ? undefined : a.id })}
                >
                  {t(a.nom)}
                </button>
              ))}
            </div>
            <button className="bouton insp-essayer" onClick={onEssayer}>
              <ILecture width={12} height={12} /> {t('Essayer')}
            </button>
          </Section>
        )}

        {bouton && etatsVisuels.length > 0 && (
          <Section titre={t('État')}>
            <span className="insp-label">{t('Au départ (le code du jeu peut le changer)')}</span>
            <div className="insp-puces">
              {(
                [
                  [undefined, t('Normal')],
                  ['desactive', t('Désactivé')],
                  ['selectionne', t('Sélectionné')],
                ] as const
              ).map(([v, nom]) => (
                <button key={nom} className={`insp-puce ${etatDepart === v ? 'actif' : ''}`} onClick={() => attr({ [ATTR_ETAT]: v })}>
                  {nom}
                </button>
              ))}
            </div>
            <span className="insp-note">
              {t('Aspects dessinés : {liste}. Survol et appui se voient en passant la souris.', { liste: etatsVisuels.join(', ') })}
            </span>
          </Section>
        )}

        {bouton && (
          <Section titre={t('Action')}>
            <label className="insp-ligne">
              <span className="insp-label">{t('Ouvre')}</span>
              <Choix className="insp-champ large" value={r.ouvre ?? ''} onChange={(e) => attr({ [ATTR.ouvre]: e.target.value })}>
                <option value="">{t('Rien')}</option>
                {r.ouvre && !cadres.some((c) => cheminDe(c) === r.ouvre || c.nom === r.ouvre) && <option value={r.ouvre}>{r.ouvre}</option>}
                {cadres.map((c) => (
                  <option key={c.id} value={cheminDe(c)}>
                    {cheminDe(c)}
                  </option>
                ))}
              </Choix>
            </label>
            <label className="insp-ligne">
              <span className="insp-label">{t('Ferme')}</span>
              <Choix className="insp-champ large" value={r.ferme ?? ''} onChange={(e) => attr({ [ATTR.ferme]: e.target.value })}>
                <option value="">{t('Rien')}</option>
                <option value="parent">{t('La fenêtre qui contient ce bouton')}</option>
                {r.ferme && r.ferme !== 'parent' && !cadres.some((c) => cheminDe(c) === r.ferme || c.nom === r.ferme) && (
                  <option value={r.ferme}>{r.ferme}</option>
                )}
                {cadres.map((c) => (
                  <option key={c.id} value={cheminDe(c)}>
                    {cheminDe(c)}
                  </option>
                ))}
              </Choix>
            </label>
            <span className="insp-note">{t("Dans le jeu, l'agent branche la vraie action (acheter, ouvrir…) quand tu acceptes l'interface.")}</span>
          </Section>
        )}

        {n.classe !== 'ScreenGui' && n.classe !== 'Folder' && (
          <Section titre={t('Apparence')}>
            {texte && (
              <label className="insp-ligne">
                <span className="insp-label">{t('Texte')}</span>
                <Champ large valeur={chaineRoblox(n.p.Text, '')} onValider={(v) => prop({ Text: v })} />
              </label>
            )}
            <label className="insp-ligne">
              <span className="insp-label">{t('Fond')}</span>
              <input
                type="color"
                value={versHex(couleurRoblox(n.p.BackgroundColor3, [1, 1, 1]))}
                onChange={(e) => prop({ BackgroundColor3: depuisHex(e.target.value) })}
              />
              {texte && (
                <>
                  <span className="insp-label court">{t('Texte')}</span>
                  <input
                    type="color"
                    value={versHex(couleurRoblox(n.p.TextColor3, [0, 0, 0]))}
                    onChange={(e) => prop({ TextColor3: depuisHex(e.target.value) })}
                  />
                </>
              )}
            </label>
            <Curseur
              label={t('Transparence')}
              valeur={nombreRoblox(n.p.BackgroundTransparency, 0)}
              min={0}
              max={1}
              pas={0.05}
              onChange={(v) => prop({ BackgroundTransparency: v })}
            />
            <Curseur
              label={t('Coins')}
              valeur={coin ? udimRoblox(coin.p.CornerRadius, [0, 8])[1] : 0}
              min={0}
              max={60}
              pas={1}
              unite=" px"
              onChange={(v) => onModifier({ modificateurs: { UICorner: v > 0 ? { CornerRadius: { UDim: [0, v] } } : null } })}
            />
            <label className="insp-ligne">
              <span className="insp-label">{t('Contour')}</span>
              <input
                type="number"
                className="insp-champ nombre"
                min={0}
                max={20}
                value={contour && booleenRoblox(contour.p.Enabled, true) ? nombreRoblox(contour.p.Thickness, 1) : 0}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value) || 0);
                  onModifier({ modificateurs: { UIStroke: v > 0 ? { Thickness: v, ...(contour ? {} : { Color: { Color3: [0, 0, 0] } }) } : null } });
                }}
              />
              <span className="insp-label court">px</span>
              {contour && (
                <input
                  type="color"
                  value={versHex(couleurRoblox(contour.p.Color, [0, 0, 0]))}
                  onChange={(e) => onModifier({ modificateurs: { UIStroke: { Color: depuisHex(e.target.value) } } })}
                />
              )}
            </label>
            <div className="insp-ligne">
              <span className="insp-label">{t('Taille')}</span>
              <div className="insp-udim">
                {(
                  [
                    ['X %', sx * 100, (v: number) => [v / 100, ox, sy, oy]],
                    ['X px', ox, (v: number) => [sx, v, sy, oy]],
                    ['Y %', sy * 100, (v: number) => [sx, ox, v / 100, oy]],
                    ['Y px', oy, (v: number) => [sx, ox, sy, v]],
                  ] as [string, number, (v: number) => number[]][]
                ).map(([nom, val, f]) => (
                  <label key={nom}>
                    <small>{nom}</small>
                    <Champ
                      valeur={String(arrondi(val))}
                      onValider={(s) => {
                        const v = Number(s.replace(',', '.'));
                        if (!Number.isFinite(v)) return;
                        const [a, b, c, d] = f(v);
                        prop({
                          Size: {
                            UDim2: [
                              [arrondi(a), Math.round(b)],
                              [arrondi(c), Math.round(d)],
                            ],
                          },
                        });
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
          </Section>
        )}

        <Section titre={t('Réglages avancés')} ouvert={false}>
          {proprietes.map(([k, v]) => (
            <label key={k} className="insp-ligne insp-prop">
              <span className="insp-label" title={k}>
                {k}
              </span>
              <Champ large valeur={enTexte(v)} onValider={(s) => prop({ [k]: s.trim() === '' ? undefined : depuisTexte(s) })} />
            </label>
          ))}
          <div className="insp-ligne insp-prop">
            <input
              className="insp-champ"
              placeholder={t('Propriété')}
              value={nouvelle.nom}
              onChange={(e) => setNouvelle({ ...nouvelle, nom: e.target.value })}
            />
            <input
              className="insp-champ large"
              placeholder={t('Valeur (JSON)')}
              value={nouvelle.valeur}
              onChange={(e) => setNouvelle({ ...nouvelle, valeur: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && nouvelle.nom.trim()) {
                  prop({ [nouvelle.nom.trim()]: depuisTexte(nouvelle.valeur) });
                  setNouvelle({ nom: '', valeur: '' });
                }
              }}
            />
          </div>
          <span className="insp-note">{t('Valeurs au format Rojo, ex. {"Color3": [1, 0.5, 0]}. Vider un champ remet la valeur de Roblox.')}</span>
        </Section>

        <Section titre={t("Demander à l'agent")}>
          <textarea
            className="insp-demande"
            rows={3}
            value={demande}
            placeholder={t('Ex. « mets une icône de croix à la place du X »')}
            onChange={(e) => setDemande(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void envoyer();
            }}
          />
          <div className="insp-ligne">
            <button className="bouton principal" disabled={!demande.trim()} onClick={() => void envoyer()}>
              {t('Envoyer')}
            </button>
            {envoi && <span className="insp-note">{envoi}</span>}
          </div>
        </Section>
      </div>
    </div>
  );
}
