# Sécurité

## Signaler une faille

Ne créez pas de ticket public. Dans l'onglet **Security** du dépôt, choisissez **Report a vulnerability** : seuls les responsables le voient.

## Ce qui protège une installation

- Seuls les ports 80 et 443 sont ouverts. Installé à côté d'un autre site (`--a-cote`), Millions n'en ouvre aucun. La base et les services internes ne sont pas joignables de l'extérieur.
- Studio est en ligne, derrière son propre mot de passe, et refuse les demandes venues d'un autre site. Vous ne vous en servez pas ? Installez avec `--sans-studio`, ou supprimez `sites/studio.caddy` puis `millions sites`.
- Studio, l'outil qui lit la base pour lui et celui des images vivent sur un réseau à part : ni une fonction trompée par un visiteur, ni du SQL qui appelle une adresse depuis la base ne les atteignent.
- Toutes les clés sont tirées au hasard à l'installation, dans un seul fichier que seul `root` peut lire.
- La console refuse tout sans mot de passe, freine les essais, et n'accepte pas les demandes venues d'un autre site.
- À plusieurs, chacun a son mot de passe et ses droits, contrôlés par la console à chaque demande et non par l'écran. Un accès « Lecture » passe par le même utilisateur de la base que Claude : il ne peut rien changer, et les mots de passe, les jetons, le Vault et les webhooks en attente lui sont fermés. Retirer quelqu'un coupe aussitôt ses sessions et ses accès claude.ai. Changer son mot de passe aussi.
- claude.ai entre par une demande d'accord (OAuth 2.1 avec PKCE). Son jeton dure une heure, se renouvelle à usage unique, et un ancien qui revient coupe l'accès entier. Il ne sert qu'à cette console et n'a jamais plus de droits que la personne qui a dit oui.
- L'accès de Claude par jeton passe par un utilisateur de la base qui ne peut que lire, et à qui les mots de passe, les jetons de connexion et le Vault sont fermés. Le mode « Il fait tout » se choisit dans la console seulement : celui qui tient le jeton a alors tous les droits sur la base et les fonctions.
- La console et le guichet tournent sans droits, sur un disque en lecture seule. La console n'a aucun accès à Docker : pour un réglage, elle dépose une demande, et un petit programme à part (`outils/ouvrier.sh`) vérifie qu'elle est dans la liste permise, contrôle chaque valeur et l'exécute. Les secrets y entrent et n'en ressortent pas.
- Pendant un transfert, l'autre base n'est pas crue sur parole : elle ne peut lancer aucune commande ici, et rien de ce qui en vient ne tourne avec le superutilisateur. Chez Supabase, son identité est vérifiée avant d'envoyer le mot de passe.

## Ce qui reste à votre charge

- Entrer sur le serveur avec une clé SSH et non un mot de passe. `millions` le dit si ce n'est pas le cas.
- Écrire les règles d'accès de vos tables. Une table ouverte sans règle est lisible par tous : la console le signale.
- Garder la copie externe dans un endroit privé : elle contient toutes les clés. Un serveur de secours aussi : qui y entre tient tout, et peut dire au premier de s'arrêter.
- Ne donner l'accès « Édition » qu'à des gens de confiance : il lit et change toute la base. « Administration » voit en plus les clés du serveur. Après un départ, changez celles que la personne a pu voir.
- Mettre à jour Millions et Supabase.
- Ne transférer que depuis un projet à vous : ses fonctions et ses déclencheurs sont copiés, et tourneront ici.
- Relire vos Edge Functions. Supabase leur donne toutes les clés : une fonction prise par un pirate lui donne tout.
- Ne pas écrire de clé dans une fonction SQL ou un déclencheur : tout accès en lecture la voit. La console vous prévient.

## Ce qui est attaqué à chaque envoi

Sur une installation neuve, `essais/attaque.mjs` essaie d'entrer :

- par chaque adresse de la console sans mot de passe, et par les portes de service de Supabase ;
- avec des clés falsifiées, ou les clés d'exemple de Supabase ;
- en tant que visiteur connecté, pour lire ou changer ce qui est à un autre ;
- avec un accès « Lecture », pour changer une table, atteindre Studio depuis la base, ou trouver une clé du serveur dans tout ce qu'il peut lire, et avec une réponse de connexion d'entreprise rejouée ou retouchée (`essais/connexions.mjs`) ;
- avec l'accès de Claude, pour écrire, ou lire un mot de passe, un jeton ou le Vault ;
- depuis un autre site ouvert dans le navigateur de l'administrateur ;
- depuis une fonction et depuis la base, vers les outils internes ;
- depuis une console piratée, pour atteindre Docker, un fichier du serveur ou l'aiguilleur des fonctions (`essais/mcp-complet.mjs` et `essais/ouvrier.sh`) ;
- en devinant les mots de passe, en envoyant 3 000 demandes tordues, des envois énormes et 600 connexions qui traînent.

Une base source piégée est jouée dans `essais/transfert.test.mjs`, et les pannes dans `essais/casse.mjs`.

Aucun logiciel n'est inviolable, et personne d'extérieur n'a encore relu celui-ci. Ces essais couvrent Millions et la façon dont Supabase est branché, pas les failles des logiciels eux-mêmes ni celles de vos sites.
