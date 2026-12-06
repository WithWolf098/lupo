import type { ITheme, Terminal } from '@xterm/xterm';
import type { IdTheme } from '../shared/api';
import { monaco } from './monaco';

/**
 * Thème de couleurs : les jetons CSS changent avec `data-theme` sur <html> (styles.css),
 * l'éditeur Monaco et les terminaux xterm sont recolorés à partir de ces jetons.
 */

const terminaux = new Set<Terminal>();

/** Couleur d'un jeton CSS du thème actuel (ex. '--accent'). */
const jeton = (nom: string) => getComputedStyle(document.documentElement).getPropertyValue(nom).trim();
const sansDiese = (c: string) => c.replace('#', '').slice(0, 6);

export function themeTerminal(): ITheme {
  return {
    background: jeton('--terminal'),
    foreground: jeton('--texte'),
    cursor: jeton('--accent-fort'),
    selectionBackground: `${jeton('--accent')}44`,
    black: jeton('--panneau-2'),
    brightBlack: '#5e564c',
    red: '#e8604b',
    brightRed: '#f28b78',
    green: '#4cc97f',
    brightGreen: '#7fe0a6',
    yellow: '#eb9a45',
    brightYellow: '#f5c27a',
    blue: '#62acf0',
    brightBlue: '#94c8f6',
    magenta: '#d39bd0',
    brightMagenta: '#e6bfe3',
    cyan: '#5fc9bf',
    brightCyan: '#8fe0d8',
    white: jeton('--texte'),
    brightWhite: '#ffffff',
  };
}

/** Un terminal suit le thème tant qu'il est enregistré ; renvoie la fonction pour l'oublier. */
export function suivreTheme(t: Terminal): () => void {
  terminaux.add(t);
  return () => terminaux.delete(t);
}

function themeMonaco() {
  monaco.editor.defineTheme('logiciel', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: sansDiese(jeton('--texte')) },
      { token: 'comment', foreground: '7a7166', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'e8a96b' },
      { token: 'string', foreground: '8fd6a0' },
      { token: 'number', foreground: 'f2c879' },
      { token: 'delimiter', foreground: 'b5ab9e' },
    ],
    colors: {
      'editor.background': jeton('--editeur'),
      'editor.foreground': jeton('--texte'),
      'editor.lineHighlightBackground': jeton('--panneau-2'),
      'editorLineNumber.foreground': jeton('--bord-fort'),
      'editorLineNumber.activeForeground': jeton('--attenue'),
      'editor.selectionBackground': `${jeton('--accent')}38`,
      'editorCursor.foreground': jeton('--accent-fort'),
      'editorIndentGuide.background1': jeton('--bord'),
      'editorWidget.background': jeton('--panneau-2'),
      'scrollbarSlider.background': '#ffffff14',
      'scrollbarSlider.hoverBackground': '#ffffff24',
    },
  });
  monaco.editor.setTheme('logiciel');
}

let actuel: IdTheme | null = null;

export function appliquerTheme(id: IdTheme): void {
  if (id === actuel) return;
  actuel = id;
  if (id === 'lupo') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = id;
  themeMonaco();
  const t = themeTerminal();
  for (const term of terminaux) term.options.theme = t;
}
