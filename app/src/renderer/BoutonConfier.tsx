// Bouton qui confie un texte tout prêt à un agent : le clic envoie comme avant (agent libre),
// la flèche à côté laisse choisir la conversation (un agent déjà ouvert) ou une nouvelle conversation.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { etatDe, nomAgent, useAgents } from './agents';
import type { Destination } from './demandesAgent';
import { ICoche, IPlus } from './icones';
import { t } from './i18n';

export function BoutonConfier({
  projet,
  onConfier,
  children,
  className = 'bouton principal',
  title,
  disabled,
  submit,
  seulMenu,
  titreMenu,
}: {
  projet: string;
  onConfier: (dest: Destination) => void;
  children: ReactNode;
  className?: string;
  title?: string;
  disabled?: boolean;
  /** Le bouton principal valide le formulaire qui le contient (au lieu d'appeler `onConfier('auto')`). */
  submit?: boolean;
  /** Un seul bouton (le contenu `children`) qui ouvre directement la liste des agents, sans envoi « automatique ». */
  seulMenu?: boolean;
  /** Titre de la liste (par défaut « Envoyer à »). */
  titreMenu?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const racine = useRef<HTMLSpanElement>(null);
  const fleche = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const { agents, actif } = useAgents(projet);
  const claudes = agents.filter((a) => !a.fiche);

  const fermer = () => {
    setOuvert(false);
    setPlace(null);
  };

  // Liste alignée sur le bord droit du bouton, sous lui (au-dessus s'il manque de la place).
  useLayoutEffect(() => {
    if (!ouvert || !fleche.current || !racine.current) return;
    const r = racine.current.getBoundingClientRect();
    const bas = window.innerHeight - r.bottom - 8;
    const haut = r.top - 8;
    const enHaut = bas < 220 && haut > bas;
    const largeur = 280;
    setPlace({
      left: Math.max(8, Math.min(r.right - largeur, window.innerWidth - largeur - 8)),
      ...(enHaut ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      maxHeight: Math.min(360, enHaut ? haut : bas),
    });
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => {
      const c = e.target as Node;
      if (!racine.current?.contains(c) && !liste.current?.contains(c)) fermer();
    };
    const defile = (e: Event) => {
      if (!liste.current?.contains(e.target as Node)) fermer();
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      fermer();
    };
    document.addEventListener('mousedown', dehors, true);
    window.addEventListener('scroll', defile, true);
    window.addEventListener('resize', fermer);
    window.addEventListener('blur', fermer);
    window.addEventListener('keydown', echap, true);
    return () => {
      document.removeEventListener('mousedown', dehors, true);
      window.removeEventListener('scroll', defile, true);
      window.removeEventListener('resize', fermer);
      window.removeEventListener('blur', fermer);
      window.removeEventListener('keydown', echap, true);
    };
  }, [ouvert]);

  const choisir = (dest: Destination) => {
    fermer();
    onConfier(dest);
  };

  return (
    <span className="confier" ref={racine}>
      {!seulMenu && (
        <button
          type={submit ? 'submit' : 'button'}
          className={`${className} confier-principal`}
          title={title}
          disabled={disabled}
          onClick={submit ? undefined : () => onConfier('auto')}
        >
          {children}
        </button>
      )}
      <button
        ref={fleche}
        type="button"
        className={seulMenu ? className : `${className} confier-fleche${ouvert ? ' ouvert' : ''}`}
        title={seulMenu ? title : t('Choisir l’agent ou une nouvelle conversation')}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        disabled={disabled}
        onClick={() => (ouvert ? fermer() : setOuvert(true))}
      >
        {seulMenu ? (
          children
        ) : (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m6 9 6 6 6-6" />
          </svg>
        )}
      </button>
      {ouvert &&
        place &&
        createPortal(
          <div ref={liste} className="menu-agents confier-liste" role="menu" style={{ left: place.left, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}>
            <div className="menu-agents-titre">{titreMenu ?? t('Envoyer à')}</div>
            <button className="menu-agents-ligne" role="menuitem" onClick={() => choisir('auto')} title={t('Un agent libre s’en charge (ou un nouveau)')}>
              <span className="confier-nom">{t('Automatique')}</span>
              <em className="pret">{t('agent libre')}</em>
            </button>
            {claudes.map((a) => {
              const e = etatDe(a);
              return (
                <button key={a.id} className="menu-agents-ligne" role="menuitem" onClick={() => choisir({ agent: a.id })} title={a.titre || undefined}>
                  <span className={`point ${e === 'travail' ? 'ok pulse' : e === 'attente' ? 'attente' : e === 'erreur' ? 'erreur' : ''}`} />
                  <span className="confier-nom">{nomAgent(a)}</span>
                  <span className="attenue tronque confier-titre">{a.titre || (a.elements.length ? '' : t('libre'))}</span>
                  {a.id === actif && <ICoche className="confier-coche" width={12} height={12} strokeWidth={2.4} />}
                </button>
              );
            })}
            <div className="menu-agents-titre" />
            <button className="menu-agents-ligne" role="menuitem" onClick={() => choisir('nouvelle')}>
              <IPlus width={14} height={14} />
              <span className="confier-nom">{t('Nouvelle conversation')}</span>
            </button>
          </div>,
          document.body,
        )}
    </span>
  );
}
