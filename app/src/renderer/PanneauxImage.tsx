// Éditeur d'images : panneaux de droite (propriétés du calque, calques, aperçus de lisibilité / répétition / 9-slice).
import Choix from './Choix';
import { type FabricObject, Group, Polygon, Rect, type Shadow, Textbox } from 'fabric';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Alignement, Editeur, InfoCalque } from './editeurImage';
import { ETATS_BOUTON, estBouton, etatDuNom } from './etatsBouton';
import { t, tn } from './i18n';
import { DISPOSITION_DEFAUT, textesDe } from './miseEnPageImage';
import { ICorbeille, IImage, IOeil, IPlus } from './icones';
import {
  IAlignB,
  IAlignCH,
  IAlignCV,
  IAlignD,
  IAlignG,
  IAlignH,
  ICadenas,
  ICadenasOuvert,
  IDistH,
  IDistV,
  IDupliquer,
  IEllipse,
  IGrouper,
  IMasque,
  IOeilBarre,
  IPixels,
  IPolygone,
  IRectangle,
  ITexte,
} from './iconesImage';
import {
  type Contour,
  type DispositionAuto,
  MODES_FUSION,
  type Ombre,
  POLICES,
  REGLAGES_NEUTRES,
  type Reglages,
  type Remplissage,
  type Slice,
  ObjetImage,
  appliquerContourForme,
  canvasDe,
  ctx2d,
  meta,
  ombreFabric,
  poserEffetsSup,
  poserFlou,
  pointsPolygone,
  rafraichirImage,
  reduire,
  serialiserObjet,
  versFabric,
} from './moteurImage';

// ---------- Petits éléments ----------

export function Curseur({
  libelle,
  valeur,
  min,
  max,
  pas = 1,
  unite = '',
  onChange,
}: {
  libelle: string;
  valeur: number;
  min: number;
  max: number;
  pas?: number;
  unite?: string;
  onChange: (v: number) => void;
}) {
  const pc = ((Math.min(max, Math.max(min, valeur)) - min) / (max - min)) * 100;
  return (
    <label className="img-curseur">
      <span>{libelle}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={pas}
        value={valeur}
        style={{ ['--pc' as string]: `${pc}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <input
        className="img-nombre"
        type="number"
        min={min}
        max={max}
        step={pas}
        value={Math.round(valeur * 100) / 100}
        onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
      />
      {unite && <em>{unite}</em>}
    </label>
  );
}

/** Couleur : pastille (sélecteur du système) + code hexadécimal. */
export function ChoixCouleur({ valeur, onChange, titre }: { valeur: string; onChange: (c: string) => void; titre?: string }) {
  const hex = /^#[0-9a-f]{6}/i.test(valeur) ? valeur.slice(0, 7) : '#000000';
  const [texte, setTexte] = useState(valeur);
  useEffect(() => setTexte(valeur), [valeur]);
  return (
    <span className="img-couleur" title={titre}>
      <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} />
      <input
        className="img-hex"
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        onBlur={() => CSS.supports('color', texte) && onChange(texte)}
        onKeyDown={(e) => e.key === 'Enter' && CSS.supports('color', texte) && onChange(texte)}
        spellCheck={false}
      />
    </span>
  );
}

function Section({ titre, children, action }: { titre: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="img-section">
      <h4>
        {titre}
        {action}
      </h4>
      {children}
    </section>
  );
}

// ---------- Palette du projet ----------

const PALETTE_DEFAUT = ['#ffffff', '#111111', '#4ade80', '#facc15', '#f97316', '#ef4444', '#3b82f6', '#a855f7'];

export function usePalette(projet: string): [string[], (p: string[]) => void] {
  const [p, setP] = useState<string[]>(PALETTE_DEFAUT);
  useEffect(() => {
    void api
      .paletteImages(projet)
      .then((l) => l && setP(l))
      .catch(() => {});
  }, [projet]);
  const ecrire = (l: string[]) => {
    setP(l);
    void api.ecrirePaletteImages(projet, l).catch(() => {});
  };
  return [p, ecrire];
}

export function Palette({
  couleurs,
  actuelle,
  onChoisir,
  onChanger,
}: {
  couleurs: string[];
  actuelle: string;
  onChoisir: (c: string) => void;
  onChanger: (l: string[]) => void;
}) {
  return (
    <div className="img-palette">
      {couleurs.map((c) => (
        <button
          key={c}
          style={{ background: c }}
          title={t('{c} · clic droit pour retirer', { c })}
          onClick={() => onChoisir(c)}
          onContextMenu={(e) => {
            e.preventDefault();
            onChanger(couleurs.filter((x) => x !== c));
          }}
        />
      ))}
      <button
        className="img-palette-plus"
        title={t('Ajouter la couleur actuelle à la palette du projet')}
        onClick={() => !couleurs.includes(actuelle) && onChanger([...couleurs, actuelle])}
      >
        <IPlus width={11} height={11} />
      </button>
    </div>
  );
}

// ---------- Remplissage (uni ou dégradé) ----------

function EditeurRemplissage({ valeur, onChange, palette }: { valeur: Remplissage; onChange: (r: Remplissage) => void; palette: React.ReactNode }) {
  const type = typeof valeur === 'string' ? 'uni' : valeur.type;
  const arrets = typeof valeur === 'string' ? [] : valeur.arrets;
  const changerType = (nt: 'uni' | 'lineaire' | 'radial') => {
    if (nt === 'uni') onChange(typeof valeur === 'string' ? valeur : (arrets[0]?.couleur ?? '#ffffff'));
    else {
      const c = typeof valeur === 'string' ? valeur : (arrets[0]?.couleur ?? '#ffffff');
      onChange({
        type: nt,
        angle: typeof valeur === 'string' ? 90 : valeur.angle,
        arrets:
          typeof valeur === 'string'
            ? [
                { pos: 0, couleur: c },
                { pos: 1, couleur: '#111111' },
              ]
            : arrets,
      });
    }
  };
  return (
    <>
      <div className="pilules-choix img-pilules">
        {(['uni', 'lineaire', 'radial'] as const).map((x) => (
          <button key={x} className={type === x ? 'actif' : ''} onClick={() => changerType(x)}>
            {x === 'uni' ? t('Uni') : x === 'lineaire' ? t('Dégradé') : t('Radial')}
          </button>
        ))}
      </div>
      {typeof valeur === 'string' ? (
        <ChoixCouleur valeur={valeur} onChange={onChange} />
      ) : (
        <>
          {valeur.arrets.map((a, i) => (
            <div key={i} className="img-arret">
              <ChoixCouleur
                valeur={a.couleur}
                onChange={(c) => onChange({ ...valeur, arrets: valeur.arrets.map((x, j) => (j === i ? { ...x, couleur: c } : x)) })}
              />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={a.pos}
                onChange={(e) => onChange({ ...valeur, arrets: valeur.arrets.map((x, j) => (j === i ? { ...x, pos: Number(e.target.value) } : x)) })}
              />
              {valeur.arrets.length > 2 && (
                <button
                  className="bouton-icone"
                  title={t('Retirer cette couleur')}
                  onClick={() => onChange({ ...valeur, arrets: valeur.arrets.filter((_, j) => j !== i) })}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          <div className="img-ligne">
            {valeur.arrets.length < 5 && (
              <button className="bouton petit" onClick={() => onChange({ ...valeur, arrets: [...valeur.arrets, { pos: 0.5, couleur: '#ffffff' }] })}>
                <IPlus width={11} height={11} /> {t('Couleur')}
              </button>
            )}
          </div>
          {valeur.type === 'lineaire' && (
            <Curseur libelle={t('Angle')} valeur={valeur.angle} min={0} max={360} unite="°" onChange={(v) => onChange({ ...valeur, angle: v })} />
          )}
        </>
      )}
      {palette}
    </>
  );
}

// ---------- Propriétés ----------

const NOMS_FUSION: Record<(typeof MODES_FUSION)[number], () => string> = {
  'source-over': () => t('Normal'),
  multiply: () => t('Multiplier'),
  screen: () => t('Écran'),
  overlay: () => t('Superposition'),
  darken: () => t('Obscurcir'),
  lighten: () => t('Éclaircir'),
  'color-dodge': () => t('Densité couleur −'),
  'color-burn': () => t('Densité couleur +'),
  'hard-light': () => t('Lumière crue'),
  'soft-light': () => t('Lumière douce'),
  difference: () => t('Différence'),
  exclusion: () => t('Exclusion'),
};
const estTexte = (o: FabricObject) => o instanceof Textbox;
const aRemplissage = (o: FabricObject) => !(o instanceof ObjetImage) && !(o instanceof Group);

export function Proprietes({
  ed,
  projet,
  palette,
  setPalette,
  onMessage,
  onDetourer,
  onLancer,
}: {
  ed: Editeur;
  projet: string;
  palette: string[];
  setPalette: (l: string[]) => void;
  onMessage: (m: string) => void;
  onDetourer: (q: 'rapide' | 'haute') => void;
  /** Travail long (agrandir, vectoriser) : message pendant le calcul, erreur affichée. */
  onLancer: (texte: string, f: () => Promise<unknown>) => void;
}) {
  void projet;
  void onMessage;
  const [vecto, setVecto] = useState<{ couleurs: number; detail: number } | null>(null);
  const sel = ed.selection();
  const o = sel[0];
  const m = o ? meta(o) : null;
  const unique = sel.length === 1;
  const maj = (f: (o: FabricObject) => void) => ed.modifier(f);
  const pal = (onChoisir: (c: string) => void) => <Palette couleurs={palette} actuelle={ed.couleur} onChoisir={onChoisir} onChanger={setPalette} />;

  if (!o) return null;

  const contour: Contour | null = m?.contour ?? null;
  const ombre: Ombre | null = o.shadow
    ? { couleur: String((o.shadow as Shadow).color), flou: (o.shadow as Shadow).blur, dx: (o.shadow as Shadow).offsetX, dy: (o.shadow as Shadow).offsetY }
    : null;
  const reglages: Reglages = { ...REGLAGES_NEUTRES, ...(m?.reglages ?? {}) };

  const poserContour = (c: Contour | null) =>
    maj((x) => {
      meta(x).contour = c;
      if (x instanceof ObjetImage) rafraichirImage(x);
      else if (!(x instanceof Group)) appliquerContourForme(x, c, estTexte(x));
    });
  const poserOmbre = (s: Ombre | null) => maj((x) => x.set({ shadow: ombreFabric(s) }));
  const ombresSup = m?.ombresSup ?? [];
  const contoursSup = m?.contoursSup ?? [];
  const poserOmbresSup = (l: Ombre[]) => maj((x) => poserEffetsSup(x, l, meta(x).contoursSup));
  const poserContoursSup = (l: Contour[]) => maj((x) => poserEffetsSup(x, meta(x).ombresSup, l));
  const changerOmbreSup = (i: number, s: Ombre) => poserOmbresSup(ombresSup.map((x, j) => (j === i ? s : x)));
  const changerContourSup = (i: number, c: Contour) => poserContoursSup(contoursSup.map((x, j) => (j === i ? c : x)));
  const poserReglages = (r: Reglages) =>
    maj((x) => {
      if (!(x instanceof ObjetImage)) return;
      meta(x).reglages = r;
      rafraichirImage(x);
    });
  const poserRemplissage = (r: Remplissage) =>
    maj((x) => {
      if (!aRemplissage(x)) return;
      meta(x).remplissage = r;
      x.set({ fill: versFabric(r) });
    });

  const alignements: [Alignement, React.ComponentType<React.SVGProps<SVGSVGElement>>, string][] = [
    ['gauche', IAlignG, t('Aligner à gauche')],
    ['centreH', IAlignCH, t('Centrer horizontalement')],
    ['droite', IAlignD, t('Aligner à droite')],
    ['haut', IAlignH, t('Aligner en haut')],
    ['centreV', IAlignCV, t('Centrer verticalement')],
    ['bas', IAlignB, t('Aligner en bas')],
  ];

  return (
    <>
      <Section titre={unique ? t('Position') : t('{n} calques', { n: sel.length })}>
        <div className="img-boutons">
          {alignements.map(([a, Ic, titre]) => (
            <button key={a} className="bouton-icone" title={unique ? t('{action} (sur la toile)', { action: titre }) : titre} onClick={() => ed.aligner(a)}>
              <Ic width={16} height={16} />
            </button>
          ))}
          {sel.length >= 3 && (
            <>
              <button className="bouton-icone" title={t('Espacer également (horizontal)')} onClick={() => ed.distribuer('h')}>
                <IDistH width={16} height={16} />
              </button>
              <button className="bouton-icone" title={t('Espacer également (vertical)')} onClick={() => ed.distribuer('v')}>
                <IDistV width={16} height={16} />
              </button>
            </>
          )}
        </div>
        {unique && (
          <>
            <div className="img-grille2">
              <label>
                X <input type="number" value={Math.round(o.left)} onChange={(e) => maj((x) => x.set({ left: Number(e.target.value) }))} />
              </label>
              <label>
                Y <input type="number" value={Math.round(o.top)} onChange={(e) => maj((x) => x.set({ top: Number(e.target.value) }))} />
              </label>
              <label>
                {t('L')}{' '}
                <input
                  type="number"
                  value={Math.round(o.getScaledWidth())}
                  onChange={(e) => Number(e.target.value) > 0 && maj((x) => x.set({ scaleX: Number(e.target.value) / x.width }))}
                />
              </label>
              <label>
                H{' '}
                <input
                  type="number"
                  value={Math.round(o.getScaledHeight())}
                  onChange={(e) => Number(e.target.value) > 0 && maj((x) => x.set({ scaleY: Number(e.target.value) / x.height }))}
                />
              </label>
            </div>
            <Curseur libelle={t('Rotation')} valeur={Math.round(o.angle)} min={-180} max={180} unite="°" onChange={(v) => maj((x) => x.rotate(v))} />
          </>
        )}
        <Curseur
          libelle={t('Opacité')}
          valeur={Math.round((o.opacity ?? 1) * 100)}
          min={0}
          max={100}
          unite="%"
          onChange={(v) => maj((x) => x.set({ opacity: v / 100 }))}
        />
        <Choix
          className="img-select"
          title={t('Mode de fusion')}
          value={o.globalCompositeOperation || 'source-over'}
          onChange={(e) => maj((x) => x.set({ globalCompositeOperation: e.target.value as GlobalCompositeOperation }))}
        >
          {MODES_FUSION.map((f) => (
            <option key={f} value={f}>
              {NOMS_FUSION[f]()}
            </option>
          ))}
        </Choix>
        <Curseur libelle={t('Flou du calque')} valeur={m?.flou ?? 0} min={0} max={100} unite="px" onChange={(v) => maj((x) => poserFlou(x, v))} />
      </Section>

      {unique && o instanceof Textbox && (
        <Section titre={t('Texte')}>
          <textarea className="img-zone-texte" value={o.text} rows={2} onChange={(e) => maj((x) => (x as Textbox).set({ text: e.target.value }))} />
          <Choix
            className="img-select"
            value={o.fontFamily}
            style={{ fontFamily: o.fontFamily }}
            onChange={(e) => {
              const p = e.target.value;
              void document.fonts.load(`40px "${p}"`).finally(() => maj((x) => (x as Textbox).set({ fontFamily: p })));
            }}
          >
            {POLICES.map((p) => (
              <option key={p} value={p} style={{ fontFamily: p }}>
                {p.replace(' Variable', '')}
              </option>
            ))}
          </Choix>
          <Curseur libelle={t('Taille')} valeur={o.fontSize ?? 40} min={6} max={600} onChange={(v) => maj((x) => (x as Textbox).set({ fontSize: v }))} />
          <div className="img-boutons">
            <button
              className={`bouton-icone ${o.fontWeight === 'bold' ? 'allume' : ''}`}
              title={t('Gras')}
              onClick={() => maj((x) => (x as Textbox).set({ fontWeight: (x as Textbox).fontWeight === 'bold' ? 'normal' : 'bold' }))}
            >
              <b>G</b>
            </button>
            <button
              className={`bouton-icone ${o.fontStyle === 'italic' ? 'allume' : ''}`}
              title={t('Italique')}
              onClick={() => maj((x) => (x as Textbox).set({ fontStyle: (x as Textbox).fontStyle === 'italic' ? 'normal' : 'italic' }))}
            >
              <i>I</i>
            </button>
            {(['left', 'center', 'right'] as const).map((a) => (
              <button
                key={a}
                className={`bouton-icone ${o.textAlign === a ? 'allume' : ''}`}
                title={a === 'left' ? t('Texte à gauche') : a === 'center' ? t('Texte centré') : t('Texte à droite')}
                onClick={() => maj((x) => (x as Textbox).set({ textAlign: a }))}
              >
                {a === 'left' ? <IAlignG width={15} height={15} /> : a === 'center' ? <IAlignCH width={15} height={15} /> : <IAlignD width={15} height={15} />}
              </button>
            ))}
          </div>
          <Curseur
            libelle={t('Espacement')}
            valeur={o.charSpacing ?? 0}
            min={-200}
            max={1000}
            pas={10}
            onChange={(v) => maj((x) => (x as Textbox).set({ charSpacing: v }))}
          />
          <Curseur
            libelle={t('Interligne')}
            valeur={o.lineHeight ?? 1.16}
            min={0.6}
            max={3}
            pas={0.05}
            onChange={(v) => maj((x) => (x as Textbox).set({ lineHeight: v }))}
          />
        </Section>
      )}

      {unique && aRemplissage(o) && (
        <Section titre={t('Remplissage')}>
          <EditeurRemplissage valeur={m?.remplissage ?? '#ffffff'} onChange={poserRemplissage} palette={pal((c) => poserRemplissage(c))} />
        </Section>
      )}

      {unique && o instanceof Rect && m?.type === 'rect' && (
        <Section titre={t('Forme')}>
          <Curseur
            libelle={t('Coins arrondis')}
            valeur={m.rayon ?? 0}
            min={0}
            max={Math.round(Math.min(o.width, o.height) / 2)}
            onChange={(v) =>
              maj((x) => {
                meta(x).rayon = v;
                x.set({ rx: v, ry: v });
              })
            }
          />
        </Section>
      )}

      {unique && o instanceof Polygon && m?.type === 'polygone' && (
        <Section titre={t('Forme')}>
          <Curseur
            libelle={(m.creux ?? 0) > 0 ? t('Branches') : t('Côtés')}
            valeur={m.cotes ?? 5}
            min={3}
            max={16}
            onChange={(v) => maj((x) => refairePolygone(x as Polygon, v, meta(x).creux ?? 0))}
          />
          <Curseur
            libelle={t('Creux (étoile)')}
            valeur={Math.round((m.creux ?? 0) * 100)}
            min={0}
            max={95}
            unite="%"
            onChange={(v) => maj((x) => refairePolygone(x as Polygon, meta(x).cotes ?? 5, v / 100))}
          />
        </Section>
      )}

      {unique && o instanceof ObjetImage && (
        <Section
          titre={t('Réglages')}
          action={
            <button className="bouton-lien" onClick={() => poserReglages({ ...REGLAGES_NEUTRES })}>
              {t('Remettre')}
            </button>
          }
        >
          <Curseur libelle={t('Luminosité')} valeur={reglages.lum} min={-100} max={100} onChange={(v) => poserReglages({ ...reglages, lum: v })} />
          <Curseur libelle={t('Contraste')} valeur={reglages.contraste} min={-100} max={100} onChange={(v) => poserReglages({ ...reglages, contraste: v })} />
          <Curseur libelle={t('Saturation')} valeur={reglages.sat} min={-100} max={100} onChange={(v) => poserReglages({ ...reglages, sat: v })} />
          <Curseur libelle={t('Teinte')} valeur={reglages.teinte} min={-180} max={180} unite="°" onChange={(v) => poserReglages({ ...reglages, teinte: v })} />
          <Curseur libelle={t('Flou')} valeur={reglages.flou} min={0} max={40} pas={0.5} unite="px" onChange={(v) => poserReglages({ ...reglages, flou: v })} />
          <div className="img-ligne">
            <button className="bouton petit" title={t('Rapide : petit modèle (5 Mo)')} onClick={() => onDetourer('rapide')}>
              {t('Retirer le fond')}
            </button>
            <button
              className="bouton petit"
              title={t('Haute qualité : 224 Mo téléchargés une seule fois, très bon sur les bords et les cheveux')}
              onClick={() => onDetourer('haute')}
            >
              {t('Haute qualité')}
            </button>
          </div>
          <div className="img-ligne">
            {([2, 4] as const).map((k) => (
              <button
                key={k}
                className="bouton petit"
                title={t(
                  'Agrandit les pixels de l’image avec une IA (Real-ESRGAN, 5 Mo téléchargés une fois) : plus nette une fois grossie. Même taille sur la toile.',
                )}
                onClick={() => onLancer(t('Agrandissement de l’image…'), () => ed.agrandir(k))}
              >
                {t('Agrandir ×{k}', { k })}
              </button>
            ))}
            <button
              className={`bouton petit ${vecto ? 'allume' : ''}`}
              title={t('Transforme l’image en formes de couleur unie aux bords lisses (style dessin vectoriel), redessinée nette en grand')}
              onClick={() => setVecto(vecto ? null : { couleurs: 24, detail: 0.8 })}
            >
              {t('Vectoriser')}
            </button>
          </div>
          {vecto && (
            <div className="img-effet-sup">
              <Curseur libelle={t('Couleurs')} valeur={vecto.couleurs} min={2} max={64} onChange={(v) => setVecto({ ...vecto, couleurs: v })} />
              <Curseur
                libelle={t('Détail')}
                valeur={Math.round(vecto.detail * 100)}
                min={0}
                max={100}
                unite="%"
                onChange={(v) => setVecto({ ...vecto, detail: v / 100 })}
              />
              <div className="img-ligne">
                <button
                  className="bouton principal petit"
                  onClick={() => {
                    const v = vecto;
                    setVecto(null);
                    onLancer(t('Vectorisation…'), () => ed.vectoriser(v.couleurs, v.detail));
                  }}
                >
                  {t('Vectoriser l’image')}
                </button>
              </div>
            </div>
          )}
        </Section>
      )}

      {unique && !(o instanceof Group) && (
        <Section
          titre={t('Contour')}
          action={
            <input
              type="checkbox"
              className="interrupteur"
              checked={!!contour && contour.taille > 0}
              onChange={(e) => {
                if (!e.target.checked && contoursSup.length) poserContoursSup([]);
                poserContour(e.target.checked ? { taille: Math.max(4, Math.round(Math.min(o.width, o.height) / 40)), couleur: '#111111' } : null);
              }}
            />
          }
        >
          {contour && contour.taille > 0 && (
            <>
              <Curseur libelle={t('Épaisseur')} valeur={contour.taille} min={1} max={80} unite="px" onChange={(v) => poserContour({ ...contour, taille: v })} />
              <ChoixCouleur valeur={contour.couleur} onChange={(c) => poserContour({ ...contour, couleur: c })} />
              {pal((c) => poserContour({ ...contour, couleur: c }))}
              {contoursSup.map((c, i) => (
                <div key={i} className="img-effet-sup">
                  <div className="img-effet-tete">
                    <span>{t('Contour {n}', { n: i + 2 })}</span>
                    <button className="bouton-icone" title={t('Retirer ce contour')} onClick={() => poserContoursSup(contoursSup.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </div>
                  <Curseur libelle={t('Épaisseur')} valeur={c.taille} min={1} max={80} unite="px" onChange={(v) => changerContourSup(i, { ...c, taille: v })} />
                  <ChoixCouleur valeur={c.couleur} onChange={(x) => changerContourSup(i, { ...c, couleur: x })} />
                </div>
              ))}
              {contoursSup.length < 4 && (
                <div className="img-ligne">
                  <button
                    className="bouton petit"
                    title={t('Ajoute un contour autour du précédent (ex. blanc puis noir, comme les titres de jeux)')}
                    onClick={() => {
                      const dernier = contoursSup[contoursSup.length - 1] ?? contour;
                      poserContoursSup([...contoursSup, { taille: dernier.taille, couleur: /^#(0|1|2)/.test(dernier.couleur) ? '#ffffff' : '#111111' }]);
                    }}
                  >
                    <IPlus width={11} height={11} /> {t('Contour')}
                  </button>
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {unique && (
        <Section
          titre={t('Ombre / lueur')}
          action={
            <input
              type="checkbox"
              className="interrupteur"
              checked={!!ombre}
              onChange={(e) => {
                if (!e.target.checked && ombresSup.length) poserOmbresSup([]);
                poserOmbre(e.target.checked ? { couleur: 'rgba(0,0,0,0.55)', flou: 18, dx: 0, dy: 10 } : null);
              }}
            />
          }
        >
          {ombre && (
            <>
              <div className="pilules-choix img-pilules">
                <button onClick={() => poserOmbre({ couleur: 'rgba(0,0,0,0.55)', flou: 18, dx: 0, dy: 10 })}>{t('Ombre')}</button>
                <button onClick={() => poserOmbre({ couleur: '#ffe066', flou: 30, dx: 0, dy: 0 })}>{t('Lueur')}</button>
              </div>
              <ChoixCouleur valeur={ombre.couleur} onChange={(c) => poserOmbre({ ...ombre, couleur: c })} />
              <Curseur libelle={t('Flou')} valeur={ombre.flou} min={0} max={100} onChange={(v) => poserOmbre({ ...ombre, flou: v })} />
              <Curseur libelle={t('Décalage X')} valeur={ombre.dx} min={-100} max={100} onChange={(v) => poserOmbre({ ...ombre, dx: v })} />
              <Curseur libelle={t('Décalage Y')} valeur={ombre.dy} min={-100} max={100} onChange={(v) => poserOmbre({ ...ombre, dy: v })} />
              {ombresSup.map((s, i) => (
                <div key={i} className="img-effet-sup">
                  <div className="img-effet-tete">
                    <span>{t('Ombre {n}', { n: i + 2 })}</span>
                    <button className="bouton-icone" title={t('Retirer cette ombre')} onClick={() => poserOmbresSup(ombresSup.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </div>
                  <ChoixCouleur valeur={s.couleur} onChange={(c) => changerOmbreSup(i, { ...s, couleur: c })} />
                  <Curseur libelle={t('Flou')} valeur={s.flou} min={0} max={100} onChange={(v) => changerOmbreSup(i, { ...s, flou: v })} />
                  <Curseur libelle={t('Décalage X')} valeur={s.dx} min={-100} max={100} onChange={(v) => changerOmbreSup(i, { ...s, dx: v })} />
                  <Curseur libelle={t('Décalage Y')} valeur={s.dy} min={-100} max={100} onChange={(v) => changerOmbreSup(i, { ...s, dy: v })} />
                </div>
              ))}
              {ombresSup.length < 4 && (
                <div className="img-ligne">
                  <button
                    className="bouton petit"
                    title={t('Ajoute une ombre ou une lueur de plus (ex. ombre portée + lueur colorée)')}
                    onClick={() =>
                      poserOmbresSup([
                        ...ombresSup,
                        ombresSup.length || ombre.dy
                          ? { couleur: '#ffe066', flou: 30, dx: 0, dy: 0 }
                          : { couleur: 'rgba(0,0,0,0.55)', flou: 18, dx: 0, dy: 10 },
                      ])
                    }
                  >
                    <IPlus width={11} height={11} /> {t('Ombre')}
                  </button>
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {unique && o instanceof Group && <SectionDisposition ed={ed} g={o} />}
      {unique && <SectionComposant ed={ed} o={o} />}
      {unique && o instanceof Group && <SectionEtats ed={ed} g={o} />}
      {unique && <InfoEtat o={o} />}

      <Section titre={t('Masque')}>
        <div className="img-ligne">
          {unique && !o.clipPath && (
            <button className="bouton petit" title={t('Découpe le calque en cercle (icônes de Game Pass, badges)')} onClick={() => ed.masqueRond()}>
              <IMasque width={14} height={14} /> {t('Masque rond')}
            </button>
          )}
          {sel.length === 2 && (
            <button
              className="bouton petit"
              title={t('Le calque du dessus découpe celui du dessous')}
              onClick={() => !ed.masquer() && onMessage(t('Choisis deux calques dont celui du dessous n’a pas déjà de masque.'))}
            >
              <IMasque width={14} height={14} /> {t('Masquer avec le calque du dessus')}
            </button>
          )}
          {unique && o.clipPath && (
            <button className="bouton petit" onClick={() => ed.retirerMasque()}>
              {t('Retirer le masque')}
            </button>
          )}
        </div>
      </Section>
    </>
  );
}

// ---------- Disposition automatique (auto-layout) ----------

function SectionDisposition({ ed, g }: { ed: Editeur; g: Group }) {
  const d = meta(g)?.disposition ?? null;
  const changer = (n: Partial<DispositionAuto>) => d && ed.disposer({ ...d, ...n });
  const sens: [DispositionAuto['sens'] | null, string][] = [
    [null, t('Libre')],
    ['ligne', t('Ligne')],
    ['colonne', t('Colonne')],
    ['grille', t('Grille')],
  ];
  return (
    <Section titre={t('Disposition auto')}>
      <div
        className="pilules-choix img-pilules"
        title={t('Range les calques du groupe tout seuls, comme l’auto-layout de Figma (UIListLayout / UIGridLayout dans Roblox)')}
      >
        {sens.map(([s, nom]) => (
          <button
            key={nom}
            className={(d?.sens ?? null) === s ? 'actif' : ''}
            onClick={() => ed.disposer(s ? { ...(d ?? DISPOSITION_DEFAUT), sens: s } : null)}
          >
            {nom}
          </button>
        ))}
      </div>
      {d && (
        <>
          <Curseur libelle={t('Espace')} valeur={d.espace} min={0} max={200} unite="px" onChange={(v) => changer({ espace: v })} />
          <Curseur libelle={t('Marge')} valeur={d.marge} min={0} max={200} unite="px" onChange={(v) => changer({ marge: v })} />
          {d.sens === 'grille' && (
            <Curseur
              libelle={t('Colonnes')}
              valeur={d.colonnes ?? Math.ceil(Math.sqrt(Math.max(1, g.getObjects().length)))}
              min={1}
              max={12}
              onChange={(v) => changer({ colonnes: v })}
            />
          )}
          <div className="pilules-choix img-pilules">
            {(['debut', 'centre', 'fin'] as const).map((a) => (
              <button key={a} className={d.align === a ? 'actif' : ''} onClick={() => changer({ align: a })}>
                {a === 'debut'
                  ? d.sens === 'colonne'
                    ? t('Gauche')
                    : t('Haut')
                  : a === 'centre'
                    ? t('Centre')
                    : d.sens === 'colonne'
                      ? t('Droite')
                      : t('Bas')}
              </button>
            ))}
          </div>
          <p className="aide">
            {t(
              'Ordre = ordre des calques (le plus bas d’abord). Un rectangle « Fond… » tout en bas du groupe s’agrandit autour. Double-clic sur le groupe pour changer un élément.',
            )}
          </p>
        </>
      )}
    </Section>
  );
}

// ---------- Composants ----------

function SectionComposant({ ed, o }: { ed: Editeur; o: FabricObject }) {
  const m = meta(o);
  if (!m) return null;
  const principal = ed.composantDe(o);
  if (m.instance) {
    const doc = principal ? serialiserObjet(principal) : null;
    const textes = doc ? textesDe(doc) : [];
    return (
      <Section titre={t('Instance')}>
        <p className="aide">
          {principal
            ? t('Copie du composant « {nom} » : elle suit ses changements, sauf les textes remplacés ici.', { nom: meta(principal).nom })
            : t('Son composant a été supprimé.')}
        </p>
        {textes.map((x) => (
          <label key={x.nom} className="img-surcharge">
            <span>{x.nom}</span>
            <input
              value={m.instance?.textes?.[x.nom] ?? x.texte}
              onChange={(e) => ed.surchargerTexte(x.nom, e.target.value === x.texte ? null : e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            />
          </label>
        ))}
        <div className="img-ligne">
          {principal && (
            <button className="bouton petit" onClick={() => ed.selectionner(meta(principal).id)}>
              {t('Voir le composant')}
            </button>
          )}
          {(m.instance.textes || m.instance.images) && (
            <button className="bouton petit" onClick={() => ed.remettreInstance()}>
              {t('Remettre comme le composant')}
            </button>
          )}
          <button className="bouton petit" title={t('Ne suit plus le composant : redevient un calque normal')} onClick={() => ed.detacher()}>
            {t('Détacher')}
          </button>
        </div>
      </Section>
    );
  }
  const n = m.composant ? ed.nombreInstances(o) : 0;
  return (
    <Section titre={t('Composant')}>
      {m.composant ? (
        <>
          <p className="aide">{tn(n, '◆ Composant · {n} instance', '◆ Composant · {n} instances')}</p>
          <div className="img-ligne">
            <button className="bouton petit" title={t('Copie qui suit ce composant (Ctrl+D fait pareil)')} onClick={() => void ed.creerInstance()}>
              <IPlus width={11} height={11} /> {t('Instance')}
            </button>
            <button className="bouton petit" onClick={() => ed.basculerComposant()}>
              {t('Ne plus être un composant')}
            </button>
          </div>
        </>
      ) : (
        <div className="img-ligne">
          <button
            className="bouton petit"
            title={t('Ses copies (instances) suivront chacun de ses changements : une carte de boutique, un bouton…')}
            onClick={() => ed.basculerComposant()}
          >
            ◆ {t('Créer un composant')}
          </button>
        </div>
      )}
    </Section>
  );
}

// ---------- États d'un bouton (survol, appuyé, désactivé, sélectionné) ----------

function SectionEtats({ ed, g }: { ed: Editeur; g: Group }) {
  const m = meta(g);
  if (!m) return null;
  if (!estBouton(m.nom)) {
    // Proposé seulement sur un composant (un bouton réutilisé) : pas sur chaque groupe.
    if (!m.composant) return null;
    return (
      <Section titre={t('États du bouton')}>
        <p className="aide">{t('Un groupe nommé « Bouton… » devient un vrai bouton dans Roblox, avec un aspect au survol, à l’appui…')}</p>
        <div className="img-ligne">
          <button className="bouton petit" onClick={() => ed.renommer(m.id, `Bouton ${m.nom}`)}>
            {t('En faire un bouton')}
          </button>
        </div>
      </Section>
    );
  }
  const etats = ed.etatsDuBouton(g);
  // Instance d'un composant : ses états viennent du composant (ajoutés ici, ils seraient effacés à la recopie).
  const instance = !!m.instance;
  return (
    <Section titre={t('États du bouton')}>
      {ETATS_BOUTON.map((e) => {
        const x = etats.find((y) => y.etat === e.id);
        return (
          <div key={e.id} className="img-etat" title={t(e.aide)}>
            <span>{t(e.nom)}</span>
            {x ? (
              <button
                className="bouton petit"
                title={t('Montre et modifie cet aspect (double-clic sur un calque pour le changer)')}
                onClick={() => ed.selectionner(x.id)}
              >
                {t('Modifier')}
              </button>
            ) : instance ? (
              <span className="attenue">—</span>
            ) : (
              <button
                className="bouton petit"
                title={t('Copie de l’aspect normal, déjà un peu changée : tu la retouches ensuite')}
                onClick={() => void ed.ajouterEtat(e.id)}
              >
                <IPlus width={11} height={11} /> {t('Ajouter')}
              </button>
            )}
          </div>
        );
      })}
      <p className="aide">
        {instance
          ? t('Les états se changent dans le composant : cette copie les suit.')
          : t(
              'Chaque état remplace l’aspect normal dans le jeu. Survol et appui marchent tout seuls ; désactivé et sélectionné, c’est le code du jeu qui les choisit.',
            )}
      </p>
    </Section>
  );
}

/** Calque d'état choisi : rappel de ce qu'il est. */
function InfoEtat({ o }: { o: FabricObject }) {
  const g = o.group;
  const etat = g && estBouton(meta(g)?.nom ?? '') ? etatDuNom(meta(o)?.nom ?? '') : null;
  if (!etat) return null;
  const e = ETATS_BOUTON.find((x) => x.id === etat)!;
  return (
    <Section titre={t('État « {nom} »', { nom: t(e.nom) })}>
      <p className="aide">
        {t('Aspect du bouton « {bouton} » : {quand}. Il est montré ici tant qu’il est choisi.', {
          bouton: meta(g!).nom,
          quand: t(e.aide).toLowerCase(),
        })}
      </p>
    </Section>
  );
}

function refairePolygone(p: Polygon, cotes: number, creux: number): void {
  const xs = p.points.map((q) => q.x);
  const ys = p.points.map((q) => q.y);
  const l = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const centre = p.getCenterPoint();
  meta(p).cotes = cotes;
  meta(p).creux = creux;
  p.set({ points: pointsPolygone(l, h, cotes, creux) });
  p.setDimensions();
  p.setPositionByOrigin(centre, 'center', 'center');
}

// ---------- Calques ----------

const ICONES_TYPE: Record<string, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
  image: IImage,
  texte: ITexte,
  rect: IRectangle,
  ellipse: IEllipse,
  polygone: IPolygone,
  groupe: IGrouper,
};

export function Calques({ ed, calques }: { ed: Editeur; calques: InfoCalque[] }) {
  const [renomme, setRenomme] = useState<string | null>(null);
  const [glisse, setGlisse] = useState<string | null>(null);
  const sel = ed.selection();
  const unGroupe = sel.length === 1 && sel[0] instanceof Group;
  return (
    <section className="img-section img-calques">
      <h4>
        {t('Calques')}
        <span className="img-calques-actions">
          <button className="bouton-icone" title={t('Dupliquer (Ctrl+D)')} disabled={!sel.length} onClick={() => void ed.dupliquer()}>
            <IDupliquer width={14} height={14} />
          </button>
          <button
            className="bouton-icone"
            title={unGroupe ? t('Dégrouper (Ctrl+Maj+G)') : t('Grouper (Ctrl+G)')}
            disabled={!unGroupe && sel.length < 2}
            onClick={() => (unGroupe ? ed.degrouper() : ed.grouper())}
          >
            <IGrouper width={14} height={14} />
          </button>
          <button
            className="bouton-icone"
            title={t('Pixelliser : en faire un calque d’image (pour la gomme et la baguette)')}
            disabled={sel.length !== 1 || sel[0] instanceof ObjetImage}
            onClick={() => void ed.pixelliser()}
          >
            <IPixels width={14} height={14} />
          </button>
          <button className="bouton-icone" title={t('Supprimer (Suppr)')} disabled={!sel.length} onClick={() => ed.supprimer()}>
            <ICorbeille width={14} height={14} />
          </button>
        </span>
      </h4>
      <div className="img-calques-liste">
        {calques.map((c) => {
          const Ic = ICONES_TYPE[c.type] ?? IRectangle;
          const racine = c.niveau === 0;
          return (
            <div
              key={`${c.id}-${c.niveau}`}
              className={`img-calque ${c.selectionne ? 'actif' : ''} ${!c.visible ? 'cache' : ''} ${glisse && glisse !== c.id && racine ? 'cible' : ''}`}
              style={{ paddingLeft: 8 + c.niveau * 16 }}
              draggable={racine && renomme !== c.id}
              onDragStart={() => setGlisse(c.id)}
              onDragEnd={() => setGlisse(null)}
              onDragOver={(e) => racine && glisse && e.preventDefault()}
              onDrop={() => {
                if (glisse && glisse !== c.id) ed.deplacerCalque(glisse, c.id);
                setGlisse(null);
              }}
              onClick={(e) => ed.selectionner(c.id, racine && (e.shiftKey || e.ctrlKey))}
              onDoubleClick={() => racine && setRenomme(c.id)}
            >
              <Ic width={14} height={14} className="img-calque-type" />
              {renomme === c.id ? (
                <input
                  autoFocus
                  defaultValue={c.nom}
                  onBlur={(e) => {
                    ed.renommer(c.id, e.target.value);
                    setRenomme(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenomme(null);
                    e.stopPropagation();
                  }}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <span className="img-calque-nom">
                  {c.role && (
                    <span
                      className={`img-calque-role ${c.role}`}
                      title={c.role === 'composant' ? t('Composant : ses instances le suivent') : t('Instance d’un composant')}
                    >
                      {c.role === 'composant' ? '◆' : '◇'}
                    </span>
                  )}
                  {c.nom}
                  {c.dispose && (
                    <span className="img-calque-dispose" title={t('Rangé automatiquement')}>
                      ⇅
                    </span>
                  )}
                  {c.masque && <IMasque width={11} height={11} className="img-calque-masque" />}
                </span>
              )}
              {racine && (
                <>
                  <button
                    className="bouton-icone"
                    title={c.verrou ? t('Déverrouiller') : t('Verrouiller')}
                    onClick={(e) => {
                      e.stopPropagation();
                      ed.basculerVerrou(c.id);
                    }}
                  >
                    {c.verrou ? <ICadenas width={13} height={13} /> : <ICadenasOuvert width={13} height={13} className="img-discret" />}
                  </button>
                  <button
                    className="bouton-icone"
                    title={c.visible ? t('Cacher') : t('Montrer')}
                    onClick={(e) => {
                      e.stopPropagation();
                      ed.basculerVisible(c.id);
                    }}
                  >
                    {c.visible ? <IOeil width={13} height={13} /> : <IOeilBarre width={13} height={13} />}
                  </button>
                </>
              )}
            </div>
          );
        })}
        {!calques.length && <p className="aide img-vide-calques">{t('Aucun calque : dessine une forme, écris un texte ou glisse une image ici.')}</p>}
      </div>
    </section>
  );
}

// ---------- Aperçus ----------

/** Rendu du document (rafraîchi 400 ms après la dernière modification). */
function useRendu(ed: Editeur, actif: boolean, echelle: number): HTMLCanvasElement | null {
  const [rendu, setRendu] = useState<HTMLCanvasElement | null>(null);
  const modifie = ed.modifie;
  useEffect(() => {
    if (!actif) return;
    const id = window.setTimeout(
      () =>
        void ed
          .exporter(echelle)
          .then(setRendu)
          .catch(() => {}),
      400,
    );
    return () => window.clearTimeout(id);
  }, [ed, actif, modifie, echelle]);
  return rendu;
}

function Dessin({ dessiner, l, h, deps }: { dessiner: (c: CanvasRenderingContext2D) => void; l: number; h: number; deps: unknown[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: deps donnés par l'appelant
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    dessiner(ctx);
  }, deps);
  return <canvas ref={ref} width={l} height={h} style={{ width: l, height: h }} />;
}

export function Lisibilite({ ed, cercle }: { ed: Editeur; cercle: boolean }) {
  const rendu = useRendu(ed, true, Math.min(1, 512 / Math.max(ed.largeur, ed.hauteur)));
  const large = ed.largeur / ed.hauteur > 1.2;
  const tailles = large ? [240, 120] : [150, 64];
  return (
    <section className="img-section">
      <h4>{t('Lisibilité')}</h4>
      <p className="aide img-note">
        {large
          ? t('Ta miniature telle qu’on la voit dans la liste des jeux.')
          : cercle
            ? t('Ton icône en petit, découpée en cercle comme sur Roblox.')
            : t('Ton image en petit.')}
      </p>
      {[
        ['#191919', t('fond sombre')],
        ['#f2f2f2', t('fond clair')],
      ].map(([fond, nom]) => (
        <div key={fond} className="img-lisible" style={{ background: fond }} title={nom}>
          {tailles.map((tl) => {
            const h = large ? Math.round((tl * ed.hauteur) / ed.largeur) : tl;
            return (
              <Dessin
                key={tl}
                l={tl}
                h={h}
                deps={[rendu, cercle]}
                dessiner={(ctx) => {
                  if (!rendu) return;
                  ctx.save();
                  if (cercle && !large) {
                    ctx.beginPath();
                    ctx.arc(tl / 2, h / 2, tl / 2, 0, Math.PI * 2);
                    ctx.clip();
                  } else if (!large) {
                    ctx.beginPath();
                    ctx.roundRect(0, 0, tl, h, tl * 0.18);
                    ctx.clip();
                  }
                  ctx.imageSmoothingQuality = 'high';
                  ctx.drawImage(rendu, 0, 0, tl, h);
                  ctx.restore();
                }}
              />
            );
          })}
        </div>
      ))}
    </section>
  );
}

export function Repetition({ ed, onDecaler }: { ed: Editeur; onDecaler: () => void }) {
  const rendu = useRendu(ed, true, Math.min(1, 256 / Math.max(ed.largeur, ed.hauteur)));
  const n = 264;
  return (
    <section className="img-section">
      <h4>{t('Texture qui se répète')}</h4>
      <p className="aide img-note">{t('3 × 3 copies côte à côte : les raccords doivent être invisibles.')}</p>
      <div className="img-tuile">
        <Dessin
          l={n}
          h={n}
          deps={[rendu]}
          dessiner={(ctx) => {
            if (!rendu) return;
            const k = n / 3 / Math.max(rendu.width, rendu.height);
            const w = rendu.width * k;
            const h = rendu.height * k;
            for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) ctx.drawImage(rendu, i * w, j * h, w, h);
          }}
        />
      </div>
      <button
        className="bouton petit"
        title={t('Fusionne les calques et décale l’image de moitié : les raccords arrivent au milieu, pour les retoucher au pinceau')}
        onClick={onDecaler}
      >
        {t('Décaler de moitié')}
      </button>
    </section>
  );
}

/** Dessine `img` étiré en 9 morceaux (comme ScaleType = Slice de Roblox). */
function neufMorceaux(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, s: Slice, k: number, l: number, h: number, e: number): void {
  const W = img.width;
  const H = img.height;
  const [g, d, ht, b] = [s.g * k, s.d * k, s.h * k, s.b * k];
  const xs = [0, g, W - d, W];
  const ys = [0, ht, H - b, H];
  const dx = [0, g * e, l - d * e, l];
  const dy = [0, ht * e, h - b * e, h];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const sw = xs[i + 1] - xs[i];
      const sh = ys[j + 1] - ys[j];
      const dw = dx[i + 1] - dx[i];
      const dh = dy[j + 1] - dy[j];
      if (sw > 0 && sh > 0 && dw > 0 && dh > 0) ctx.drawImage(img, xs[i], ys[j], sw, sh, dx[i], dy[j], dw, dh);
    }
}

export function NeufSlice({ ed, onMessage }: { ed: Editeur; onMessage: (m: string) => void }) {
  const echelle = Math.min(1, 256 / Math.max(ed.largeur, ed.hauteur));
  const rendu = useRendu(ed, true, echelle);
  const s = ed.slice ?? { g: 0, h: 0, d: 0, b: 0 };
  const texte = `Rect.new(${s.g}, ${s.h}, ${ed.largeur - s.d}, ${ed.hauteur - s.b})`;
  const champ = (cle: keyof Slice, nom: string) => (
    <label>
      {nom} <input type="number" min={0} value={s[cle]} onChange={(e) => ed.reglerSlice({ ...s, [cle]: Number(e.target.value) })} />
    </label>
  );
  const apercus: [number, number][] = [
    [90, 60],
    [240, 60],
    [120, 150],
  ];
  return (
    <section className="img-section">
      <h4>{t('9-slice (interface qui s’étire)')}</h4>
      <p className="aide img-note">
        {t('Glisse les lignes rouges : les coins ne bougent pas, les bords et le centre s’étirent. Dans Roblox : ScaleType = Slice et SliceCenter.')}
      </p>
      <div className="img-grille2">
        {champ('g', t('Gauche'))}
        {champ('d', t('Droite'))}
        {champ('h', t('Haut'))}
        {champ('b', t('Bas'))}
      </div>
      <div className="img-copier">
        <code>{texte}</code>
        <button
          className="bouton petit"
          onClick={() => {
            void api.copier(texte);
            onMessage(t('SliceCenter copié'));
          }}
        >
          {t('Copier')}
        </button>
      </div>
      <div className="img-slices">
        {apercus.map(([l, h]) => (
          <Dessin
            key={`${l}x${h}`}
            l={l}
            h={h}
            deps={[rendu, texte]}
            dessiner={(ctx) =>
              rendu && neufMorceaux(ctx, rendu, s, echelle, l, h, Math.min(1, Math.min(l, h) / 2 / Math.max(1, Math.max(s.g, s.d, s.h, s.b) * echelle)) * 1)
            }
          />
        ))}
      </div>
    </section>
  );
}

// ---------- Export multi-tailles ----------

export async function exporterTailles(ed: Editeur, nom: string, tailles: number[]): Promise<{ nom: string; octets: Uint8Array }[]> {
  const grand = Math.max(ed.largeur, ed.hauteur);
  const plein = await ed.exporter(1);
  const res: { nom: string; octets: Uint8Array }[] = [];
  for (const tl of tailles) {
    const c = tl >= grand ? plein : reduire(plein, tl);
    const out = canvasDe(c.width, c.height);
    ctx2d(out).drawImage(c, 0, 0);
    const b = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/png'));
    if (b) res.push({ nom: `${nom}-${tl}`, octets: new Uint8Array(await b.arrayBuffer()) });
  }
  return res;
}
