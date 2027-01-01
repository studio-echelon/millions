#!/bin/sh
# Un visiteur en IPv6 garde sa propre adresse. Sinon, une personne qui se trompe de mot de passe freine toutes les autres.
# Sur une machine d'essai seulement, avant l'installation : sudo sh essais/ipv6.sh adresse ; après : sudo sh essais/ipv6.sh verifier
set -eu
A=2001:db8:5::1
if [ "$1" = adresse ]; then
	ip link add v6 type dummy
	ip link set v6 up
	ip -6 addr add $A/64 dev v6 nodad
	exit 0
fi
cd /opt/millions/supabase
F=$(sed -n 's/^COMPOSE_FILE=//p' .env)
case "$F" in *ipv6.yml*) ;; *) echo "RATÉ : l'installation n'a pas vu l'adresse IPv6 : $F"; exit 1 ;; esac
# --local n'écoute que 127.0.0.1 : le temps de l'essai, le port 80 s'ouvre partout.
printf 'services:\n  caddy:\n    ports: !override\n      - "80:80"\n' >/opt/millions/ouvert.yml
printf 'http://moi.localhost {\n\trespond {client_ip}\n}\n' >/opt/millions/sites/moi.caddy
COMPOSE_FILE=$F:../ouvert.yml docker compose up -d --wait caddy >/dev/null 2>&1
vu=$(curl -sS -m 10 --resolve "moi.localhost:80:[$A]" http://moi.localhost/)
api=$(curl -sS -m 10 -o /dev/null -w '%{http_code}' --resolve "api.localhost:80:[$A]" -H "apikey: $(sed -n 's/^SUPABASE_PUBLISHABLE_KEY=//p' .env)" http://api.localhost/rest/v1/rien)
rm -f /opt/millions/ouvert.yml /opt/millions/sites/moi.caddy
docker compose up -d --wait caddy >/dev/null 2>&1
[ "$vu" = $A ] || { echo "RATÉ : Millions voit « $vu » au lieu de $A"; exit 1; }
[ "$api" = 404 ] || { echo "RATÉ : en IPv6, l'API répond $api"; exit 1; }
echo "ok  un visiteur en IPv6 est vu avec sa propre adresse, et l'API lui répond"
