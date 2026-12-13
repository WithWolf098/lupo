import { createRoot } from 'react-dom/client';
import './monaco';
import '@xterm/xterm/css/xterm.css';
import './styles.css';
import { App } from './App';

// Journal d'erreurs : tout ce qui n'est pas attrapé part dans journal.log (via le main).
const noter = (niveau: string, e: unknown) => {
  try {
    window.api.journaliser(niveau, e instanceof Error ? (e.stack ?? e.message) : String(e));
  } catch {
    /* ignoré */
  }
};
window.addEventListener('error', (ev) => noter('erreur', ev.error ?? `${ev.message} (${ev.filename}:${ev.lineno})`));
window.addEventListener('unhandledrejection', (ev) => noter('promesse rejetée', ev.reason));

// Outil voir_animation des agents : la planche est dessinée ici (three.js), puis renvoyée au main.
window.api.surDemandePlancheAnimation(async (id, texte, options) => {
  try {
    const { rendrePlanche } = await import('./plancheAnimation');
    window.api.repondrePlancheAnimation(id, await rendrePlanche(texte, options));
  } catch (e) {
    noter('erreur', e);
    window.api.repondrePlancheAnimation(id, {
      texte: `L’aperçu n’a pas pu dessiner l’animation : ${e instanceof Error ? e.message : String(e)}`,
      erreur: true,
    });
  }
});

// Outils voir_ecran / voir_effet / voir_cinematique : même principe que voir_animation.
window.api.surDemandeRenduApercu(async (id, d) => {
  try {
    const rendre =
      d.genre === 'ecran'
        ? (await import('./plancheEcran')).rendrePlancheEcran
        : d.genre === 'animation_ui'
          ? (await import('./plancheAnimUi')).rendrePlancheAnimUi
          : d.genre === 'effet'
          ? (await import('./plancheEffet')).rendrePlancheEffet
          : (await import('./plancheCinematique')).rendrePlancheCinematique;
    window.api.repondreRenduApercu(id, await rendre(d));
  } catch (e) {
    noter('erreur', e);
    window.api.repondreRenduApercu(id, { texte: `L’aperçu n’a pas pu être dessiné : ${e instanceof Error ? e.message : String(e)}`, erreur: true });
  }
});

// Outil retoucher_image : l'éditeur d'images fabrique le PNG ici (même moteur que l'onglet Images).
window.api.surDemandeRetouche(async (id, d) => {
  try {
    const { executerRetouche } = await import('./opsImage');
    window.api.repondreRetouche(id, await executerRetouche(d));
  } catch (e) {
    noter('erreur', e);
    window.api.repondreRetouche(id, { texte: `L’éditeur d’images n’a pas pu fabriquer l’image : ${e instanceof Error ? e.message : String(e)}`, erreur: true });
  }
});

createRoot(document.getElementById('racine')!).render(<App />);
