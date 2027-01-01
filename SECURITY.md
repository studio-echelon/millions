# Sécurité

## Signaler une faille

Ne créez pas de ticket public. Dans l'onglet **Security** du dépôt, choisissez **Report a vulnerability** : seuls les responsables le voient.

## Ce qui protège une installation

- Seuls les ports 80 et 443 sont ouverts. La base, Studio et les services internes ne sont pas joignables de l'extérieur.
- Toutes les clés sont tirées au hasard à l'installation, dans un seul fichier que seul `root` peut lire.
- La console refuse tout sans mot de passe, freine les essais, et n'accepte pas les demandes venues d'un autre site.
- L'accès de Claude passe par un utilisateur de la base qui ne peut que lire, et à qui les mots de passe, les jetons de connexion et le Vault sont fermés.
- La console et le guichet tournent sans droits, sur un disque en lecture seule.

## Ce qui reste à votre charge

- Entrer sur le serveur avec une clé SSH et non un mot de passe. `millions` le dit si ce n'est pas le cas.
- Écrire les règles d'accès de vos tables. Une table ouverte sans règle est lisible par tous : la console le signale.
- Garder la copie externe dans un endroit privé : elle contient toutes les clés.
- Mettre à jour Millions et Supabase.

Aucun logiciel n'est inviolable. Les attaques rejouées à chaque envoi sont dans `essais/attaque.mjs`, les pannes provoquées dans `essais/casse.mjs`.
