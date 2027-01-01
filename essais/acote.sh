#!/bin/sh
# Un serveur qui fait déjà tourner un site : Millions s'installe à côté, et le site ne s'arrête pas une seconde.
# Sur une machine d'essai seulement : sudo sh essais/acote.sh machine|docker
# « machine » : nginx est posé sur le serveur. « docker » : nginx tourne dans un conteneur.
set -eu
MODE=$1
ICI=$(cd "$(dirname "$0")/.." && pwd)
D=essai.test
NODE=$(command -v node)
rate() { echo "RATÉ : $*"; exit 1; }
echo "127.0.0.1 $D api.$D console.$D studio.$D" >>/etc/hosts

# Le site d'avant : nginx en HTTPS, et un logiciel qui tient déjà le port de PostgreSQL.
T=/opt/site-avant
mkdir -p $T/pages $T/conf
echo 'le site d origine' >$T/pages/index.html
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout $T/conf/cle.pem -out $T/conf/cert.pem -subj "/CN=$D" -addext "subjectAltName=DNS:$D,DNS:*.$D" 2>/dev/null
cp $T/conf/cert.pem /usr/local/share/ca-certificates/essai.crt && update-ca-certificates >/dev/null 2>&1
python3 -m http.server 5432 --bind 127.0.0.1 --directory $T/pages >/dev/null 2>&1 &
# 127.0.0.1 et pas toutes les adresses : certaines machines de GitHub occupent 127.0.0.2:443.
if [ "$MODE" = docker ]; then
	ECOUTE=443 CONF=$T/conf PAGES=/pages CERT=/etc/nginx/conf.d
else
	apt-get install -qq -y nginx >/dev/null 2>&1
	rm -f /etc/nginx/sites-enabled/default
	ECOUTE=127.0.0.1:443 CONF=/etc/nginx/conf.d PAGES=$T/pages CERT=$T/conf
fi
cat >$CONF/avant.conf <<C
server { listen ${ECOUTE%443}80; server_name $D; return 301 https://\$host\$request_uri; }
server { listen $ECOUTE ssl; server_name $D; ssl_certificate $CERT/cert.pem; ssl_certificate_key $CERT/cle.pem; root $PAGES; }
C
if [ "$MODE" = docker ]; then
	docker network create web >/dev/null
	docker run -d --name site-avant --network web -p 127.0.0.1:80:80 -p 127.0.0.1:443:443 -v $T/conf:/etc/nginx/conf.d -v $T/pages:/pages:ro nginx:alpine >/dev/null
	recharge() { docker exec site-avant nginx -t 2>/dev/null && docker exec site-avant nginx -s reload 2>/dev/null; }
	sleep 3
else
	recharge() { nginx -t 2>/dev/null && systemctl reload nginx; }
	systemctl restart nginx
fi
curl -fsS "https://$D/" | grep -q origine || rate "le site d'avant ne marche pas, l'essai ne vaut rien"
(while [ ! -e $T/fin ]; do if curl -fsS -m 5 "https://$D/" 2>/dev/null | grep -q origine; then echo ok; else echo coupure; fi; sleep 0.2; done >$T/suivi) &
echo "ok  un site tourne déjà ici ($MODE)"

if r=$(sh "$ICI/installer.sh" --domaine $D --discret 2>&1); then rate "installé par-dessus le site"; fi
echo "$r" | grep -q -- --a-cote || rate "le refus n'explique pas --a-cote : $r"
[ ! -e /opt/millions ] || rate "le refus a laissé des traces"
echo "ok  sans --a-cote, refus clair et rien de touché"

sh "$ICI/installer.sh" --a-cote --domaine $D --discret >$T/installation 2>&1 || { tail -n 30 $T/installation; rate "installation"; }
sed -n '/^C.est prêt/,$p' $T/installation
ouverts=$(ss -ltnpH | grep docker-proxy | awk '{ print $4 }' | grep -vE '^(127\.0\.0\.1|172\.17\.0\.1):' || true)
[ -z "$ouverts" ] || rate "ports ouverts sur Internet : $ouverts"
echo "ok  rien de neuf n'est ouvert sur Internet"

# Ce que ferait certbot : les mêmes noms, en HTTPS.
sed "s|listen 80;|listen $ECOUTE ssl; ssl_certificate $CERT/cert.pem; ssl_certificate_key $CERT/cle.pem;|; /listen \[::\]:80;/d" /opt/millions/reglages/facade.conf >$CONF/millions.conf
recharge || { nginx -t || docker exec site-avant nginx -t; rate "facade.conf est refusé par nginx"; }
sleep 2
millions || rate "millions n'est pas content"
export NODE_EXTRA_CA_CERTS=$T/conf/cert.pem
"$NODE" "$ICI/essais/acote.mjs"
millions regler MILLIONS_TRANSFERT_SSL disable # la base d'où l'on transfère, dans l'essai, n'a pas de certificat
"$NODE" "$ICI/essais/complet.mjs"
# Aucun visiteur ne doit passer par docker-proxy : il garde ses fichiers ouverts, puis s'arrête pour de bon à 65 536.
p=$(pgrep -f 'docker-proxy.*-container-port 80( |$)' | head -n 1)
[ -n "$p" ] && [ "$MODE" = machine ] && { [ "$(find "/proc/$p/fd" -type l | wc -l)" -lt 15 ] || rate "les visiteurs passent par docker-proxy"; echo "ok  les visiteurs ne passent pas par docker-proxy"; }

touch $T/fin
sleep 1
n=$(wc -l <$T/suivi)
c=$(grep -c coupure $T/suivi || true)
echo "Le site d'avant : $n visites pendant tout l'essai, $c ratée(s)"
[ "$n" -gt 300 ] && [ "$c" = 0 ] || rate "le site d'avant a été gêné"
echo "Le site et Millions vivent ensemble ($MODE)."
