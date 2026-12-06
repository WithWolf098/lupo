import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Marked } from 'marked';
import type { Tokens } from 'marked';
import DOMPurify from 'dompurify';
import type { InfoNote, Projet, ResultatNote } from '../shared/api';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { ICrayon, IExterne, IListe, ILoupe, IPlus, IRetour, IX } from './icones';

/** Une lettre par lettre (même longueur) : les positions trouvées restent valables dans le texte d'origine. */
const plier = (s: string) =>
  s
    .split('')
    .map((c) => (c.normalize('NFD')[0] ?? c).toLowerCase()[0] ?? c)
    .join('');

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Markdown des notes : GFM + liens [[Note]] / [[Note|texte]] façon Obsidian.
const md = new Marked({ gfm: true });
const EXT_IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i;

md.use({
  // Images du projet : l'interface ne peut pas les lire toute seule (fichiers locaux) → `data-ref`, remplie après coup par `api.imageNote`.
  renderer: {
    image({ href, text }: Tokens.Image) {
      if (/^(https?:|data:|blob:)/i.test(href)) return `<img src="${echapper(href)}" alt="${echapper(text)}">`;
      return `<img class="note-img" data-ref="${echapper(href)}" alt="${echapper(text)}">`;
    },
  },
  extensions: [
    {
      // ![[image.png]] · ![[image.png|300]] · ![[image.png|300x200]] · ![[image.png|légende]]
      name: 'wikiimage',
      level: 'inline',
      start: (src: string) => {
        const i = src.indexOf('![[');
        return i < 0 ? undefined : i;
      },
      tokenizer(src: string) {
        const m = /^!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/.exec(src);
        if (m && EXT_IMAGE.test(m[1].trim())) return { type: 'wikiimage', raw: m[0], cible: m[1].trim(), option: (m[2] ?? '').trim() };
      },
      renderer: (t: Tokens.Generic) => {
        const taille = /^(\d+)(?:x(\d+))?$/.exec(t.option);
        const dim = taille ? ` width="${taille[1]}"${taille[2] ? ` height="${taille[2]}"` : ''}` : '';
        return `<img class="note-img" data-ref="${echapper(t.cible)}" alt="${echapper(taille ? t.cible : t.option || t.cible)}"${dim}>`;
      },
    },
    {
      name: 'wikilien',
      level: 'inline',
      start: (src: string) => {
        const i = src.indexOf('[[');
        return i < 0 ? undefined : i;
      },
      tokenizer(src: string) {
        const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/.exec(src);
        if (m) return { type: 'wikilien', raw: m[0], cible: m[1].trim(), texte: (m[2] ?? m[1]).trim() };
      },
      renderer: (t: Tokens.Generic) => `<a class="lien-note" data-note="${echapper(t.cible)}">${echapper(t.texte)}</a>`,
    },
  ],
});

/** Retire l'en-tête YAML (--- … ---) des notes Obsidian. */
function sansEntete(texte: string): { corps: string; decalage: number } {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(texte);
  return m ? { corps: texte.slice(m[0].length), decalage: m[0].split('\n').length - 1 } : { corps: texte, decalage: 0 };
}

// - [ ] tâche · 1. [x] tâche · > - [ ] tâche
const TACHE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])(?=\s)/;

/** Numéros des lignes qui sont des cases à cocher, dans l'ordre (hors blocs de code). */
function lignesTaches(texte: string): number[] {
  const res: number[] = [];
  let code = false;
  texte.split('\n').forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) code = !code;
    else if (!code && TACHE.test(l)) res.push(i);
  });
  return res;
}

interface Props {
  projet: Projet;
  onOuvrirFichier: (chemin: string) => void;
  onMessage: (m: string) => void;
}

export function Notes({ projet, onOuvrirFichier, onMessage }: Props) {
  const [notes, setNotes] = useState<InfoNote[] | null>(null);
  const [courante, setCourante] = useState<string | null>(null);
  const [texte, setTexte] = useState<string | null>(null);
  const [historique, setHistorique] = useState<string[]>([]);
  const [liste, setListe] = useState(false);
  const [nouvelle, setNouvelle] = useState<string | null>(null);
  const [edition, setEdition] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [resultats, setResultats] = useState<ResultatNote[] | null>(null);
  const [aSurligner, setASurligner] = useState<string | null>(null); // note ouverte depuis la recherche
  const defiler = useRef(false);
  const contenu = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLTextAreaElement>(null);
  const champRecherche = useRef<HTMLInputElement>(null);
  const ref = useRef({ courante, texte });
  ref.current = { courante, texte };
  /** Modification pas encore écrite sur le disque, et le dernier texte écrit (pour ignorer notre propre écho). */
  const attente = useRef<{ chemin: string; texte: string; minuteur: ReturnType<typeof setTimeout> } | null>(null);
  const dernierEcrit = useRef<string | null>(null);
  const dossierNotes = (projet.chemin + '\\Notes').toLowerCase();
  /** Images déjà lues (clé = note|référence) ; null = introuvable. Vidé quand une image change sur le disque. */
  const imagesLues = useRef(new Map<string, string | null>());
  const [versionImages, setVersionImages] = useState(0);
  /** Écrit tout de suite la modification en attente. */
  const vider = useCallback(async () => {
    const a = attente.current;
    if (!a) return;
    clearTimeout(a.minuteur);
    attente.current = null;
    dernierEcrit.current = a.texte;
    try {
      await api.ecrireFichier(a.chemin, a.texte);
    } catch (e) {
      onMessage(messageErreur(e));
    }
  }, [onMessage]);

  function taper(nouveau: string) {
    const c = ref.current.courante;
    if (!c) return;
    setTexte(nouveau);
    if (attente.current) clearTimeout(attente.current.minuteur);
    attente.current = { chemin: c, texte: nouveau, minuteur: setTimeout(() => void vider(), 500) };
  }

  // On quitte le panneau : rien ne se perd.
  useEffect(() => () => void vider(), [vider]);

  const chargerListe = useCallback(async () => {
    try {
      const l = await api.listeNotes(projet.chemin);
      setNotes(l);
      return l;
    } catch (e) {
      onMessage(messageErreur(e));
      return [];
    }
  }, [onMessage, projet.chemin]);

  const chargerTexte = useCallback(async (chemin: string) => {
    try {
      const r = await api.lireFichier(chemin);
      const lu = 'texte' in r ? r.texte : '';
      // Pendant qu'on tape : ne pas écraser le texte par une version plus ancienne (notre propre écriture qui revient).
      if (attente.current?.chemin === chemin || (lu === dernierEcrit.current && lu !== ref.current.texte)) return;
      if (ref.current.courante === chemin) setTexte(lu);
    } catch {
      if (ref.current.courante === chemin) setTexte(null);
    }
  }, []);

  // Au démarrage : la note « Accueil » (sinon la première).
  useEffect(() => {
    setCourante(null);
    setHistorique([]);
    void chargerListe().then((l) => {
      const accueil = l.find((n) => !n.dossier && n.nom.toLowerCase() === 'accueil') ?? l[0];
      if (accueil) setCourante(accueil.chemin);
      else setListe(true);
    });
  }, [projet.chemin, chargerListe]);

  useEffect(() => {
    setTexte(null);
    if (courante) void chargerTexte(courante);
  }, [courante, chargerTexte]);

  // Les notes changent sur le disque (Claude, l'éditeur…) : on relit.
  useEffect(
    () =>
      api.surFichiersChanges((chemins) => {
        if (chemins.some((c) => EXT_IMAGE.test(c) && c.toLowerCase().startsWith(projet.chemin.toLowerCase()))) {
          imagesLues.current.clear();
          setVersionImages((v) => v + 1);
        }
        const ici = chemins.filter((c) => c.toLowerCase().startsWith(dossierNotes));
        if (!ici.length) return;
        void chargerListe();
        const c = ref.current.courante;
        if (c && ici.some((x) => x.toLowerCase() === c.toLowerCase())) void chargerTexte(c);
      }),
    [dossierNotes, projet.chemin, chargerListe, chargerTexte],
  );

  const trouver = useCallback(
    (cible: string): InfoNote | undefined => {
      const c = cible.replace(/\.md$/i, '').replace(/\\/g, '/').toLowerCase();
      return (notes ?? []).find((n) =>
        c.includes('/') ? `${n.dossier.replace(/\\/g, '/')}/${n.nom}`.replace(/^\//, '').toLowerCase() === c : n.nom.toLowerCase() === c,
      );
    },
    [notes],
  );

  function ouvrir(chemin: string, depuisRecherche = false) {
    void vider();
    setASurligner(depuisRecherche ? recherche.trim() : null);
    defiler.current = depuisRecherche;
    if (courante && courante !== chemin) setHistorique((h) => [...h, courante]);
    if (courante !== chemin) setEdition(false);
    setCourante(chemin);
    setListe(false);
  }

  function basculerEdition() {
    if (edition) void vider();
    setEdition(!edition);
  }

  // Recherche dans toutes les notes (nom + texte), un peu après la dernière touche.
  useEffect(() => {
    const q = recherche.trim();
    if (!q) {
      setResultats(null);
      return;
    }
    let annule = false;
    const t = setTimeout(() => {
      api
        .chercherNotes(projet.chemin, q)
        .then((r) => !annule && setResultats(r))
        .catch((e) => !annule && onMessage(messageErreur(e)));
    }, 150);
    return () => {
      annule = true;
      clearTimeout(t);
    };
  }, [recherche, projet.chemin, onMessage]);

  // Le texte trouvé, surligné (sans accents ni majuscules, comme la recherche).
  const surligner = useCallback(
    (s: string) => {
      const mots = recherche.trim().split(/\s+/).filter(Boolean).map(plier);
      if (!mots.length) return s;
      const plie = plier(s);
      const marques = new Array<boolean>(s.length).fill(false);
      for (const m of mots) for (let i = plie.indexOf(m); i >= 0; i = plie.indexOf(m, i + 1)) for (let j = i; j < i + m.length; j++) marques[j] = true;
      const morceaux: React.ReactNode[] = [];
      let debut = 0;
      for (let i = 1; i <= s.length; i++) {
        if (i === s.length || marques[i] !== marques[debut]) {
          const bout = s.slice(debut, i);
          morceaux.push(marques[debut] ? <mark key={debut}>{bout}</mark> : bout);
          debut = i;
        }
      }
      return morceaux;
    },
    [recherche],
  );

  async function creer(nom: string) {
    try {
      const chemin = await api.creerNote(projet.chemin, nom);
      await chargerListe();
      ouvrir(chemin);
    } catch (e) {
      onMessage(messageErreur(e));
    }
  }

  const { corps, decalage } = useMemo(() => sansEntete(texte ?? ''), [texte]);
  const html = useMemo(() => DOMPurify.sanitize(md.parse(corps, { async: false }) as string), [corps]);

  // Le texte est rendu aussi pendant l'édition (aperçu en direct à côté du champ).
  const affichee = texte !== null && !liste;

  // Images : remplies tout de suite depuis la mémoire si possible (pas de clignotement à chaque lettre tapée), sinon lues dans le projet.
  useLayoutEffect(() => {
    const el = contenu.current;
    if (!el || !affichee || !courante) return;
    el.querySelectorAll<HTMLImageElement>('img[data-ref]').forEach((img) => {
      const ref = img.dataset.ref ?? '';
      const cle = `${courante}|${ref}`;
      const poser = (url: string | null | undefined) => {
        if (!img.isConnected) return;
        if (url) img.src = url;
        else {
          img.classList.add('absente');
          img.title = t('Image introuvable : {ref}', { ref });
          if (!img.alt) img.alt = ref;
        }
      };
      const connue = imagesLues.current.get(cle);
      if (connue !== undefined) return poser(connue);
      api
        .imageNote(projet.chemin, courante, ref)
        .catch(() => null)
        .then((url) => {
          imagesLues.current.set(cle, url);
          poser(url);
        });
    });
  }, [html, affichee, edition, aSurligner, courante, projet.chemin, versionImages]);

  // Cases à cocher cliquables, liens absents en pointillés, mots cherchés surlignés.
  useEffect(() => {
    const el = contenu.current;
    if (!el || !affichee) return;
    el.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((c) => (c.disabled = !edition));
    el.querySelectorAll<HTMLAnchorElement>('a.lien-note').forEach((a) => a.classList.toggle('absente', !trouver(a.dataset.note ?? '')));
    const mots = (aSurligner ?? '').split(/\s+/).filter(Boolean).map(plier);
    if (!mots.length) return;
    const noeuds: Text[] = [];
    const parcours = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (parcours.nextNode()) noeuds.push(parcours.currentNode as Text);
    let premiere: HTMLElement | null = null;
    for (const n of noeuds) {
      const s = n.data;
      const plie = plier(s);
      const zones: [number, number][] = [];
      for (const m of mots) for (let i = plie.indexOf(m); i >= 0; i = plie.indexOf(m, i + m.length)) zones.push([i, i + m.length]);
      if (!zones.length) continue;
      zones.sort((a, b) => a[0] - b[0]);
      const morceaux = document.createDocumentFragment();
      let pos = 0;
      for (const [d, f] of zones) {
        if (d < pos) continue;
        morceaux.append(s.slice(pos, d));
        const mk = document.createElement('mark');
        mk.textContent = s.slice(d, f);
        morceaux.append(mk);
        premiere ??= mk;
        pos = f;
      }
      morceaux.append(s.slice(pos));
      n.replaceWith(morceaux);
    }
    if (defiler.current && premiere) {
      defiler.current = false;
      premiere.scrollIntoView({ block: 'center' });
    }
  }, [html, trouver, affichee, aSurligner, edition]);

  async function basculer(index: number) {
    const { courante: c, texte: t } = ref.current;
    if (!c || t === null) return;
    const lignes = t.split('\n');
    const n = lignesTaches(corps)[index];
    if (n === undefined) return;
    const i = n + decalage;
    lignes[i] = lignes[i].replace(TACHE, (_m, a: string, x: string, b: string) => `${a}${x === ' ' ? 'x' : ' '}${b}`);
    const nouveau = lignes.join('\n');
    setTexte(nouveau);
    try {
      await api.ecrireFichier(c, nouveau);
    } catch (e) {
      onMessage(messageErreur(e));
      void chargerTexte(c);
    }
  }

  function clic(e: React.MouseEvent) {
    const cible = e.target as HTMLElement;
    if (cible instanceof HTMLInputElement && cible.type === 'checkbox') {
      e.preventDefault();
      const toutes = [...contenu.current!.querySelectorAll('input[type=checkbox]')];
      void basculer(toutes.indexOf(cible));
      return;
    }
    const a = cible.closest('a');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.note) {
      const n = trouver(a.dataset.note);
      if (n) ouvrir(n.chemin);
      else void creer(a.dataset.note); // lien vers une note qui n'existe pas encore : on la crée
    } else if (/^https?:/.test(a.href)) window.open(a.href);
  }

  const noteCourante = notes?.find((n) => n.chemin === courante);
  const groupes = useMemo(() => {
    const g = new Map<string, InfoNote[]>();
    for (const n of notes ?? []) g.set(n.dossier, [...(g.get(n.dossier) ?? []), n]);
    return [...g.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'fr')));
  }, [notes]);

  return (
    <div className="panneau notes">
      <div className="panneau-titre">
        <span className="titre-notes">
          {t('Notes')}
          {noteCourante && !liste && <span className="nom-note"> · {noteCourante.nom}</span>}
        </span>
        <span className="ligne">
          {historique.length > 0 && !liste && (
            <button
              className="bouton-icone"
              title={t('Note précédente')}
              onClick={() => {
                void vider();
                setEdition(false);
                setASurligner(null);
                setCourante(historique[historique.length - 1]);
                setHistorique((h) => h.slice(0, -1));
              }}
            >
              <IRetour width={15} height={15} />
            </button>
          )}
          <button
            className={`bouton-icone ${liste ? 'allume' : ''}`}
            title={t('Chercher dans les notes')}
            onClick={() => {
              void vider();
              setListe(true);
              setTimeout(() => champRecherche.current?.select());
            }}
          >
            <ILoupe width={14} height={14} />
          </button>
          <button
            className={`bouton-icone ${liste && !recherche ? 'allume' : ''}`}
            title={t('Toutes les notes')}
            onClick={() => {
              void vider();
              setRecherche('');
              setListe((v) => !v);
            }}
          >
            <IListe width={15} height={15} />
          </button>
          <button className="bouton-icone" title={t('Nouvelle note')} onClick={() => setNouvelle('')}>
            <IPlus width={15} height={15} />
          </button>
          {courante && !liste && (
            <button
              className={`bouton-icone ${edition ? 'allume' : ''}`}
              title={edition ? t('Terminer (Échap)') : t('Modifier la note ici')}
              onClick={basculerEdition}
            >
              <ICrayon width={14} height={14} />
            </button>
          )}
          {courante && !liste && edition && (
            <button
              className="bouton-icone"
              title={t("Ouvrir dans l'éditeur de code")}
              onClick={() => {
                void vider();
                onOuvrirFichier(courante);
              }}
            >
              <IExterne width={14} height={14} />
            </button>
          )}
        </span>
      </div>

      {nouvelle !== null && (
        <form
          className="nouvelle-note"
          onSubmit={(e) => {
            e.preventDefault();
            if (nouvelle.trim()) void creer(nouvelle);
            setNouvelle(null);
          }}
        >
          <input
            autoFocus
            placeholder={t('Nom de la note')}
            value={nouvelle}
            onChange={(e) => setNouvelle(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setNouvelle(null)}
            onBlur={() => !nouvelle.trim() && setNouvelle(null)}
          />
        </form>
      )}

      {notes && !notes.length && nouvelle === null ? (
        <div className="vide">
          <p className="attenue">{t("Ce projet n'a pas encore de notes.")}</p>
          <button className="bouton principal" onClick={() => void creer('Accueil')}>
            <IPlus width={13} height={13} /> {t('Créer la première note')}
          </button>
        </div>
      ) : liste ? (
        <div className="liste-notes">
          <div className="recherche-notes">
            <ILoupe width={13} height={13} />
            <input
              ref={champRecherche}
              autoFocus
              placeholder={t('Chercher dans les notes…')}
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') recherche ? setRecherche('') : setListe(false);
                if (e.key === 'Enter' && resultats?.[0]) ouvrir(resultats[0].chemin, true);
              }}
            />
            {recherche && (
              <button className="bouton-icone" title={t('Effacer')} onClick={() => setRecherche('')}>
                <IX width={12} height={12} />
              </button>
            )}
          </div>
          {recherche.trim() ? (
            resultats && !resultats.length ? (
              <p className="aide aucun-resultat">{t('Aucune note ne contient « {q} ».', { q: recherche.trim() })}</p>
            ) : (
              (resultats ?? []).map((r) => (
                <button key={r.chemin} className="resultat-note" onClick={() => ouvrir(r.chemin, true)}>
                  <span className="nom">
                    📝 {surligner(r.nom)}
                    {r.dossier && <span className="attenue"> · {r.dossier.replace(/\\/g, ' / ')}</span>}
                  </span>
                  {r.extraits.map((x) => (
                    <span key={x.ligne} className="extrait">
                      {surligner(x.texte)}
                    </span>
                  ))}
                </button>
              ))
            )
          ) : (
            groupes.map(([dossier, l]) => (
              <div key={dossier}>
                {dossier && <div className="dossier-notes">{dossier.replace(/\\/g, ' / ')}</div>}
                {l.map((n) => (
                  <button key={n.chemin} className={`noeud ${n.chemin === courante ? 'choisi' : ''}`} onClick={() => ouvrir(n.chemin)}>
                    <span className="icone-fichier">📝</span>
                    <span className="nom-noeud">{n.nom}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className={`notes-contenu ${edition ? 'edition' : ''}`}>
          {texte !== null &&
            (edition ? (
              <div className="notes-duo">
                <textarea
                  ref={champ}
                  key={courante}
                  className="note-source"
                  autoFocus
                  spellCheck={false}
                  value={texte}
                  onChange={(e) => taper(e.target.value)}
                  onBlur={() => void vider()}
                  onScroll={(e) => {
                    // L'aperçu suit le défilement du texte.
                    const t = e.currentTarget;
                    const p = contenu.current?.parentElement;
                    if (p && t.scrollHeight > t.clientHeight)
                      p.scrollTop = (t.scrollTop / (t.scrollHeight - t.clientHeight)) * (p.scrollHeight - p.clientHeight);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') basculerEdition();
                    else if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void vider();
                    } else if (e.key === 'Tab' && !e.shiftKey) {
                      e.preventDefault();
                      const t = e.currentTarget;
                      const [d, f] = [t.selectionStart, t.selectionEnd];
                      taper(t.value.slice(0, d) + '\t' + t.value.slice(f));
                      requestAnimationFrame(() => t.setSelectionRange(d + 1, d + 1));
                    }
                  }}
                />
                <div className="apercu-direct" title={t('Aperçu en direct')}>
                  <div
                    ref={contenu}
                    key={`${courante}|${aSurligner ?? ''}`}
                    className="markdown note"
                    onClick={clic}
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                </div>
              </div>
            ) : (
              <div
                ref={contenu}
                key={`${courante}|${aSurligner ?? ''}`}
                className="markdown note"
                onClick={clic}
                onDoubleClick={(e) => !(e.target as HTMLElement).closest('a, input') && basculerEdition()}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ))}
        </div>
      )}
    </div>
  );
}
