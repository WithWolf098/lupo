import { useEffect, useMemo, useState } from 'react';
import { MIME_ASSET, estModele3D } from '../shared/api';
import type { Asset, AssetGlisse, Projet, TypeAsset } from '../shared/api';
import { api, messageErreur } from './api';
import { ICube, IImport, IX } from './icones';
import { Apercu3D } from './Apercu3D';
import { t as tr } from './i18n';

const TYPES: [TypeAsset | 'tous', string, string][] = [
  ['tous', 'Tous', ''],
  ['modele', 'Modèles', '🧊'],
  ['image', 'Images', '🖼️'],
  ['son', 'Sons', '🔊'],
  ['musique', 'Musiques', '🎵'],
  ['script', 'Scripts', '📜'],
  ['autre', 'Autres', '📦'],
];
const icone = (t: TypeAsset) => TYPES.find((x) => x[0] === t)?.[2] ?? '📦';
const libelle = (t: TypeAsset) => tr(TYPES.find((x) => x[0] === t)?.[1] ?? '').replace(/s$/, '');
const url = (rel: string) => 'bibli://f/' + rel.split(/[\\/]/).map(encodeURIComponent).join('/');
const memeChemin = (a: string, b: string) => a.toLowerCase().replace(/[\\/]+$/, '') === b.toLowerCase().replace(/[\\/]+$/, '');

export function Bibliotheque({ projet, onMessage }: { projet: Projet; onMessage: (m: string) => void }) {
  const [items, setItems] = useState<Asset[]>([]);
  const [filtre, setFiltre] = useState<TypeAsset | 'tous'>('tous');
  const [recherche, setRecherche] = useState('');
  const [choisi, setChoisi] = useState<string | null>(null);
  const [edition, setEdition] = useState<{ champ: 'nom' | 'tags' | 'robloxId'; valeur: string } | null>(null);
  const [vue3D, setVue3D] = useState<Asset | null>(null);

  useEffect(() => {
    if (!vue3D) return;
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setVue3D(null);
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [vue3D]);

  const charger = () =>
    api
      .listeAssets()
      .then(setItems)
      .catch((e) => onMessage(messageErreur(e)));
  useEffect(() => {
    void charger();
    return api.surBibliothequeChangee(() => void charger());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return items.filter((a) => (filtre === 'tous' || a.type === filtre) && (!q || [a.nom, a.source ?? '', ...a.tags].some((s) => s.toLowerCase().includes(q))));
  }, [items, filtre, recherche]);

  const a = items.find((x) => x.id === choisi);

  async function action(f: () => Promise<unknown>, ok?: string) {
    try {
      await f();
      if (ok) onMessage(ok);
      void charger();
    } catch (e) {
      onMessage(messageErreur(e));
    }
  }

  function validerEdition() {
    if (!a || !edition) return;
    const v = edition.valeur.trim();
    const patch =
      edition.champ === 'tags'
        ? {
            tags: v
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          }
        : edition.champ === 'robloxId'
          ? { robloxId: v.replace('rbxassetid://', '') || undefined }
          : { nom: v || a.nom };
    if (edition.champ === 'robloxId' && patch.robloxId && !/^\d+$/.test(patch.robloxId)) {
      onMessage(tr("L'ID Roblox ne contient que des chiffres."));
      return;
    }
    setEdition(null);
    void action(() => api.modifierAsset(a.id, patch));
  }

  const vignette = (x: Asset) => {
    const src = x.miniature ? url(x.miniature) : x.type === 'image' ? url(x.fichier) : null;
    return src ? <img src={src} alt="" loading="lazy" /> : <span className="icone-asset">{icone(x.type)}</span>;
  };

  return (
    <div className="panneau bibli">
      <div className="panneau-titre">
        <span>{tr('Bibliothèque')}</span>
        <button className="bouton-icone" title={tr('Importer des fichiers')} onClick={() => action(() => api.importerAssets())}>
          <IImport width={16} height={16} />
        </button>
      </div>
      <div className="bibli-outils">
        <input type="search" placeholder={tr('Rechercher (nom, tag, source)…')} value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <div className="puces">
          {TYPES.map(([id, nom]) => {
            const n = id === 'tous' ? items.length : items.filter((x) => x.type === id).length;
            if (id !== 'tous' && !n && filtre !== id) return null;
            return (
              <button key={id} className={`puce ${filtre === id ? 'active' : ''}`} onClick={() => setFiltre(id)}>
                {tr(nom)} <span className="attenue">{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="bibli-defile">
        {items.length === 0 ? (
          <div className="vide">
            <p>{tr('La bibliothèque est vide.')}</p>
            <button className="bouton principal" onClick={() => action(() => api.importerAssets())}>
              {tr('Importer des fichiers')}
            </button>
            <p className="aide">{tr('Les modèles, images et sons que Claude génère y arrivent aussi tout seuls, et servent dans tous tes projets.')}</p>
          </div>
        ) : (
          <div className="grille-assets">
            {visibles.map((x) => (
              <button
                key={x.id}
                className={`tuile ${x.id === choisi ? 'choisie' : ''}`}
                title={x.nom}
                draggable
                onDragStart={(e) => {
                  const g: AssetGlisse = { id: x.id, nom: x.nom, type: x.type, vignette: x.miniature ?? (x.type === 'image' ? x.fichier : undefined), robloxId: x.robloxId };
                  e.dataTransfer.setData(MIME_ASSET, JSON.stringify(g));
                  e.dataTransfer.setData('text/plain', x.nom);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => {
                  setChoisi(x.id === choisi ? null : x.id);
                  setEdition(null);
                }}
              >
                <span className="tuile-image">
                  {vignette(x)}
                  {x.utiliseDans.some((p) => memeChemin(p, projet.chemin)) && (
                    <span className="pastille" title={tr('Déjà dans ce projet')}>
                      ✓
                    </span>
                  )}
                </span>
                <span className="tuile-nom">{x.nom}</span>
              </button>
            ))}
            {!visibles.length && <p className="aide">{tr('Aucun résultat.')}</p>}
          </div>
        )}
      </div>

      {a && (
        <div className="detail-asset">
          <div className="detail-tete">
            {estModele3D(a.fichier) ? (
              <button className="detail-apercu cliquable" title={tr('Voir en 3D')} onClick={() => setVue3D(a)}>
                {vignette(a)}
              </button>
            ) : (
              <span className="detail-apercu">{vignette(a)}</span>
            )}
            <span className="detail-infos">
              <strong>{a.nom}</strong>
              <span className="petit">
                {icone(a.type)} {libelle(a.type)}
                {a.source ? ` · ${a.source}` : ''}
              </span>
              <span className={`petit ${a.robloxId ? '' : 'attenue'}`}>{a.robloxId ? `rbxassetid://${a.robloxId}` : tr('Pas encore sur Roblox')}</span>
              {a.tags.length > 0 && (
                <span className="tags">
                  {a.tags.map((t) => (
                    <span key={t} className="tag">
                      {t}
                    </span>
                  ))}
                </span>
              )}
            </span>
          </div>
          {(a.type === 'son' || a.type === 'musique') && <audio controls preload="none" src={url(a.fichier)} />}

          {edition ? (
            <div className="ligne">
              <input
                autoFocus
                value={edition.valeur}
                placeholder={edition.champ === 'tags' ? 'tag1, tag2' : edition.champ === 'robloxId' ? '1234567890' : ''}
                onChange={(e) => setEdition({ ...edition, valeur: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') validerEdition();
                  if (e.key === 'Escape') setEdition(null);
                }}
              />
              <button className="bouton principal" onClick={validerEdition}>
                OK
              </button>
            </div>
          ) : (
            <div className="actions">
              <button
                className="bouton principal"
                onClick={() => action(() => api.ajouterAssetAuProjet(a.id, projet.chemin), tr('Ajouté à {nom}', { nom: projet.nom }))}
              >
                {tr('Ajouter à {nom}', { nom: projet.nom })}
              </button>
              {estModele3D(a.fichier) && (
                <button className="bouton" onClick={() => setVue3D(a)}>
                  <ICube width={13} height={13} /> {tr('Voir en 3D')}
                </button>
              )}
              {a.robloxId && (
                <button className="bouton" onClick={() => action(() => api.copier(`rbxassetid://${a.robloxId}`), tr('ID copié'))}>
                  {tr("Copier l'ID")}
                </button>
              )}
              <button className="bouton" onClick={() => setEdition({ champ: 'robloxId', valeur: a.robloxId ?? '' })}>
                {a.robloxId ? tr("Changer l'ID") : tr("Définir l'ID Roblox")}
              </button>
              <button className="bouton" onClick={() => setEdition({ champ: 'nom', valeur: a.nom })}>
                {tr('Renommer')}
              </button>
              <button className="bouton" onClick={() => setEdition({ champ: 'tags', valeur: a.tags.join(', ') })}>
                {tr('Tags')}
              </button>
              <button className="bouton" onClick={() => api.afficherAsset(a.id)}>
                {tr('Afficher le fichier')}
              </button>
              <button
                className="bouton danger"
                onClick={() =>
                  action(async () => {
                    if (await api.supprimerAsset(a.id)) setChoisi(null);
                  })
                }
              >
                {tr('Supprimer')}
              </button>
            </div>
          )}
          {a.utiliseDans.length > 0 && <span className="aide">{tr('Utilisé dans {n} projet(s)', { n: a.utiliseDans.length })}</span>}
        </div>
      )}

      {vue3D && (
        <div className="voile" onClick={() => setVue3D(null)}>
          <div className="modale apercu-modale" onClick={(e) => e.stopPropagation()}>
            <div className="apercu-modale-tete">
              <ICube width={16} height={16} className="icone-onglet" />
              <strong>{vue3D.nom}</strong>
              <span className="aide">{vue3D.fichier.split(/[\\/]/).pop()}</span>
              <span className="pousse" />
              <button className="bouton-icone" title={tr('Fermer (Échap)')} onClick={() => setVue3D(null)}>
                <IX width={16} height={16} />
              </button>
            </div>
            <div className="apercu-modale-corps">
              <Apercu3D source={{ asset: vue3D.id }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
