import { useEffect, useRef, useState } from 'react';
import type { ApparenceProjet, Projet } from '../shared/api';
import { api, messageErreur } from './api';
import { IImage, IX } from './icones';
import { t } from './i18n';

/** Emojis proposés pour l'icône d'un projet (Accueil → Éditer). */
const EMOJIS: [string, string[]][] = [
  ['Jeux', ['🎮', '🕹️', '👾', '🎯', '🏆', '🎲', '🧩', '🃏', '🏁', '🎁', '🥇', '🎪']],
  ['Aventure', ['⚔️', '🛡️', '🏹', '🗡️', '🏰', '🐉', '🧙', '💀', '🔮', '🧪', '👑', '🗺️']],
  ['Monde', ['🏝️', '🌋', '🌲', '🏔️', '🌊', '🏙️', '🏠', '🚀', '🪐', '🌙', '☀️', '🌵']],
  ['Animaux', ['🐺', '🦊', '🐱', '🐶', '🐸', '🦈', '🦄', '🐝', '🐧', '🦖', '🐙', '🦉']],
  ['Objets', ['💎', '🪙', '💰', '🧱', '⚡', '🔥', '❄️', '⭐', '🌈', '🍀', '💣', '🔑']],
  ['Fun', ['🍕', '🍩', '🍔', '🎨', '🎵', '⚽', '🏀', '🏎️', '🤖', '👻', '🎃', '😎']],
];

/** Couleurs de fond (palette douce de la carte du jeu, va avec le noir chaud). */
const COULEURS = ['#e3b341', '#7cc86b', '#4fc1b5', '#62acf0', '#a28be6', '#d7799e', '#e8735f', '#eb8f4f', '#c9a97a', '#9fb2c8', '#8fa876'];

/** Style d'une carte de projet colorée (variable CSS lue par `.teinte`). */
export const styleTeinte = (p: Projet) => (p.couleur ? ({ '--teinte': p.couleur } as React.CSSProperties) : undefined);

/** Carré d'icône d'un projet : image, emoji ou 2 premières lettres. */
export function VignetteProjet({ projet: p }: { projet: Projet }) {
  if (p.icone?.startsWith('data:'))
    return (
      <span className="vignette-projet image">
        <img src={p.icone} alt="" draggable={false} />
      </span>
    );
  if (p.icone)
    return (
      <span className="vignette-projet emoji" aria-hidden>
        {p.icone}
      </span>
    );
  return <span className="vignette-projet">{p.nom.slice(0, 2).toUpperCase()}</span>;
}

/** Fenêtre « Personnaliser » : nom affiché, icône (emoji ou image de l'ordinateur) + couleur du fond. Chaque choix est enregistré tout de suite. */
export function FenetreApparence({ projet, onFermer, onChange }: { projet: Projet; onFermer: () => void; onChange: () => void }) {
  const [p, setP] = useState(projet);
  const [erreur, setErreur] = useState('');
  const attente = useRef(0);
  const [nom, setNom] = useState(projet.nom);
  const attenteNom = useRef(0);

  useEffect(() => {
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [onFermer]);

  async function changer(c: ApparenceProjet) {
    setErreur('');
    setP((x) => ({ ...x, ...c, icone: 'icone' in c ? c.icone || undefined : x.icone, couleur: 'couleur' in c ? c.couleur || undefined : x.couleur }));
    try {
      await api.modifierProjet(projet.chemin, c);
      onChange();
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  async function image() {
    try {
      const d = await api.choisirIconeProjet();
      if (d) await changer({ icone: d });
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="modale fenetre-apparence">
        <div className="apparence-tete">
          <div className={`carte-projet apercu${p.couleur ? ' teinte' : ''}`} style={styleTeinte(p)}>
            <VignetteProjet projet={p} />
            <span className="infos-projet">
              <strong>{p.nom}</strong>
              <span className="attenue petit">{t('Aperçu sur l’Accueil')}</span>
            </span>
          </div>
          <button type="button" className="bouton-icone" title={t('Fermer')} onClick={onFermer}>
            <IX />
          </button>
        </div>

        <h3>{t('Nom')}</h3>
        <input
          className="champ-nom-projet"
          value={nom}
          maxLength={80}
          spellCheck={false}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          title={t('Nom affiché dans Lupo (le dossier garde son nom)')}
          onChange={(e) => {
            const n = e.target.value;
            setNom(n);
            clearTimeout(attenteNom.current);
            if (n.trim()) attenteNom.current = window.setTimeout(() => void changer({ nom: n.trim() }), 400);
          }}
          onBlur={() => {
            clearTimeout(attenteNom.current);
            if (!nom.trim()) setNom(p.nom);
            else if (nom.trim() !== p.nom) void changer({ nom: nom.trim() });
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />

        <h3>{t('Icône')}</h3>
        <div className="apparence-ligne">
          <button type="button" className={`pilule-choix${!p.icone ? ' choisi' : ''}`} onClick={() => changer({ icone: '' })}>
            <span className="lettres">{p.nom.slice(0, 2).toUpperCase()}</span> {t('Lettres')}
          </button>
          <button type="button" className={`pilule-choix${p.icone?.startsWith('data:') ? ' choisi' : ''}`} onClick={image}>
            <IImage width={15} height={15} /> {t('Image de l’ordinateur…')}
          </button>
        </div>
        <div className="grille-emojis">
          {EMOJIS.map(([groupe, liste]) => (
            <div key={groupe} className="groupe-emojis">
              <span className="attenue petit">{t(groupe)}</span>
              <div>
                {liste.map((e) => (
                  <button key={e} type="button" className={p.icone === e ? 'choisi' : ''} onClick={() => changer({ icone: e })}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <h3>{t('Couleur du fond')}</h3>
        <div className="apparence-ligne couleurs">
          <button type="button" className={`pastille-couleur aucune${!p.couleur ? ' choisi' : ''}`} title={t('Aucune')} onClick={() => changer({ couleur: '' })}>
            <IX width={12} height={12} />
          </button>
          {COULEURS.map((c) => (
            <button
              key={c}
              type="button"
              className={`pastille-couleur${p.couleur === c ? ' choisi' : ''}`}
              style={{ background: c }}
              title={c}
              onClick={() => changer({ couleur: c })}
            />
          ))}
          <label className={`pastille-couleur autre${p.couleur && !COULEURS.includes(p.couleur) ? ' choisi' : ''}`} title={t('Autre couleur…')}>
            <input
              type="color"
              value={p.couleur ?? '#4cc97f'}
              onChange={(e) => {
                // Le sélecteur envoie une valeur à chaque mouvement : enregistrée quand il se calme.
                const c = e.target.value;
                setP((x) => ({ ...x, couleur: c }));
                clearTimeout(attente.current);
                attente.current = window.setTimeout(() => void changer({ couleur: c }), 250);
              }}
            />
          </label>
        </div>

        {erreur && <p className="erreur-texte">{erreur}</p>}
        <div className="modale-actions">
          <button type="button" className="bouton principal" onClick={onFermer}>
            {t('Terminé')}
          </button>
        </div>
      </div>
    </div>
  );
}
