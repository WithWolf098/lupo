// Bouton qui confie un texte tout prêt à un agent : le clic envoie comme avant (agent libre),
// la flèche à côté laisse choisir la conversation (un agent déjà ouvert) ou une nouvelle conversation.
// Avec `chatgpt` (et ChatGPT connecté), le clic ouvre la liste : Claude ou ChatGPT.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useChatgptPret } from './Chatgpt';
import type { Destination } from './demandesAgent';
import { Destinations } from './Destinations';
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
  chatgpt,
  defaut = 'auto',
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
  /** Proposer aussi ChatGPT : la demande a un sens pour un conseiller qui ne modifie rien. */
  chatgpt?: boolean;
  /** Destination du clic direct (sans passer par la liste). */
  defaut?: Destination;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const racine = useRef<HTMLSpanElement>(null);
  const fleche = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const deux = useChatgptPret() && !!chatgpt;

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
      maxHeight: Math.min(420, enHaut ? haut : bas),
    });
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => {
      const c = e.target as Node;
      if (!racine.current?.contains(c) && !liste.current?.contains(c)) fermer();
    };
    const defile = (e: Event) => {
      // Seulement si le bouton bouge avec : un chat qui défile à côté (agent au travail) ne ferme pas la liste.
      if ((e.target as Node).contains(racine.current)) fermer();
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
          onClick={submit ? undefined : deux ? () => (ouvert ? fermer() : setOuvert(true)) : () => onConfier(defaut)}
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
          <div ref={liste} className="menu-agents confier-liste" role="menu" style={{ left: place.left, right: 'auto', top: place.top ?? 'auto', bottom: place.bottom, maxHeight: place.maxHeight }}>
            <Destinations projet={projet} chatgpt={deux} titre={titreMenu} onChoisir={choisir} />
          </div>,
          document.body,
        )}
    </span>
  );
}
