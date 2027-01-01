# Contribuer à Millions

Un Supabase complet sur un seul serveur, à petit prix : les briques libres de Supabase, telles quelles, plus une console en français, des sauvegardes, une surveillance, un doublon avec un Supabase existant et un accès pour Claude.

Ici, c'est le code. Sur un serveur déjà installé, tapez `millions`.

## Plan

| Dossier | Contenu |
|---|---|
| `installer.sh` | Installe, reprend une installation coupée, met à jour (retour arrière tout seul si ça rate), repart d'une copie (`--reprendre`) |
| `console/` | La console : `serveur.mjs` (pages et API), `mcp.mjs` (Claude), `veille.mjs` (alertes), `doublon.mjs` et `transfert.mjs` (Supabase vers ici), `guichet.mjs` (messages en rafale, Stripe), `atelier.mjs` (réglages et Edge Functions), `migrations.mjs`, `porte.mjs` (les sites atteignent-ils chaque service ?), `commandes.mjs`, `modeles/` |
| `console/public/` | L'écran, en JavaScript et CSS sans outil à construire |
| `serveur/` | Ce qui tourne sur le serveur : surcouche Docker Compose, Caddy, `sauvegarde.sh`, `transfert.sh`, `lecture.sql`, `vider.sql`, `reglages.tsv` (ce que la page Réglages peut changer), et le `CLAUDE.md` posé dans `/opt/millions` |
| `outils/` | La commande `millions` et ce qu'elle appelle, dont `taille.sh` (réglages selon le serveur) et `ouvrier.sh` (ce que la console peut demander au serveur) |
| `skills/`, `commands/`, `.claude-plugin/` | Le plugin Claude Code |
| `essais/` | Tous les essais |

## Règles

1. **Les fichiers officiels de Supabase ne sont jamais modifiés.** Tout passe par `serveur/docker-compose.millions.yml`.
2. **Supabase (la source) est seulement lu.** Une commande qui écrit là-bas est un bug grave.
3. **Rien ne s'efface sans que la personne l'ait demandé**, et jamais sans sauvegarde avant.
4. **Aucun secret** dans un journal, une réponse de l'API, un argument de programme ou un essai.
5. Scripts en `sh` simple (dash), vérifiés par shellcheck. Pas de dépendance en plus dans la console : `pg`, le SDK MCP et `zod` suffisent.
6. Textes en français simple : dire ce qui se passe et quoi faire. Un message d'erreur donne la commande `millions …` qui règle le problème.
7. Ne rien promettre dans le README qui n'ait pas été mesuré ou essayé. Sinon, l'écrire.

## Essayer

```sh
npm ci --prefix console && npm ci --prefix essais
npm test --prefix essais                                   # vrai PostgreSQL, sans Docker
PG_BIN=/chemin/postgresql/bin npm test --prefix essais     # avec le transfert et le doublon (PostgreSQL 17 ou plus)
node essais/banc.mjs 4100                                  # la console avec des données d'essai
```

Sur GitHub, chaque envoi installe en plus le tout sur une machine neuve et y joue `essais/complet.mjs` (comptes, fichiers, sauvegarde, restauration, transfert) puis `essais/entretien.mjs` (mise à jour, retour arrière, copie, reprise). Ailleurs, en même temps : `attaque.mjs`, `casse.mjs`, `gros.mjs` (des milliers de visiteurs), `depuis.sh` (venir de la version publiée), `acote.sh` (un site tourne déjà sur la machine), `mcp-complet.mjs` (tout faire par MCP) et `ouvrier.sh`.

Après un changement à l'écran : le regarder à 1440 et à 390 pixels de large, en clair et en sombre.
