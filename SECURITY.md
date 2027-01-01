# Sécurité

## Signaler une faille

Ne créez pas de ticket public. Dans l'onglet **Security** du dépôt, choisissez **Report a vulnerability** : seuls les responsables le voient.

## Ce qui protège une installation

- Seuls les ports 80 et 443 sont ouverts. La base et les services internes ne sont pas joignables de l'extérieur.
- Studio est en ligne, derrière son propre mot de passe, et refuse les demandes venues d'un autre site. Vous ne vous en servez pas ? Installez avec `--sans-studio`, ou supprimez `sites/studio.caddy` puis `millions sites`.
- Studio, l'outil qui lit la base pour lui et celui des images vivent sur un réseau à part : une fonction trompée par un visiteur ne les atteint pas.
- Toutes les clés sont tirées au hasard à l'installation, dans un seul fichier que seul `root` peut lire.
- La console refuse tout sans mot de passe, freine les essais, et n'accepte pas les demandes venues d'un autre site.
- L'accès de Claude passe par un utilisateur de la base qui ne peut que lire, et à qui les mots de passe, les jetons de connexion et le Vault sont fermés.
- La console et le guichet tournent sans droits, sur un disque en lecture seule.

- Pendant un transfert, l'autre base n'est pas crue sur parole : elle ne peut lancer aucune commande ici, et rien de ce qui en vient ne tourne avec le superutilisateur. Chez Supabase, son identité est vérifiée avant d'envoyer le mot de passe.

## Ce qui reste à votre charge

- Entrer sur le serveur avec une clé SSH et non un mot de passe. `millions` le dit si ce n'est pas le cas.
- Écrire les règles d'accès de vos tables. Une table ouverte sans règle est lisible par tous : la console le signale.
- Garder la copie externe dans un endroit privé : elle contient toutes les clés.
- Mettre à jour Millions et Supabase.
- Ne transférer que depuis un projet à vous : ses fonctions et ses déclencheurs sont copiés, et tourneront ici.
- Relire vos Edge Functions. Supabase leur donne toutes les clés : une fonction prise par un pirate lui donne tout.
- Ne pas écrire de clé dans une fonction SQL ou un déclencheur : tout accès en lecture la voit. La console vous prévient.

Aucun logiciel n'est inviolable. Les attaques rejouées à chaque envoi sont dans `essais/attaque.mjs`, les pannes provoquées dans `essais/casse.mjs`.
