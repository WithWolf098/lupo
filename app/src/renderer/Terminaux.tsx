import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { api, messageErreur } from './api';
import { IPlus, IX, IChevron } from './icones';
import { lirePrefs, usePrefs } from './prefs';
import { suivreTheme, themeTerminal } from './theme';
import { t as tr } from './i18n';

export interface OngletTerminal {
  id: string;
  titre: string;
  commande?: 'rojo' | 'typescript' | 'claude';
  sessionId?: string;
}

interface Props {
  projet: string; // chemin du projet (dossier de départ des terminaux)
  terminaux: OngletTerminal[];
  actif: string | null;
  onActif: (id: string) => void;
  onFermer: (id: string) => void;
  onNouveau: () => void;
  onMasquer: () => void;
  onErreur: (m: string) => void;
}

export function PanneauTerminaux({ projet, terminaux, actif, onActif, onFermer, onNouveau, onMasquer, onErreur }: Props) {
  return (
    <div className="terminaux">
      <div className="onglets petits">
        {terminaux.map((t) => (
          <div key={t.id} className={`onglet ${t.id === actif ? 'actif' : ''}`} onClick={() => onActif(t.id)}>
            <span>{t.titre}</span>
            <button
              className="fermer-onglet"
              onClick={(e) => {
                e.stopPropagation();
                onFermer(t.id);
              }}
              title={tr('Fermer')}
            >
              <IX width={12} height={12} />
            </button>
          </div>
        ))}
        <button className="bouton-icone" title={tr('Nouveau terminal')} onClick={onNouveau}>
          <IPlus width={14} height={14} />
        </button>
        <span className="pousse" />
        <button className="bouton-icone" title={tr('Masquer (Ctrl+`)')} onClick={onMasquer}>
          <IChevron width={14} height={14} style={{ transform: 'rotate(90deg)' }} />
        </button>
      </div>
      <div className="terminaux-contenu">
        {terminaux.map((t) => (
          <VueTerminal key={t.id} projet={projet} onglet={t} visible={t.id === actif} onErreur={onErreur} />
        ))}
      </div>
    </div>
  );
}

function VueTerminal({ projet, onglet, visible, onErreur }: { projet: string; onglet: OngletTerminal; visible: boolean; onErreur: (m: string) => void }) {
  const hote = useRef<HTMLDivElement>(null);
  const ajusteur = useRef<FitAddon | null>(null);
  const terminal = useRef<Terminal | null>(null);
  const { policeTerminal } = usePrefs();

  // Taille du texte changée dans les Réglages → appliquée tout de suite.
  useEffect(() => {
    const t = terminal.current;
    if (!t || t.options.fontSize === policeTerminal) return;
    t.options.fontSize = policeTerminal;
    if (hote.current?.offsetParent) ajusteur.current?.fit();
  }, [policeTerminal]);

  useEffect(() => {
    const term = new Terminal({
      fontFamily: "'Cascadia Code', Consolas, monospace",
      fontSize: lirePrefs().policeTerminal,
      cursorBlink: true,
      allowProposedApi: true,
      theme: themeTerminal(),
    });
    const oublierTheme = suivreTheme(term);
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hote.current!);
    ajusteur.current = fit;
    terminal.current = term;
    const id = onglet.id;

    const stop1 = api.surTerminal((tid, d) => tid === id && term.write(d));
    const stop2 = api.surFinTerminal(
      (tid, code) => tid === id && term.write(`\r\n\x1b[90m${tr('[processus terminé, code {code}]', { code: code ?? '' })}\x1b[0m\r\n`),
    );
    term.onData((d) => api.ecrireTerminal(id, d));
    term.onResize(({ cols, rows }) => api.redimTerminal(id, cols, rows));

    api
      .creerTerminal(id, { projet, commande: onglet.commande, sessionId: onglet.sessionId })
      .then(() => {
        fit.fit();
        api.redimTerminal(id, term.cols, term.rows);
      })
      .catch((e) => {
        const m = messageErreur(e);
        term.write(`\x1b[31m${m}\x1b[0m\r\n`);
        onErreur(m);
      });

    const obs = new ResizeObserver(() => {
      if (hote.current?.offsetParent) fit.fit();
    });
    obs.observe(hote.current!);

    return () => {
      oublierTheme();
      obs.disconnect();
      stop1();
      stop2();
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (visible) requestAnimationFrame(() => ajusteur.current?.fit());
  }, [visible]);

  return <div ref={hote} className="vue-terminal" style={{ display: visible ? 'block' : 'none' }} />;
}
