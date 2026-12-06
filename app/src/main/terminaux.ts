import * as pty from '@lydell/node-pty';

export interface OptionsTerminal {
  cwd: string;
  fichier?: string; // exécutable (défaut : PowerShell)
  args?: string[];
  env?: Record<string, string | undefined>;
  donnees: (d: string) => void;
  fin: (code: number) => void;
}

/** Terminaux réels (PowerShell, Rojo, Claude…) affichés dans le panneau du bas. */
export class Terminaux {
  private liste = new Map<string, pty.IPty>();

  creer(id: string, o: OptionsTerminal): void {
    this.fermer(id);
    const p = pty.spawn(o.fichier ?? 'powershell.exe', o.args ?? ['-NoLogo'], {
      name: 'xterm-256color',
      cols: 100,
      rows: 24,
      cwd: o.cwd,
      env: (o.env ?? process.env) as Record<string, string>,
      useConpty: true,
    });
    p.onData(o.donnees);
    p.onExit(({ exitCode }) => {
      if (this.liste.get(id) === p) this.liste.delete(id);
      o.fin(exitCode);
    });
    this.liste.set(id, p);
  }

  ecrire(id: string, d: string): void {
    this.liste.get(id)?.write(d);
  }

  redim(id: string, cols: number, lignes: number): void {
    if (cols > 0 && lignes > 0) this.liste.get(id)?.resize(cols, lignes);
  }

  fermer(id: string): void {
    const p = this.liste.get(id);
    if (!p) return;
    this.liste.delete(id);
    p.kill();
  }

  toutFermer(): void {
    for (const id of [...this.liste.keys()]) this.fermer(id);
  }
}
