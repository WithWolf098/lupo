import { useCallback, useEffect, useState } from 'react';
import type { Entree } from '../shared/api';
import { api } from './api';
import { IChevron } from './icones';
import { t } from './i18n';

const ICONES: Record<string, string> = {
  luau: '🟦',
  lua: '🟦',
  ts: '🔷',
  tsx: '🔷',
  json: '🧩',
  md: '📝',
  png: '🖼️',
  jpg: '🖼️',
  jpeg: '🖼️',
  webp: '🖼️',
  fbx: '🧊',
  obj: '🧊',
  glb: '🧊',
  blend: '🧊',
  rbxm: '🧊',
  rbxmx: '🧊',
  mp3: '🔊',
  ogg: '🔊',
  wav: '🔊',
  exe: '⚙️',
};
const icone = (nom: string) => ICONES[nom.split('.').pop()?.toLowerCase() ?? ''] ?? '📄';

const parent = (c: string) => c.replace(/[\\/][^\\/]+$/, '');

export function Explorateur({ racine, nom, actif, onOuvrir }: { racine: string; nom: string; actif: string | null; onOuvrir: (c: string) => void }) {
  const [enfants, setEnfants] = useState<Record<string, Entree[]>>({});
  const [ouverts, setOuverts] = useState<Set<string>>(() => new Set([racine]));

  const charger = useCallback(async (dossier: string) => {
    try {
      const liste = await api.lireDossier(dossier);
      setEnfants((e) => ({ ...e, [dossier]: liste }));
    } catch {
      setEnfants((e) => {
        const { [dossier]: _x, ...reste } = e;
        return reste;
      });
    }
  }, []);

  useEffect(() => void charger(racine), [racine, charger]);

  // Claude modifie des fichiers : on recharge les dossiers concernés déjà affichés.
  useEffect(
    () =>
      api.surFichiersChanges((chemins) => {
        const dossiers = new Set(chemins.map(parent));
        setEnfants((e) => {
          for (const d of dossiers) if (e[d]) void charger(d);
          return e;
        });
      }),
    [charger],
  );

  function basculer(d: string) {
    setOuverts((o) => {
      const n = new Set(o);
      if (n.has(d)) n.delete(d);
      else {
        n.add(d);
        if (!enfants[d]) void charger(d);
      }
      return n;
    });
  }

  function rendre(dossier: string, niveau: number): React.ReactNode {
    return (enfants[dossier] ?? []).map((e) => (
      <li key={e.chemin}>
        <button
          className={`noeud ${actif === e.chemin ? 'choisi' : ''}`}
          style={{ paddingLeft: 8 + niveau * 14 }}
          onClick={() => (e.dossier ? basculer(e.chemin) : onOuvrir(e.chemin))}
          onContextMenu={(ev) => {
            ev.preventDefault();
            void api.afficherDansExplorateur(e.chemin);
          }}
          title={e.chemin}
        >
          {e.dossier ? (
            <IChevron width={12} height={12} className={`chevron ${ouverts.has(e.chemin) ? 'ouvert' : ''}`} />
          ) : (
            <span className="icone-fichier">{icone(e.nom)}</span>
          )}
          <span className="nom-noeud">{e.nom}</span>
        </button>
        {e.dossier && ouverts.has(e.chemin) && <ul>{rendre(e.chemin, niveau + 1)}</ul>}
      </li>
    ));
  }

  return (
    <div className="panneau">
      <div className="panneau-titre">
        <span>{nom}</span>
      </div>
      <ul className="arbre">{rendre(racine, 0)}</ul>
      <p className="aide pied-panneau">{t("Clic droit : afficher dans l'Explorateur Windows")}</p>
    </div>
  );
}
