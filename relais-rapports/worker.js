// Relais des rapports d'erreur de Lupo → salon Discord privé du créateur.
// L'adresse du webhook Discord reste ici, en secret (DISCORD_WEBHOOK) : elle n'est jamais dans Lupo.
const TAILLE_MAX = 100_000; // caractères de rapport acceptés

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Lupo relay', { status: 405 });
    if (!env.DISCORD_WEBHOOK) return new Response('Non configuré', { status: 503 });

    // 3 rapports par minute et par adresse IP (si la limite est configurée dans wrangler.toml)
    if (env.LIMITE) {
      const ip = request.headers.get('CF-Connecting-IP') || 'inconnue';
      const { success } = await env.LIMITE.limit({ key: ip });
      if (!success) return new Response('Trop de rapports', { status: 429 });
    }

    const version = (request.headers.get('X-Lupo-Version') || '').trim();
    if (!/^[\w.-]{1,24}$/.test(version)) return new Response('Version invalide', { status: 400 });

    const texte = (await request.text()).slice(0, TAILLE_MAX);
    if (!texte.trim()) return new Response('Rapport vide', { status: 400 });

    // Le message est écrit ici (jamais repris du client) et aucune mention n'est autorisée.
    const form = new FormData();
    form.append(
      'payload_json',
      JSON.stringify({
        content: `Rapport d'erreur Lupo ${version}`,
        allowed_mentions: { parse: [] },
      }),
    );
    form.append('files[0]', new Blob([texte], { type: 'text/plain' }), 'rapport.txt');

    const r = await fetch(env.DISCORD_WEBHOOK, { method: 'POST', body: form });
    return new Response(r.ok ? 'OK' : 'Discord a refusé', { status: r.ok ? 200 : 502 });
  },
};
