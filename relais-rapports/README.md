# Relais des rapports d'erreur

Petit Worker Cloudflare (gratuit) : Lupo lui envoie le rapport, il le transmet au salon Discord du créateur.
L'adresse du webhook Discord reste en **secret** côté Cloudflare, jamais dans le code.

## Mise en ligne (une fois)

Depuis ce dossier :

1. `npx wrangler login` (ouvre le navigateur ; compte Cloudflare gratuit)
2. `npx wrangler secret put DISCORD_WEBHOOK` (coller l'adresse du webhook Discord quand il la demande)
3. `npx wrangler deploy` : affiche l'adresse `https://lupo-relais.<compte>.workers.dev`
4. Mettre cette adresse dans `URL_RELAIS` (`app/src/main/rapportErreur.ts`), recompiler.

Changer de webhook plus tard : refaire l'étape 2 seulement (rien à recompiler).
