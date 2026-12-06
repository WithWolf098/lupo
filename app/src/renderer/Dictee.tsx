import { useEffect, useRef, useState } from 'react';
import type { EtatDictee } from '../shared/api';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { lirePrefs } from './prefs';

const FREQUENCE = 16000; // ce qu'attend Whisper
const DUREE_MAX = 10 * 60; // secondes

/** Échantillons (-1…1) → fichier WAV 16 bits mono. */
function versWav(morceaux: Float32Array[], frequence: number): Uint8Array {
  const n = morceaux.reduce((s, m) => s + m.length, 0);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const ecrire = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  ecrire(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  ecrire(8, 'WAVE');
  ecrire(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, frequence, true);
  v.setUint32(28, frequence * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ecrire(36, 'data');
  v.setUint32(40, n * 2, true);
  let o = 44;
  for (const m of morceaux)
    for (let i = 0; i < m.length; i++, o += 2) {
      const s = Math.max(-1, Math.min(1, m[i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
  return new Uint8Array(buf);
}

type Etat = 'repos' | 'ecoute' | 'calcul' | 'installer' | 'installation';

/**
 * Bouton micro du chat : clic (ou Ctrl+Maj+Espace) pour parler, re-clic pour finir → le texte est ajouté à la saisie.
 * Moteur « sur ce PC » (Whisper) : gratuit et illimité, installé une fois au premier usage.
 */
export function BoutonMicro({ onTexte, aLaMain }: { onTexte: (texte: string) => void; aLaMain: () => boolean }) {
  const [etat, setEtat] = useState<Etat>('repos');
  const [erreur, setErreur] = useState('');
  const [niveau, setNiveau] = useState(0);
  const [duree, setDuree] = useState(0);
  const [install, setInstall] = useState<EtatDictee['telechargement']>(null);
  const rec = useRef<{ flux: MediaStream; ctx: AudioContext; morceaux: Float32Array[]; debut: number; minuteur: number } | null>(null);
  const etatRef = useRef(etat);
  etatRef.current = etat;

  useEffect(() => api.surEtatDictee((e) => setInstall(e.telechargement)), []);
  useEffect(() => () => void arreterMicro(), []);

  function arreterMicro() {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    clearInterval(r.minuteur);
    r.flux.getTracks().forEach((p) => p.stop());
    void r.ctx.close().catch(() => {});
    return r;
  }

  async function commencer() {
    setErreur('');
    const { dictee } = lirePrefs();
    if (dictee.moteur === 'local') {
      const e = await api.etatDictee();
      if (!e.programme || !(e.modeles.base || e.modeles.small)) return setEtat('installer');
    }
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      const ctx = new AudioContext({ sampleRate: FREQUENCE });
      const source = ctx.createMediaStreamSource(flux);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const morceaux: Float32Array[] = [];
      proc.onaudioprocess = (ev) => {
        const d = new Float32Array(ev.inputBuffer.getChannelData(0));
        morceaux.push(d);
        let s = 0;
        for (let i = 0; i < d.length; i += 8) s += d[i] * d[i];
        setNiveau(Math.min(1, Math.sqrt(s / (d.length / 8)) * 6));
      };
      source.connect(proc);
      proc.connect(ctx.destination);
      const debut = Date.now();
      const minuteur = window.setInterval(() => {
        const s = (Date.now() - debut) / 1000;
        setDuree(s);
        if (s >= DUREE_MAX) void finir();
      }, 250);
      rec.current = { flux, ctx, morceaux, debut, minuteur };
      setDuree(0);
      setEtat('ecoute');
    } catch (e) {
      setErreur(
        t('Micro inaccessible : {erreur}', {
          erreur:
            (e as Error).name === 'NotAllowedError'
              ? t('accès refusé (Paramètres Windows → Confidentialité → Microphone)')
              : (e as Error).name === 'NotFoundError'
                ? t('aucun micro trouvé')
                : messageErreur(e),
        }),
      );
      setEtat('repos');
    }
  }

  async function finir() {
    const r = arreterMicro();
    if (!r) return;
    if (Date.now() - r.debut < 400) return setEtat('repos'); // clic trop court
    setEtat('calcul');
    try {
      const texte = await api.transcrire(versWav(r.morceaux, r.ctx.sampleRate));
      if (texte) onTexte(texte);
      else setErreur(t('Je n’ai rien entendu.'));
    } catch (e) {
      setErreur(messageErreur(e));
    }
    setEtat('repos');
  }

  async function installer() {
    setEtat('installation');
    setErreur('');
    try {
      await api.installerDictee(lirePrefs().dictee.modele);
      setEtat('repos');
      void commencer();
    } catch (e) {
      setErreur(messageErreur(e));
      setEtat('installer');
    }
  }

  const basculer = () => {
    const e = etatRef.current;
    if (e === 'ecoute') void finir();
    else if (e === 'repos') void commencer();
  };

  // Ctrl+Maj+Espace : seulement pour le chat qui a la main.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'Space' && (etatRef.current === 'ecoute' || aLaMain())) {
        e.preventDefault();
        basculer();
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });

  const mmss = `${Math.floor(duree / 60)}:${String(Math.floor(duree % 60)).padStart(2, '0')}`;
  return (
    <span className="micro-ancre">
      <button
        className={`bouton-icone bouton-micro ${etat}`}
        title={etat === 'ecoute' ? t('Finir la dictée (Ctrl+Maj+Espace)') : t('Dicter (Ctrl+Maj+Espace)')}
        disabled={etat === 'calcul' || etat === 'installation'}
        onClick={basculer}
        style={etat === 'ecoute' ? ({ '--niveau': niveau } as React.CSSProperties) : undefined}
      >
        <svg
          width={15}
          height={15}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      </button>
      {etat === 'ecoute' && (
        <span className="micro-info ecoute">
          <span className="point" />
          {t('Je t’écoute')} · {mmss}
        </span>
      )}
      {etat === 'calcul' && <span className="micro-info">✻ {t('J’écris ce que tu as dit…')}</span>}
      {(etat === 'installer' || etat === 'installation' || erreur) && (
        <div className="micro-bulle" role="dialog">
          {etat === 'installer' && (
            <>
              <strong>{t('Dictée vocale sur ce PC')}</strong>
              <p>
                {t(
                  'Gratuite et sans limite, elle marche même sans Internet. Lupo doit d’abord télécharger le moteur de voix une seule fois (environ {mo} Mo).',
                  { mo: lirePrefs().dictee.modele === 'small' ? 470 : 150 },
                )}
              </p>
              <div className="ligne">
                <span className="pousse" />
                <button className="bouton" onClick={() => setEtat('repos')}>
                  {t('Plus tard')}
                </button>
                <button className="bouton principal" onClick={() => void installer()}>
                  {t('Télécharger')}
                </button>
              </div>
            </>
          )}
          {etat === 'installation' && (
            <>
              <strong>{install?.texte ? t(install.texte) : t('Préparation…')}</strong>
              <div className="maj-barre">
                <div className="maj-rempli" style={{ width: `${install?.pourcent ?? 0}%` }} />
              </div>
            </>
          )}
          {erreur && etat !== 'installation' && (
            <div className="micro-erreur" onClick={() => setErreur('')}>
              {erreur}
            </div>
          )}
        </div>
      )}
    </span>
  );
}
