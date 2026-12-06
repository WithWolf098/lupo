import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { BARRES, resoudreBarre, type IdBarre, type ReglageBarre } from '../shared/api';
import { useDispo } from './disposition';
import { ICrayon, IX } from './icones';
import { t } from './i18n';

/** Un bouton d'une barre personnalisable. */
export interface ElementBarre {
  /** Nom (déjà traduit) montré dans le bandeau des boutons masqués et à la place d'un bouton caché pour l'instant. */
  libelle: string;
  icone: ReactNode;
  /** Le vrai bouton (null / false = caché pour l'instant, ex. « Diffuser » avec un seul agent). */
  rendu: () => ReactNode;
}

type Zone = keyof ReglageBarre;
const ZONES: Zone[] = ['gauche', 'droite', 'masques'];
const idZone = (z: Zone) => `zone:${z}`;

/** Zone qui contient `id` (un bouton ou une zone). */
function zoneDe(b: ReglageBarre, id: string): Zone | undefined {
  if (id.startsWith('zone:')) return id.slice(5) as Zone;
  return ZONES.find((z) => b[z].includes(id));
}

/** Ouvre le mode « Personnaliser » d'une barre (menu Ctrl+K, Réglages). */
export const personnaliserBarre = (barre: IdBarre) => window.dispatchEvent(new CustomEvent('lupo:personnaliser', { detail: barre }));

// Sous le pointeur d'abord (passer d'une barre au bandeau), sinon le plus proche (glisser au clavier).
const collision: CollisionDetection = (args) => {
  const sous = pointerWithin(args);
  return sous.length ? sous : closestCenter(args);
};

function Puce({ el }: { el: ElementBarre }) {
  return (
    <span className="puce-element">
      {el.icone}
      <span>{el.libelle}</span>
    </span>
  );
}

function ElementTriable({
  id,
  el,
  masque,
  onMasquer,
  onAjouter,
}: {
  id: string;
  el: ElementBarre;
  masque: boolean;
  onMasquer: () => void;
  onAjouter: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`element-barre ${isDragging ? 'fantome' : ''} ${masque ? 'dans-bandeau' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      title={masque ? t('Glisse dans la barre, ou clique pour l’ajouter') : el.libelle}
      onClick={masque ? onAjouter : undefined}
      {...attributes}
      {...listeners}
    >
      <div className="element-barre-contenu">{masque ? <Puce el={el} /> : el.rendu() || <Puce el={el} />}</div>
      {!masque && (
        <button
          className="element-barre-masquer"
          title={t('Masquer')}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onMasquer();
          }}
        >
          <IX width={9} height={9} strokeWidth={3} />
        </button>
      )}
    </div>
  );
}

function ZoneTriable({
  zone,
  ids,
  elements,
  className,
  vide,
  onMasquer,
  onAjouter,
}: {
  zone: Zone;
  ids: string[];
  elements: Record<string, ElementBarre>;
  className: string;
  vide?: string;
  onMasquer: (id: string) => void;
  onAjouter: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: idZone(zone) });
  return (
    <SortableContext id={idZone(zone)} items={ids} strategy={horizontalListSortingStrategy}>
      <div ref={setNodeRef} className={`${className} ${isOver ? 'survolee' : ''}`}>
        {ids.map(
          (id) =>
            elements[id] && (
              <ElementTriable key={id} id={id} el={elements[id]} masque={zone === 'masques'} onMasquer={() => onMasquer(id)} onAjouter={() => onAjouter(id)} />
            ),
        )}
        {!ids.length && vide && <span className="zone-vide">{vide}</span>}
      </div>
    </SortableContext>
  );
}

/**
 * Barre d'outils personnalisable : en temps normal, les vrais boutons dans l'ordre choisi ;
 * en mode « Personnaliser » (clic droit sur la barre, menu Ctrl+K), on les range par glisser-déposer
 * et un bandeau sous la barre garde les boutons masqués. Enregistré dans les préférences (disposition).
 */
export function BarrePerso({ barre, elements, actif }: { barre: IdBarre; elements: Record<string, ElementBarre>; actif: boolean }) {
  const [reglage, , enregistrer] = useDispo(barre === 'projet' ? 'barreProjet' : 'barreTitre');
  const enregistree = resoudreBarre(barre, reglage);
  const avecGauche = BARRES[barre].gauche.length > 0;

  const [edition, setEdition] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const droiteRef = useRef<HTMLDivElement>(null);

  // Pendant un glisser : copie de travail (les boutons changent de zone au survol), enregistrée au lâcher.
  const [brouillon, setBrouillonEtat] = useState<ReglageBarre | null>(null);
  const brouillonRef = useRef<ReglageBarre | null>(null);
  const setBrouillon = (b: ReglageBarre | null) => {
    brouillonRef.current = b;
    setBrouillonEtat(b);
  };
  const [glisse, setGlisse] = useState<string | null>(null);
  const b = brouillon ?? enregistree;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Clic droit sur la barre → « Personnaliser la barre ».
  useEffect(() => {
    const parent = droiteRef.current?.parentElement;
    if (!parent) return;
    const f = (e: MouseEvent) => {
      if (edition) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY });
    };
    parent.addEventListener('contextmenu', f);
    return () => parent.removeEventListener('contextmenu', f);
  }, [edition]);

  useEffect(() => {
    if (!menu) return;
    const fermer = (e: Event) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.menu-contexte')) setMenu(null);
    };
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    window.addEventListener('mousedown', fermer);
    window.addEventListener('keydown', echap);
    return () => {
      window.removeEventListener('mousedown', fermer);
      window.removeEventListener('keydown', echap);
    };
  }, [menu]);

  // Menu Ctrl+K / Réglages ; on quitte le mode quand la barre n'est plus affichée.
  useEffect(() => {
    if (!actif) {
      setEdition(false);
      return;
    }
    const f = (e: Event) => (e as CustomEvent<IdBarre>).detail === barre && setEdition(true);
    window.addEventListener('lupo:personnaliser', f);
    return () => window.removeEventListener('lupo:personnaliser', f);
  }, [actif, barre]);

  useEffect(() => {
    if (!edition) return;
    const echap = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !brouillonRef.current) setEdition(false);
    };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [edition]);

  // Place du bandeau : sous la barre.
  const [place, setPlace] = useState<{ top: number; left: number; right: number } | null>(null);
  const placer = useCallback(() => {
    const r = droiteRef.current?.parentElement?.getBoundingClientRect();
    if (r) setPlace({ top: r.bottom + 8, left: r.left + 12, right: window.innerWidth - r.right + 12 });
  }, []);
  useLayoutEffect(() => {
    if (!edition) return;
    placer();
    window.addEventListener('resize', placer);
    return () => window.removeEventListener('resize', placer);
  }, [edition, placer]);

  const changer = (n: ReglageBarre) => enregistrer(n);
  const masquer = (id: string) => {
    const z = zoneDe(b, id);
    if (!z || z === 'masques') return;
    changer({ ...b, [z]: b[z].filter((x) => x !== id), masques: [...b.masques, id] });
  };
  const ajouter = (id: string) => {
    const z: Zone = avecGauche && BARRES[barre].gauche.includes(id) ? 'gauche' : 'droite';
    changer({ ...b, masques: b.masques.filter((x) => x !== id), [z]: [...b[z], id] });
  };

  const debut = (e: DragStartEvent) => {
    setBrouillon(enregistree);
    setGlisse(String(e.active.id));
  };
  const survol = ({ active, over }: DragOverEvent) => {
    const c = brouillonRef.current;
    if (!c || !over) return;
    const id = String(active.id);
    const de = zoneDe(c, id);
    const vers = zoneDe(c, String(over.id));
    if (!de || !vers || de === vers) return;
    const dst = c[vers].filter((x) => x !== id);
    const i = String(over.id).startsWith('zone:') ? dst.length : dst.indexOf(String(over.id));
    dst.splice(i < 0 ? dst.length : i, 0, id);
    setBrouillon({ ...c, [de]: c[de].filter((x) => x !== id), [vers]: dst });
  };
  const fin = ({ active, over }: DragEndEvent) => {
    let c = brouillonRef.current;
    if (c && over) {
      const id = String(active.id);
      const z = zoneDe(c, id);
      if (z && z === zoneDe(c, String(over.id)) && !String(over.id).startsWith('zone:')) {
        const a = c[z].indexOf(id);
        const n = c[z].indexOf(String(over.id));
        if (a !== n) c = { ...c, [z]: arrayMove(c[z], a, n) };
      }
    }
    if (c) changer(c);
    setBrouillon(null);
    setGlisse(null);
  };
  const annuler = () => {
    setBrouillon(null);
    setGlisse(null);
  };

  const menuContexte = menu && (
    <div className="menu-contexte" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 50) }}>
      <button
        onClick={() => {
          setMenu(null);
          setEdition(true);
        }}
      >
        <ICrayon width={13} height={13} /> {t('Personnaliser la barre')}
      </button>
    </div>
  );

  if (!edition) {
    const rendre = (ids: string[]) => ids.map((id) => <Fragment key={id}>{elements[id]?.rendu()}</Fragment>);
    return (
      <>
        {avecGauche && <div className="zone-barre gauche">{rendre(b.gauche)}</div>}
        {avecGauche && <span className="pousse" />}
        <div ref={droiteRef} className="zone-barre droite">
          {rendre(b.droite)}
        </div>
        {menuContexte}
      </>
    );
  }

  const props = { elements, onMasquer: masquer, onAjouter: ajouter };
  return (
    <DndContext sensors={sensors} collisionDetection={collision} onDragStart={debut} onDragOver={survol} onDragEnd={fin} onDragCancel={annuler}>
      {avecGauche && <ZoneTriable zone="gauche" ids={b.gauche} className="zone-barre gauche en-edition" vide={t('Vide')} {...props} />}
      {avecGauche && <span className="pousse" />}
      <div ref={droiteRef} className="zone-barre-ancre">
        <ZoneTriable zone="droite" ids={b.droite} className="zone-barre droite en-edition" vide={t('Vide')} {...props} />
      </div>
      {place &&
        createPortal(
          <div className="bandeau-perso" style={place}>
            <div className="bandeau-perso-haut">
              <ICrayon width={13} height={13} />
              <strong>{t('Personnaliser la barre')}</strong>
              <span className="attenue">{t('Glisse les boutons pour les ranger, ou ici pour les masquer.')}</span>
              <span className="pousse" />
              <button className="bouton" onClick={() => enregistrer(null)}>
                {t('Réinitialiser')}
              </button>
              <button className="bouton principal" onClick={() => setEdition(false)}>
                {t('Terminé')}
              </button>
            </div>
            <ZoneTriable zone="masques" ids={b.masques} className="zone-masques" vide={t('Aucun bouton masqué')} {...props} />
          </div>,
          document.body,
        )}
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {glisse && elements[glisse] && (
            <div className="element-barre souleve">
              <div className="element-barre-contenu">
                {zoneDe(b, glisse) === 'masques' ? <Puce el={elements[glisse]} /> : elements[glisse].rendu() || <Puce el={elements[glisse]} />}
              </div>
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
