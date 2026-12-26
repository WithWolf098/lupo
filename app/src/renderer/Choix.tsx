// Menu déroulant au style Lupo, à la place du <select> natif de Windows.
// S'utilise comme un <select> : mêmes <option> en enfants, même onChange(e.target.value).
import { Children, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ICoche } from './icones';

type ValeurBrute = string | number;
type Option = { valeur: string; contenu: ReactNode; desactive: boolean; style?: CSSProperties };
type PropsOption = { value?: ValeurBrute; children?: ReactNode; disabled?: boolean; style?: CSSProperties };

export type PropsChoix = {
  value: ValeurBrute;
  onChange?: (e: { target: { value: string } }) => void;
  children?: ReactNode;
  className?: string;
  title?: string;
  disabled?: boolean;
  style?: CSSProperties;
};

/** Lit les <option> données en enfants (listes et conditions comprises). */
function lireOptions(enfants: ReactNode): Option[] {
  const out: Option[] = [];
  Children.forEach(enfants, (e) => {
    if (!isValidElement(e)) return;
    const p = (e as ReactElement<PropsOption>).props;
    if (e.type !== 'option') {
      out.push(...lireOptions(p.children)); // fragment
      return;
    }
    const valeur = p.value !== undefined ? String(p.value) : typeof p.children === 'string' ? p.children : '';
    out.push({ valeur, contenu: p.children, desactive: !!p.disabled, style: p.style });
  });
  return out;
}

export default function Choix({ value, onChange, children, className, title, disabled, style }: PropsChoix) {
  const options = lireOptions(children);
  const actuelle = options.findIndex((o) => o.valeur === String(value));
  const [ouvert, setOuvert] = useState(false);
  const [survol, setSurvol] = useState(-1);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number; minWidth: number; maxHeight: number; enHaut: boolean } | null>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  const fermer = () => {
    setOuvert(false);
    setPlace(null);
  };
  const ouvrir = () => {
    if (disabled || !options.length) return;
    setSurvol(actuelle >= 0 ? actuelle : options.findIndex((o) => !o.desactive));
    setOuvert(true);
  };
  const choisir = (i: number) => {
    const o = options[i];
    if (!o || o.desactive) return;
    fermer();
    if (o.valeur !== String(value)) onChange?.({ target: { value: o.valeur } });
  };

  // Place la liste sous le bouton (au-dessus s'il manque de la place en bas).
  useLayoutEffect(() => {
    if (!ouvert || !bouton.current) return;
    const r = bouton.current.getBoundingClientRect();
    const bas = window.innerHeight - r.bottom - 8;
    const haut = r.top - 8;
    const enHaut = bas < 180 && haut > bas;
    setPlace({ left: r.left, ...(enHaut ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }), minWidth: r.width, maxHeight: Math.min(320, enHaut ? haut : bas), enHaut });
  }, [ouvert]);

  // Garde la ligne survolée visible quand on se déplace au clavier.
  useEffect(() => {
    if (!ouvert || survol < 0) return;
    liste.current?.children[survol]?.scrollIntoView({ block: 'nearest' });
  }, [ouvert, survol, place]);

  // Ferme au clic ailleurs, au défilement de la page et au redimensionnement.
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => {
      const c = e.target as Node;
      if (!bouton.current?.contains(c) && !liste.current?.contains(c)) fermer();
    };
    const defile = (e: Event) => {
      // Seulement si le bouton bouge avec (pas un chat qui défile à côté).
      if ((e.target as Node).contains(bouton.current)) fermer();
    };
    document.addEventListener('mousedown', dehors, true);
    window.addEventListener('scroll', defile, true);
    window.addEventListener('resize', fermer);
    window.addEventListener('blur', fermer);
    return () => {
      document.removeEventListener('mousedown', dehors, true);
      window.removeEventListener('scroll', defile, true);
      window.removeEventListener('resize', fermer);
      window.removeEventListener('blur', fermer);
    };
  }, [ouvert]);

  const deplacer = (depart: number, pas: number) => {
    for (let i = depart + pas, n = 0; n < options.length; i += pas, n++) {
      const j = (i + options.length) % options.length;
      if (!options[j].desactive) return j;
    }
    return depart;
  };

  const touche = (e: KeyboardEvent) => {
    if (disabled) return;
    if (!ouvert) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        ouvrir();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      fermer();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSurvol((s) => deplacer(s, e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setSurvol(e.key === 'Home' ? deplacer(-1, 1) : deplacer(options.length, -1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choisir(survol);
    } else if (e.key === 'Tab') {
      fermer();
    }
  };

  const choisie = options[actuelle] ?? options[0];
  return (
    <>
      <button
        ref={bouton}
        type="button"
        className={`menu-choix${ouvert ? ' ouvert' : ''}${className ? ` ${className}` : ''}`}
        style={{ ...style, ...choisie?.style }}
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        onClick={() => (ouvert ? fermer() : ouvrir())}
        onKeyDown={touche}
      >
        <span className="menu-choix-texte">{choisie?.contenu}</span>
        <svg className="menu-choix-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {ouvert &&
        place &&
        createPortal(
          <div
            ref={liste}
            className={`menu-choix-liste${place.enHaut ? ' en-haut' : ''}`}
            role="listbox"
            style={{ left: place.left, top: place.top, bottom: place.bottom, minWidth: place.minWidth, maxHeight: place.maxHeight }}
            onMouseDown={(e) => e.preventDefault()} // garde le focus sur le bouton
          >
            {options.map((o, i) => (
              <div
                key={`${o.valeur}-${i}`}
                role="option"
                aria-selected={i === actuelle}
                aria-disabled={o.desactive}
                className={`menu-choix-option${i === actuelle ? ' actif' : ''}${i === survol ? ' survol' : ''}${o.desactive ? ' desactive' : ''}`}
                style={o.style}
                onMouseEnter={() => !o.desactive && setSurvol(i)}
                onClick={() => choisir(i)}
              >
                <span className="menu-choix-texte">{o.contenu}</span>
                {i === actuelle && <ICoche className="menu-choix-coche" width={13} height={13} strokeWidth={2.4} />}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
