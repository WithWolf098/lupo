import { dialog, ipcMain } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DemandeNotification, Equipe, IdService, ModeAuth, Onglets, Preferences, PropositionSkill } from '../shared/api';
import { afficherNotification, changerSonNotification } from './notifications';
import { definirBlenderManuel, detecter, testerCle } from './services';
import { examinerCleRoblox, nomGroupeRoblox } from './roblox';
import { etatDictee, installerDictee, surEtatDictee, transcrire } from './dictee';
import { listerSkills, preparerPluginSkills } from './skills';
import { ecrireSkillDepuisRecette, garderSkillPerso, lireSkillPerso, supprimerSkillPerso } from './skillsPerso';
import { ecrireMemoireGlobale, lireMemoire } from './memoire';
import { chiffrer, cleApi, dechiffrer, ecrireReglagesFichier, equipesDe, lireReglagesFichier, prefsDe, reglagesPublics } from './reglages';
import { deconnecterClaude, preparerClaude } from './compteClaude';
import { connexionCodex, deconnecterCodex, preparerCodex, trouverCodex } from './codex';
import { lireUsageClaude } from './usageClaude';
import { completerMiniatures, miniaturesRatees } from './modeles3d';
import { chargerStockage } from './ipcProjets';
import { envoyer, etat, fermerSession, projetOuvert } from './etat';

export function brancherIpcReglages(): void {
  const h = ipcMain.handle.bind(ipcMain);

  // Réglages
  h('reglages:lire', () => reglagesPublics(lireReglagesFichier()));
  h('reglages:ecrire', (_e, m: { auth?: ModeAuth; cleApi?: string; modele?: string; assistantFini?: boolean; onglets?: Onglets; equipes?: Equipe[] }) => {
    const r = lireReglagesFichier();
    if (m.onglets) r.onglets = m.onglets;
    if (Array.isArray(m.equipes)) r.equipes = equipesDe({ ...r, equipes: m.equipes });
    if (m.auth) r.auth = m.auth;
    if (m.modele !== undefined) r.modele = m.modele;
    if (m.assistantFini !== undefined) r.assistantFini = m.assistantFini;
    if (m.cleApi !== undefined) {
      if (m.cleApi === '') delete r.cleApi;
      else r.cleApi = chiffrer(m.cleApi);
    }
    ecrireReglagesFichier(r);
    if (m.auth || m.cleApi !== undefined) fermerSession(); // la prochaine conversation prendra la nouvelle connexion
    return reglagesPublics(r);
  });
  h('reglages:racine', (_e, dossier: string) => {
    if (!dossier?.trim() || !path.isAbsolute(dossier)) throw new Error('Choisis un dossier complet (ex : D:\\MesJeux\\Logiciel).');
    fs.mkdirSync(dossier, { recursive: true });
    const r = lireReglagesFichier();
    r.racine = path.resolve(dossier);
    ecrireReglagesFichier(r);
    chargerStockage();
    envoyer('bibli:change');
    return reglagesPublics(r);
  });

  h('memoire:globale', () => lireMemoire('partout'));
  h('memoire:ecrireGlobale', (_e, lignes: unknown) =>
    ecrireMemoireGlobale(Array.isArray(lignes) ? lignes.filter((l): l is string => typeof l === 'string') : []),
  );
  h('reglages:skill', (_e, id: string, actif: boolean, pour?: 'chatgpt') => {
    const r = lireReglagesFichier();
    const champ = pour === 'chatgpt' ? 'skillsDesactivesChatgpt' : 'skillsDesactives';
    const desactives = new Set(r[champ] ?? []);
    if (actif) desactives.delete(id);
    else desactives.add(id);
    r[champ] = [...desactives];
    ecrireReglagesFichier(r);
    if (champ === 'skillsDesactives') etat.pluginSkills = preparerPluginSkills(r.skillsDesactives); // pour les prochains agents
    return reglagesPublics(r);
  });

  // Skills perso (« En faire un skill » sur une recette)
  let ecritureSkill: AbortController | null = null;
  const refairePlugin = () => {
    etat.pluginSkills = preparerPluginSkills(lireReglagesFichier().skillsDesactives);
  };
  h('skills:liste', () => listerSkills(lireReglagesFichier().skillsDesactives));
  h('skills:ecrireRecette', async (_e, chemin: string, recette: string) => {
    ecritureSkill?.abort();
    const arret = new AbortController();
    ecritureSkill = arret;
    try {
      return await ecrireSkillDepuisRecette(projetOuvert(chemin), String(recette), arret.signal);
    } finally {
      if (ecritureSkill === arret) ecritureSkill = null;
    }
  });
  h('skills:arreter', () => ecritureSkill?.abort());
  h('skills:lire', (_e, id: string) => lireSkillPerso(String(id)));
  h('skills:garder', (_e, p: PropositionSkill) => {
    const id = garderSkillPerso({
      ...(p?.id ? { id: String(p.id) } : {}),
      titre: String(p?.titre ?? ''),
      resume: String(p?.resume ?? ''),
      contenu: String(p?.contenu ?? ''),
      ...(p?.recette ? { recette: String(p.recette) } : {}),
    });
    refairePlugin();
    return id;
  });
  h('skills:supprimer', (_e, id: string) => {
    supprimerSkillPerso(String(id));
    const r = lireReglagesFichier();
    if (r.skillsDesactives?.includes(id)) {
      r.skillsDesactives = r.skillsDesactives.filter((x) => x !== id);
      ecrireReglagesFichier(r);
    }
    refairePlugin();
    return reglagesPublics(r);
  });
  h('reglages:blender', async (_e, mode: 'choisir' | 'auto') => {
    const r = lireReglagesFichier();
    if (mode === 'choisir') {
      const c = await dialog.showOpenDialog(etat.fenetre!, {
        title: 'Où est Blender ? Choisis le fichier blender.exe',
        defaultPath: etat.cheminBlender ? path.dirname(etat.cheminBlender) : process.env.ProgramFiles,
        filters: [{ name: 'Blender', extensions: ['exe'] }],
        properties: ['openFile'],
      });
      if (c.canceled || !c.filePaths[0]) return reglagesPublics(r);
      const f = c.filePaths[0];
      if (path.basename(f).toLowerCase() !== 'blender.exe') throw new Error('Choisis le fichier « blender.exe » (dans le dossier d’installation de Blender).');
      r.blender = f;
    } else delete r.blender;
    ecrireReglagesFichier(r);
    definirBlenderManuel(r.blender);
    etat.blender.oublier();
    etat.cheminBlender = await etat.blender.chemin();
    miniaturesRatees.clear(); // ont pu rater faute de Blender
    void completerMiniatures();
    return reglagesPublics(r);
  });

  h('reglages:robloxGroupe', async (_e, g: { id: string; cle: string } | null) => {
    const r = lireReglagesFichier();
    if (!g) delete r.robloxGroupe;
    else {
      const id = String(g.id ?? '')
        .trim()
        .replace(/^.*\/(groups|communities)\/(\d+).*$/i, '$2');
      if (!/^\d+$/.test(id)) throw new Error('L’ID du groupe ne contient que des chiffres (il est dans l’adresse de la page du groupe).');
      const cle = String(g.cle ?? '').trim();
      if (!cle) throw new Error('Colle la clé API créée dans le groupe.');
      const k = await examinerCleRoblox(cle);
      if (!k.envoiPossible) throw new Error('Clé valide, mais sans la permission « Assets » (lecture + écriture).');
      if (k.groupId && k.groupId !== id) throw new Error(`Cette clé appartient au groupe ${k.groupId}, pas au groupe ${id}.`);
      r.robloxGroupe = { id, nom: await nomGroupeRoblox(id), cle: chiffrer(cle) };
    }
    ecrireReglagesFichier(r);
    return reglagesPublics(r);
  });

  // Notifications Lupo (fenêtre + son)
  h('notif:afficher', (_e, d: DemandeNotification) => afficherNotification(d));
  h('reglages:sonNotification', (_e, mode: 'choisir' | 'base') => changerSonNotification(mode === 'choisir' ? 'choisir' : 'base'));

  // Services externes
  h('services:detecter', async () => {
    const [d, codex] = await Promise.all([detecter(), trouverCodex()]);
    return { ...d, codex: codex?.chemin, codexConnexion: codex ? await connexionCodex(codex) : undefined };
  });
  h('claude:deconnecter', () => deconnecterClaude());
  h('codex:preparer', (_e, action: 'installer' | 'connecter') => preparerCodex(action === 'installer' ? 'installer' : 'connecter'));
  h('codex:deconnecter', () => deconnecterCodex());
  h('claude:usage', () => lireUsageClaude());
  h('reglages:prefs', (_e, m: Partial<Preferences>) => {
    const r = lireReglagesFichier();
    const prefs = prefsDe({ ...r, prefs: { ...r.prefs, ...m } });
    r.prefs = prefs;
    ecrireReglagesFichier(r);
    etat.fenetre?.webContents.setZoomFactor(prefs.zoom);
    return reglagesPublics(r);
  });
  h('claude:preparer', (_e, action: 'installer' | 'connecter' | 'node') => preparerClaude(action === 'installer' || action === 'node' ? action : 'connecter'));
  h('services:regler', (_e, id: IdService, m: { actif?: boolean; cle?: string }) => {
    const r = lireReglagesFichier();
    const s = { actif: false, ...r.services?.[id] };
    if (m.actif !== undefined) s.actif = m.actif;
    if (m.cle !== undefined) {
      if (m.cle === '') delete s.cle;
      else s.cle = chiffrer(m.cle);
    }
    r.services = { ...r.services, [id]: s };
    ecrireReglagesFichier(r);
    fermerSession(); // les agents reçoivent les clés au démarrage
    return reglagesPublics(r);
  });
  // Dictée vocale
  surEtatDictee((e) => etat.fenetre?.webContents.send('dictee:etat', e));
  h('dictee:etat', () => etatDictee());
  h('dictee:installer', (_e, modele: 'base' | 'small') => installerDictee(modele === 'small' ? 'small' : 'base'));
  h('dictee:transcrire', (_e, wav: Uint8Array) => {
    const r = lireReglagesFichier();
    const p = prefsDe(r);
    const service = p.dictee.moteur === 'local' ? undefined : r.services?.[p.dictee.moteur];
    return transcrire(wav, { ...p.dictee, langue: p.langue, cle: service?.actif ? dechiffrer(service.cle) : undefined });
  });
  h('services:tester', (_e, id: IdService | 'anthropic', cle?: string) => {
    const r = lireReglagesFichier();
    const k = cle?.trim() || (id === 'anthropic' ? cleApi(r) : dechiffrer(r.services?.[id]?.cle));
    if (!k) return { ok: false, message: 'Aucune clé à tester.' };
    return testerCle(id, k);
  });
}
