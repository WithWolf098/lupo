import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

// Monaco est chargé depuis l'app (jamais depuis Internet). Le moteur TypeScript vérifie les erreurs (voir verifTs.ts).
self.MonacoEnvironment = {
  getWorker: (_id: string, label: string) =>
    label === 'json' ? new JsonWorker() : label === 'typescript' || label === 'javascript' ? new TsWorker() : new EditorWorker(),
};
loader.config({ monaco });

monaco.editor.defineTheme('logiciel', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: '', foreground: 'ede6dc' },
    { token: 'comment', foreground: '7a7166', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'e8a96b' },
    { token: 'string', foreground: '8fd6a0' },
    { token: 'number', foreground: 'f2c879' },
    { token: 'delimiter', foreground: 'b5ab9e' },
  ],
  colors: {
    'editor.background': '#110f0d',
    'editor.foreground': '#ede6dc',
    'editor.lineHighlightBackground': '#1a1713',
    'editorLineNumber.foreground': '#4d453c',
    'editorLineNumber.activeForeground': '#b5ab9e',
    'editor.selectionBackground': '#4cc97f38',
    'editorCursor.foreground': '#6fdc9b',
    'editorIndentGuide.background1': '#26211c',
    'editorWidget.background': '#1b1814',
    'scrollbarSlider.background': '#ffffff14',
    'scrollbarSlider.hoverBackground': '#ffffff24',
  },
});

const LANGAGES: Record<string, string> = {
  luau: 'lua',
  lua: 'lua',
  json: 'json',
  md: 'markdown',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  css: 'css',
  html: 'html',
  ps1: 'powershell',
  toml: 'ini',
  yaml: 'yaml',
  yml: 'yaml',
};

export function langage(chemin: string): string {
  const ext = chemin.split('.').pop()?.toLowerCase() ?? '';
  return LANGAGES[ext] ?? 'plaintext';
}

export function uriDe(chemin: string): string {
  return 'file:///' + chemin.replace(/\\/g, '/');
}

/** Fichiers ouverts avec des modifications non enregistrées (tous projets confondus), tenu à jour par chaque `Editeur`. */
export const nonEnregistres = new Set<string>();

/** Les fichiers non enregistrés d'un projet. */
export function nonEnregistresDe(projet: string): string[] {
  const base = projet.toLowerCase().replace(/[\\/]+$/, '') + '\\';
  return [...nonEnregistres].filter((c) => c.toLowerCase().startsWith(base));
}

/** Enregistre le texte en cours (celui de Monaco) de ces fichiers. */
export async function enregistrer(chemins: string[], ecrire: (chemin: string, texte: string) => Promise<unknown>) {
  for (const c of chemins) {
    const modele = monaco.editor.getModel(monaco.Uri.parse(uriDe(c)));
    if (modele) await ecrire(c, modele.getValue());
    nonEnregistres.delete(c);
  }
}

// Pour les scripts du mode test (LOGICIEL_SCRIPT) : taper dans l'éditeur avec `__monaco.editor.getEditors()[0].trigger('test', 'type', { text })`.
(globalThis as { __monaco?: typeof monaco }).__monaco = monaco;

export { monaco };
