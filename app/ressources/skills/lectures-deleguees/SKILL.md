---
name: lectures-deleguees
description: Quand tu tournes sur Opus (ou Fable), confie les grosses lectures du projet (plus de 3 fichiers, code dont tu ne connais pas l'emplacement, découverte du projet en début de conversation) à un sous-agent moins cher — « lecteur » (Haiku) pour chercher et lire, « analyste » (Sonnet) pour résumer un système ou comparer des fichiers. À charger avant d'explorer le projet, de chercher où se trouve un système, ou de lire beaucoup de fichiers.
---

# Lectures déléguées

Lire beaucoup de fichiers avec Opus coûte cher : chaque fichier lu reste dans ta conversation et se repaie à chaque message. Un sous-agent lit à ta place avec un modèle moins cher et ne te renvoie que l'essentiel.

**Seulement si ton modèle est Opus ou Fable.** Sur Sonnet ou Haiku, lis toi-même : déléguer ne ferait presque rien gagner.

## Quand déléguer
- Tu dois lire **plus de 3 fichiers** pour comprendre quelque chose.
- Tu **ne sais pas où** se trouve le code (« où est géré l'argent ? », « qui appelle cette fonction ? »).
- **Début de conversation** : découvrir le projet (notes, architecture, systèmes existants).

## Quand lire toi-même
- Le ou les 2 fichiers que tu vas **modifier** : tu dois voir leur texte exact pour l'éditer.
- Un fichier précis dont tu connais déjà le chemin, lu une seule fois.
- Une info déjà dans ta conversation : ne la fais pas relire.

## Quel sous-agent (outil Agent, `subagent_type`)
- **`lecteur`** (Haiku) : chercher des fichiers, trouver où est un système, lister des fonctions, relever des valeurs. Le moins cher.
- **`analyste`** (Sonnet) : quand il faut juger — résumer comment marche un système, comparer deux fichiers, repérer une incohérence.
- En cas de doute : `lecteur`. Plusieurs recherches indépendantes → plusieurs sous-agents dans le même message.

## Bien briefer (le sous-agent repart de zéro)
- Dis exactement ce que tu cherches et pourquoi, en 2-4 phrases.
- Donne les dossiers ou fichiers de départ si tu les connais (`src/server/`, `Notes/Architecture.md`).
- Demande une **réponse courte** : chemins `fichier:ligne`, noms de fonctions, quelques lignes de code clés si utiles — pas le contenu des fichiers.

Exemple : « Dans src/, trouve où les pièces du joueur sont ajoutées et retirées (serveur et client). Réponds en 10 lignes max : fichier:ligne + nom de la fonction + une phrase sur ce qu'elle fait. »

## Ensuite
Fais confiance au résumé, puis lis toi-même seulement les fichiers que tu vas modifier. Ne dis pas à l'utilisateur que tu délègues, sauf s'il le demande.
