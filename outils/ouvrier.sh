#!/bin/sh
# Ce que la console a le droit de demander au serveur, et rien d'autre. Lancé par systemd dès qu'une demande arrive.
# La console n'a aucun accès à Docker : elle pose un petit fichier dans demandes/, ce script le contrôle et répond dans reponses/.
set -eu
. "${MILLIONS_RACINE:-/opt/millions}/code/outils/commun.sh"
LISTE=$R/code/serveur/reglages.tsv
SECRETS=$R/reglages/fonctions.env

repondre() { # repondre ok|erreur|encours texte
	printf '%s\n%s\n' "$1" "$2" >"$R/reponses/.neuf"
	chgrp 1000 "$R/reponses/.neuf"
	chmod 640 "$R/reponses/.neuf"
	mv "$R/reponses/.neuf" "$R/reponses/$ID.reponse"
}
champ() { awk -F '\t' -v n="$1" -v c="$2" '$1 == n { print $c; exit }' "$LISTE"; }
service() { docker compose config --services | grep -qxF -- "$1"; }
ligne() { printf '%s' "$contenu" | sed -n "$1p"; }
# Dans le .env, un signe inattendu ($, #, espace) doit rester tel quel : entre apostrophes.
garni() { if printf '%s' "$1" | grep -q '[^A-Za-z0-9_@%+=:,./-]'; then printf "'%s'" "$1"; else printf '%s' "$1"; fi; }
appliquer() { docker compose up -d --wait --wait-timeout 180 >"$R/journaux/reglages.log" 2>&1; }

regler_tout() {
	n=$(printf '%s\n' "$contenu" | wc -l)
	i=2 noms=''
	while [ "$i" -le "$n" ]; do
		nom=$(ligne $i)
		val=$(ligne $((i + 1)))
		forme=$(champ "$nom" 3)
		[ -n "$forme" ] || { repondre erreur "réglage inconnu : $(printf '%s' "$nom" | tr -cd 'A-Z0-9_' | head -c 60)"; return; }
		printf '%s\n' "$val" | grep -Eqx -- "$forme" || { repondre erreur "$(champ "$nom" 5) : cette valeur n'est pas acceptée. Rien n'a changé."; return; }
		noms="$noms $nom"
		i=$((i + 2))
	done
	[ -n "$noms" ] || { repondre erreur "rien à régler"; return; }
	cp -p .env .env.avant-reglage
	i=2
	while [ "$i" -le "$n" ]; do
		(regler "$(ligne $i)" "$(garni "$(ligne $((i + 1)))")") || { mv .env.avant-reglage .env; repondre erreur "réglage non écrit, rien n'a changé. Disque plein ?"; return; }
		i=$((i + 2))
	done
	repondre encours "écrit, les services concernés redémarrent"
	if appliquer; then
		rm -f .env.avant-reglage
		repondre ok "en place"
	else
		mv .env.avant-reglage .env
		appliquer || true
		repondre erreur "un service refuse de démarrer avec ce réglage : l'ancien est revenu"
	fi
}
secret() { # une clé pour les fonctions : elle n'est lisible que par elles et par root
	nom=$(ligne 2)
	printf '%s\n' "$nom" | grep -Eqx '[A-Z][A-Z0-9_]{1,60}' && ! printf '%s\n' "$nom" | grep -Eq '^(SUPABASE_|JWT_|VERIFY_JWT$|PATH$|HOME$|DENO_|LD_)' || { repondre erreur "ce nom n'est pas possible : en majuscules, et pas un nom déjà pris par Supabase"; return; }
	(umask 077 && touch "$SECRETS" && grep -v "^$nom=" "$SECRETS" >"$SECRETS.neuf" || true)
	if [ "$1" = poser ]; then
		val=$(ligne 3)
		[ -n "$val" ] && ! printf '%s' "$val" | grep -q "['\\\\]" || { rm -f "$SECRETS.neuf"; repondre erreur "valeur vide, ou avec une apostrophe ou une barre oblique inversée"; return; }
		printf "%s='%s'\n" "$nom" "$val" >>"$SECRETS.neuf"
	fi
	mv "$SECRETS.neuf" "$SECRETS"
	if appliquer; then repondre ok "en place"; else repondre erreur "les fonctions ne redémarrent pas : millions journaux functions"; fi
}

traiter() {
	case "$(ligne 1)" in
		journaux)
			s=$(ligne 2)
			service "$s" || { repondre erreur "service inconnu"; return; }
			repondre ok "$(timeout 20 docker compose logs --no-color --no-log-prefix --tail 200 "$s" 2>&1 | tail -c 60000)"
			;;
		redemarrer)
			s=$(ligne 2)
			service "$s" || { repondre erreur "service inconnu"; return; }
			repondre encours "$s redémarre"
			if docker compose restart "$s" >/dev/null 2>&1 && appliquer; then repondre ok "$s est reparti"; else repondre erreur "$s ne repart pas : millions journaux $s"; fi
			;;
		reglages)
			# Un secret ne sort jamais d'ici : on dit seulement s'il est rempli.
			repondre ok "$(while IFS="$(printf '\t')" read -r nom genre _; do
				v=$(valeur "$nom")
				if [ "$genre" = secret ]; then
					[ -z "$v" ] || v=1
				fi
				printf '%s=%s\n' "$nom" "$v"
			done <"$LISTE"
			[ ! -f "$SECRETS" ] || sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/secret:\1/p' "$SECRETS")"
			;;
		regler) regler_tout ;;
		secret) secret poser ;;
		oublier) secret oublier ;;
		*) repondre erreur "demande inconnue" ;;
	esac
}

find "$R/reponses" -name '*.reponse' -mmin +30 -delete 2>/dev/null || true
for f in "$R"/demandes/*.demande; do
	ID=$(basename "$f" .demande)
	contenu=''
	# Jamais à travers un lien : il mènerait la lecture, faite par root, ailleurs.
	if [ -f "$f" ] && [ ! -L "$f" ]; then contenu=$(dd if="$f" iflag=nofollow,nonblock bs=65536 count=1 2>/dev/null | tr -d '\r\000') || contenu=''; fi
	rm -rf -- "$f"
	printf '%s\n' "$ID" | grep -Eqx '[a-f0-9]{24}' || continue
	(traiter) || repondre erreur "la demande a échoué, rien n'est sûr : regardez « millions »"
done
