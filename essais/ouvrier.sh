#!/bin/sh
# Ce que la console peut demander au serveur, et surtout ce qu'elle ne peut pas. Sans Docker : une doublure le remplace.
# sudo sh essais/ouvrier.sh
# shellcheck disable=SC2016 # les $ et les ` des essais doivent rester du texte
set -eu
ICI=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/supabase" "$T/demandes" "$T/reponses" "$T/reglages" "$T/journaux" "$T/code"
cp -r "$ICI/outils" "$ICI/serveur" "$T/code/"
cat >"$T/bin/docker" <<'D'
#!/bin/sh
echo "$*" >>"$SUIVI"
case "$*" in
	*"config --services"*) printf 'db\nauth\nfunctions\n' ;;
	*logs*) echo "une ligne du journal" ;;
	*up*) ! grep -q '^SMTP_HOST=refuse.exemple.fr' .env ;; # ce service-là ne démarre jamais avec ce réglage
esac
D
chmod 755 "$T/bin/docker"
export PATH="$T/bin:$PATH" MILLIONS_RACINE="$T" SUIVI="$T/suivi"
: >"$SUIVI"
cat >"$T/supabase/.env" <<'E'
POSTGRES_PASSWORD=mot-de-passe-de-la-base
SITE_URL=https://avant.fr
SMTP_HOST=smtp.avant.fr
SMTP_PASS=secret-avant
JWT_EXPIRY=3600
E
n=0
demande() { # demande ligne... : pose la demande, lance l'ouvrier, montre la réponse
	n=$((n + 1))
	id=$(printf '%024x' $n)
	printf '%s\n' "$@" >"$T/demandes/$id.demande"
	sh "$T/code/outils/ouvrier.sh" || { echo "RATÉ : l'ouvrier s'est arrêté sur : $1"; exit 1; }
	rep=$(cat "$T/reponses/$id.reponse" 2>/dev/null || echo 'aucune réponse')
	[ ! -e "$T/demandes/$id.demande" ] || { echo "RATÉ : la demande est restée : $1"; exit 1; }
}
verifie() { # verifie nom debut-attendu
	case "$rep" in "$2"*) echo "ok  $1" ;; *) echo "RATÉ : $1. Réponse : $rep"; exit 1 ;; esac
}
env_a() { sed -n "s/^$1=//p" "$T/supabase/.env"; }
egal() { [ "$2" = "$3" ] && echo "ok  $1" || { echo "RATÉ : $1. Attendu « $3 », trouvé « $2 »"; exit 1; }; }

demande reglages
verifie "lire les réglages" ok
case "$rep" in *secret-avant* | *mot-de-passe-de-la-base*) echo "RATÉ : un secret est sorti"; exit 1 ;; esac
printf '%s\n' "$rep" | grep -qx 'SMTP_PASS=1' && printf '%s\n' "$rep" | grep -qx 'SITE_URL=https://avant.fr' || { echo "RATÉ : $rep"; exit 1; }
echo "ok  un secret rempli se dit, sans sortir"

demande regler SITE_URL https://neuf.fr SMTP_PASS 'p$a #b "c" &d'
verifie "changer deux réglages" ok
egal "l'adresse est écrite" "$(env_a SITE_URL)" https://neuf.fr
egal "un mot de passe avec des signes reste entier" "$(env_a SMTP_PASS)" "'p\$a #b \"c\" &d'"
egal "le reste n'a pas bougé" "$(env_a POSTGRES_PASSWORD)" mot-de-passe-de-la-base

copie=$(cat "$T/supabase/.env")
for v in 'POSTGRES_PASSWORD x' 'SITE_URL javascript:alert(1)' 'SITE_URL https://a.fr$(touch${IFS}/tmp/non)' 'SITE_URL https://a.fr`id`' 'JWT_EXPIRY 1;reboot' 'MILLIONS_MCP_ECRITURE 2' 'COMPOSE_FILE /tmp/x.yml' 'SITE_URL.* x' '.* x'; do
	demande regler "${v%% *}" "${v#* }"
	verifie "refusé : $v" erreur
done
demande regler SITE_URL https://bon.fr POSTGRES_PASSWORD x
verifie "une bonne valeur avec une mauvaise : rien ne passe" erreur
demande regler SMTP_PASS "a'b"
verifie "apostrophe refusée" erreur
demande regler
verifie "demande vide" erreur
egal "aucun refus n'a changé le fichier" "$(cat "$T/supabase/.env")" "$copie"

demande regler SMTP_HOST refuse.exemple.fr
verifie "un service refuse de démarrer : on le dit" erreur
egal "et l'ancien réglage est revenu" "$(cat "$T/supabase/.env")" "$copie"

demande journaux auth
verifie "lire un journal" ok
for s in 'auth; id' '--help' '' '../x' 'db auth'; do
	demande journaux "$s"
	verifie "service refusé : « $s »" erreur
	demande redemarrer "$s"
	verifie "redémarrage refusé : « $s »" erreur
done
demande redemarrer functions
verifie "redémarrer" ok
grep -qx 'compose restart functions' "$SUIVI" || { echo "RATÉ : rien n'a redémarré"; exit 1; }
demande rm -rf /
verifie "demande inconnue" erreur
# Revenir en arrière et gérer les projets : des mots comptés, jamais du texte libre.
for t in '$(touch /tmp/non)' '@1; id' '-1' '1 2' '' 12; do
	demande revenir "$t"
	verifie "moment refusé : « $t »" erreur
done
for p in '../principal' 'a;id' '$(id)' 'Majuscule' '-oui' 'un deux' ''; do
	demande projet creer "$p"
	verifie "nom de projet refusé : « $p »" erreur
	demande projet creer bon "${p:-;}"
	verifie "projet à copier refusé : « ${p:-;} »" erreur
done
for d in 'exemple.fr;id' '--projet' 'a b.fr' '$(id).fr' '../x'; do
	demande projet creer bon '' 0 "$d"
	verifie "domaine refusé : « $d »" erreur
done
demande projet effacer bon
verifie "geste inconnu sur un projet" erreur

demande secret RESEND_API_KEY 're_$1 #x'
verifie "une clé pour les fonctions" ok
egal "elle est écrite telle quelle" "$(cat "$T/reglages/fonctions.env")" "RESEND_API_KEY='re_\$1 #x'"
for c in SUPABASE_URL JWT_SECRET PATH LD_PRELOAD DENO_DIR minuscule 'A=B' ''; do
	demande secret "$c" x
	verifie "nom de clé refusé : « $c »" erreur
done
demande reglages
printf '%s\n' "$rep" | grep -qx 'secret:RESEND_API_KEY' || { echo "RATÉ : la clé n'est pas listée"; exit 1; }
case "$rep" in *re_*) echo "RATÉ : la clé est sortie"; exit 1 ;; esac
demande oublier RESEND_API_KEY
verifie "retirer la clé" ok
egal "il n'en reste rien" "$(cat "$T/reglages/fonctions.env")" ''

# Disque plein : une copie coupée au milieu ne doit jamais prendre la place du fichier qui porte toutes les clés.
VRAI_CP=$(command -v cp) VRAI_GREP=$(command -v grep)
printf '#!/bin/sh\n[ -e "%s/plein" ] || exec %s "$@"\nfor a; do d=$a; done\nprintf coup >"$d"\nexit 1\n' "$T" "$VRAI_CP" >"$T/bin/cp"
printf '#!/bin/sh\n[ -e "%s/plein" ] && [ "$1" = -v ] && exit 2\nexec %s "$@"\n' "$T" "$VRAI_GREP" >"$T/bin/grep"
chmod 755 "$T/bin/cp" "$T/bin/grep"
demande secret AUTRE_CLE abc
verifie "une clé avant la panne" ok
copie=$(cat "$T/supabase/.env")
cles=$(cat "$T/reglages/fonctions.env")
touch "$T/plein"
demande regler SITE_URL https://plein.fr
verifie "disque plein : le réglage est refusé" erreur
demande secret RESEND_API_KEY re_2
verifie "disque plein : la clé est refusée" erreur
demande oublier AUTRE_CLE
verifie "disque plein : rien n'est retiré non plus" erreur
rm "$T/plein" "$T/bin/cp" "$T/bin/grep"
egal "disque plein : les réglages sont entiers" "$(cat "$T/supabase/.env")" "$copie"
egal "disque plein : les clés des fonctions aussi" "$(cat "$T/reglages/fonctions.env")" "$cles"

# Un lien posé à la place d'une demande ferait lire à root un fichier choisi par un autre.
id=$(printf '%024x' 900)
printf 'journaux\nauth\n' >"$T/ailleurs"
ln -s "$T/ailleurs" "$T/demandes/$id.demande"
mkdir "$T/demandes/$(printf '%024x' 901).demande"
printf 'journaux\nauth\n' >"$T/demandes/pas-un-numero.demande"
printf 'journaux\nauth\n' >"$T/demandes/$(printf '%024x' 902) ; touch x.demande"
sh "$T/code/outils/ouvrier.sh"
[ -f "$T/ailleurs" ] || { echo "RATÉ : le fichier derrière le lien a été effacé"; exit 1; }
if [ -L "$T/demandes/$id.demande" ] || [ -n "$(ls -A "$T/demandes")" ]; then echo "RATÉ : il reste des demandes"; exit 1; fi
case "$(cat "$T/reponses/$id.reponse")" in erreur*) echo "ok  un lien n'est pas suivi" ;; *) [ -n "${SANS_LIEN:-}" ] || { echo "RATÉ : le lien a été suivi"; exit 1; } ;; esac
[ "$(find "$T/reponses" -name '*pas-un*' | wc -l)" = 0 ] || { echo "RATÉ : un nom libre a eu une réponse"; exit 1; }
[ ! -e /tmp/non ] || { echo "RATÉ : du texte a été exécuté"; exit 1; }
if [ "$(id -u)" = 0 ]; then egal "les réponses sont à root, lisibles par la console seulement" "$(stat -c '%u:%g %a' "$T/reponses/$id.reponse")" '0:1000 640'; fi
echo "L'ouvrier fait ce qu'on lui permet, et rien d'autre."
