# Assistant de capture de Lupo : photographie la fenêtre de Roblox Studio (même cachée par d'autres
# fenêtres) pour les outils studio_capture / studio_rafale des agents.
# Lancé une fois par Lupo (captureStudio.ts) puis gardé ouvert : une commande JSON par ligne sur
# l'entrée, une réponse JSON par ligne sur la sortie. Les textes non ASCII arrivent en \uXXXX.

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class LupoCapture {
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

  static readonly List<Bitmap> images = new List<Bitmap>();

  // Pixels réels (pas mis à l'échelle par Windows) : la même mesure pour la marque et les captures.
  public static void Initialiser() { SetProcessDPIAware(); }

  /// Fenêtres de Roblox Studio : "poignée<TAB>titre".
  public static string[] Fenetres() {
    var pids = new HashSet<uint>();
    foreach (var p in Process.GetProcessesByName("RobloxStudioBeta")) pids.Add((uint)p.Id);
    var liste = new List<string>();
    EnumWindows((h, x) => {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pids.Contains(pid) && IsWindowVisible(h)) {
        var sb = new StringBuilder(512);
        GetWindowText(h, sb, 512);
        var t = sb.ToString();
        if (t.Contains("Roblox Studio")) liste.Add(h.ToInt64() + "\t" + t);
      }
      return true;
    }, IntPtr.Zero);
    return liste.ToArray();
  }

  /// Une fenêtre réduite ne se dessine plus : on la remet sans lui donner la main. Vrai si elle était réduite.
  public static bool Montrer(long h) {
    var w = new IntPtr(h);
    if (!IsIconic(w)) return false;
    ShowWindow(w, 4); // SW_SHOWNOACTIVATE
    return true;
  }

  public static void Reduire(long h) { ShowWindow(new IntPtr(h), 7); } // SW_SHOWMINNOACTIVE

  static Bitmap Prendre(IntPtr w) {
    RECT r;
    if (!GetWindowRect(w, out r)) throw new Exception("Fenêtre de Studio introuvable (fermée ?)");
    int lw = r.R - r.L, lh = r.B - r.T;
    if (lw < 100 || lh < 100) throw new Exception("La fenêtre de Studio est trop petite ou réduite.");
    var b = new Bitmap(lw, lh, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(b)) {
      var dc = g.GetHdc();
      bool ok;
      try { ok = PrintWindow(w, dc, 2); } finally { g.ReleaseHdc(dc); } // 2 = PW_RENDERFULLCONTENT (vue 3D comprise)
      if (!ok) { b.Dispose(); throw new Exception("Windows n'a pas pu photographier Studio."); }
    }
    return b;
  }

  /// Cherche les 4 carrés magenta posés par le plugin aux coins de la vue 3D.
  /// Renvoie [x, y, largeur, hauteur, largeurFenetre, hauteurFenetre], ou [largeurFenetre, hauteurFenetre] si absents.
  public static int[] Marque(long h) {
    using (var b = Prendre(new IntPtr(h))) {
      var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
      int minX = int.MaxValue, minY = int.MaxValue, maxX = -1, maxY = -1, n = 0;
      var ligne = new byte[d.Stride];
      for (int y = 0; y < b.Height; y++) {
        Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), ligne, 0, d.Stride);
        for (int x = 0; x < b.Width; x++) {
          int i = x * 4;
          if (ligne[i + 2] > 230 && ligne[i] > 230 && ligne[i + 1] < 40) {
            n++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      b.UnlockBits(d);
      if (n < 40 || maxX - minX < 100 || maxY - minY < 100) return new int[] { b.Width, b.Height };
      return new int[] { minX, minY, maxX - minX + 1, maxY - minY + 1, b.Width, b.Height };
    }
  }

  /// Prend n images (toutes les `intervalle` ms), découpées sur la zone et réduites à `largeur` px au plus. Gardées en mémoire.
  public static int Capturer(long h, int x, int y, int lw, int lh, int n, int intervalle, int largeur) {
    var w = new IntPtr(h);
    var chrono = Stopwatch.StartNew();
    for (int i = 0; i < n; i++) {
      long reste = (long)i * intervalle - chrono.ElapsedMilliseconds;
      if (reste > 0) Thread.Sleep((int)reste);
      using (var b = Prendre(w)) {
        var zone = Rectangle.Intersect(new Rectangle(x, y, lw, lh), new Rectangle(0, 0, b.Width, b.Height));
        if (lw <= 0 || zone.Width < 50 || zone.Height < 50) zone = new Rectangle(0, 0, b.Width, b.Height);
        double k = Math.Min(1.0, (double)largeur / zone.Width);
        int cw = Math.Max(1, (int)Math.Round(zone.Width * k)), ch = Math.Max(1, (int)Math.Round(zone.Height * k));
        var c = new Bitmap(cw, ch, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(c)) {
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.PixelOffsetMode = PixelOffsetMode.HighQuality;
          g.DrawImage(b, new Rectangle(0, 0, cw, ch), zone, GraphicsUnit.Pixel);
        }
        images.Add(c);
      }
    }
    return images.Count;
  }

  public static void Vider() {
    foreach (var b in images) b.Dispose();
    images.Clear();
  }

  /// Assemble les images prises en une planche (grille, étiquette en haut à gauche de chaque image) → JPEG.
  public static int[] Planche(string fichier, int colonnes, string[] etiquettes) {
    if (images.Count == 0) throw new Exception("Aucune image prise.");
    try {
      int cw = 0, ch = 0;
      foreach (var b in images) { cw = Math.Max(cw, b.Width); ch = Math.Max(ch, b.Height); }
      int cols = Math.Max(1, Math.Min(colonnes, images.Count));
      int rangs = (images.Count + cols - 1) / cols;
      int ecart = images.Count > 1 ? 4 : 0;
      using (var p = new Bitmap(cols * cw + (cols - 1) * ecart, rangs * ch + (rangs - 1) * ecart, PixelFormat.Format24bppRgb))
      using (var g = Graphics.FromImage(p))
      using (var police = new Font("Segoe UI", 12f, FontStyle.Bold, GraphicsUnit.Pixel))
      using (var fond = new SolidBrush(Color.FromArgb(190, 13, 11, 9)))
      using (var encre = new SolidBrush(Color.FromArgb(245, 238, 226))) {
        g.Clear(Color.FromArgb(13, 11, 9));
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        for (int i = 0; i < images.Count; i++) {
          int px = (i % cols) * (cw + ecart), py = (i / cols) * (ch + ecart);
          g.DrawImage(images[i], px, py, images[i].Width, images[i].Height);
          var texte = etiquettes != null && i < etiquettes.Length ? etiquettes[i] : "";
          if (!string.IsNullOrEmpty(texte)) {
            var t = g.MeasureString(texte, police);
            g.FillRectangle(fond, px + 4, py + 4, t.Width + 8, t.Height + 4);
            g.DrawString(texte, police, encre, px + 8, py + 6);
          }
        }
        var jpeg = Array.Find(ImageCodecInfo.GetImageEncoders(), e => e.MimeType == "image/jpeg");
        var parametres = new EncoderParameters(1);
        parametres.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L);
        p.Save(fichier, jpeg, parametres);
        return new int[] { p.Width, p.Height };
      }
    } finally {
      Vider();
    }
  }
}
'@

[LupoCapture]::Initialiser()
[Console]::Out.WriteLine('{"pret":true}')

while ($true) {
  $ligne = [Console]::In.ReadLine()
  if ($null -eq $ligne) { break }
  $c = $null
  try {
    $c = $ligne | ConvertFrom-Json
    $r = @{}
    switch ($c.op) {
      'fenetres' { $r.fenetres = @([LupoCapture]::Fenetres()) }
      'montrer' { $r.reduite = [LupoCapture]::Montrer([long]$c.h) }
      'reduire' { [LupoCapture]::Reduire([long]$c.h) }
      'marque' { $r.zone = @([LupoCapture]::Marque([long]$c.h)) }
      'capturer' { $r.total = [LupoCapture]::Capturer([long]$c.h, [int]$c.x, [int]$c.y, [int]$c.l, [int]$c.t, [int]$c.n, [int]$c.intervalle, [int]$c.largeur) }
      'planche' { $r.taille = @([LupoCapture]::Planche([string]$c.fichier, [int]$c.colonnes, [string[]]@($c.etiquettes))) }
      'vider' { [LupoCapture]::Vider() }
      default { throw "commande inconnue : $($c.op)" }
    }
    $r.id = $c.id
    $r.ok = $true
  } catch {
    $e = $_.Exception
    while ($e.InnerException) { $e = $e.InnerException }
    $r = @{ id = $(if ($c) { $c.id } else { 0 }); ok = $false; erreur = $e.Message }
  }
  [Console]::Out.WriteLine(($r | ConvertTo-Json -Compress -Depth 4))
}
