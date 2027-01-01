# Sécurité

## Signaler une faille

Ne créez pas de ticket public. Dans l'onglet **Security** du dépôt, choisissez **Report a vulnerability** : seuls les responsables le voient.

## Ce qui protège une installation

- Seuls les ports 80 et 443 sont ouverts. Installé à côté d'un autre site (`--a-cote`), Millions n'en ouvre aucun. La base et les services internes ne sont pas joignables de l'extérieur.
- Studio est en ligne, derrière son propre mot de passe, et refuse les demandes venues d'un autre site. Vous ne vous en servez pas ? Installez avec `--sans-studio`, ou supprimez `sites/studio.caddy` puis `millions sites`.
- Studio, l'outil qui lit la base pour lui et celui des images vivent sur un réseau à part : une fonction trompée par un visiteur ne les atteint pas.
- Toutes les clés sont tirées au hasard à l'installation, dans un seul fichier que seul `root` peut lire.
- La console refuse tout sans mot de passe, freine les essais, et n'accepte pas les demandes venues d'un autre site.
- L'accès de Claude passe par un utilisateur de la base qui ne peut que lire, et à qui les mots de passe, les jetons de connexion et le Vault sont fermés. Le mode « Il fait tout » se choisit dans la console seulement : celui qui tient le jeton a alors tous les droits sur la base et les fonctions.
- La console et le guichet tournent sans droits, sur un disque en lecture seule. La console n'a aucun accès à Docker : pour un réglage, elle dépose une demande, et un petit programme à part (`outils/ouvrier.sh`) vérifie qu'elle est dans la liste permise, contrôle chaque valeur et l'exécute. Les secrets y entrent et n'en ressortent pas.
- Pendant un transfert, l'autre base n'est pas crue sur parole : elle ne peut lancer aucune commande ici, et rien de ce qui en vient ne tourne avec le superutilisateur. Chez Supabase, son identité est vérifiée avant d'envoyer le mot de passe.

## Ce qui reste à votre charge

- Entrer sur le serveur avec une clé SSH et non un mot de passe. `millions` le dit si ce n'est pas le cas.
- Écrire les règles d'accès de vos tables. Une table ouverte sans règle est lisible par tous : la console le signale.
- Garder la copie externe dans un endroit privé : elle contient toutes les clés.
- Mettre à jour Millions et Supabase.
- Ne transférer que depuis un projet à vous : ses fonctions et ses déclencheurs sont copiés, et tourneront ici.
- Relire vos Edge Functions. Supabase leur donne toutes les clés : une fonction prise par un pirate lui donne tout.
- Ne pas écrire de clé dans une fonction SQL ou un déclencheur : tout accès en lecture la voit. La console vous prévient.

## Ce qui est attaqué à chaque envoi

Sur une installation neuve, `essais/attaque.mjs` essaie d'entrer :

- par chaque adresse de la console sans mot de passe, et par les portes de service de Supabase ;
- avec des clés falsifiées, ou les clés d'exemple de Supabase ;
- en tant que visiteur connecté, pour lire ou changer ce qui est à un autre ;
- avec l'accès de Claude, pour écrire, ou lire un mot de passe, un jeton ou le Vault ;
- depuis un autre site ouvert dans le navigateur de l'administrateur ;
- depuis une fonction, vers les outils internes ;
- depuis une console piratée, pour atteindre Docker, un fichier du serveur ou l'aiguilleur des fonctions (`essais/mcp-complet.mjs` et `essais/ouvrier.sh`) ;
- en devinant les mots de passe, en envoyant 3 000 demandes tordues, des envois énormes et 600 connexions qui traînent.

Une base source piégée est jouée dans `essais/transfert.test.mjs`, et les pannes dans `essais/casse.mjs`.

Aucun logiciel n'est inviolable, et personne d'extérieur n'a encore relu celui-ci. Ces essais couvrent Millions et la façon dont Supabase est branché, pas les failles des logiciels eux-mêmes ni celles de vos sites.
