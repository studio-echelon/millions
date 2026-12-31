#!/bin/sh
# Envoie les sauvegardes et les fichiers vers un autre endroit (Storage Box, autre serveur) par SSH.
#   sh /opt/millions/millions/outils/copie-externe.sh u123456@u123456.your-storagebox.de 23
# Toutes les heures, dans « sudo crontab -e » :
#   20 * * * * sh /opt/millions/millions/outils/copie-externe.sh u123456@u123456.your-storagebox.de 23 >>/var/log/millions-copie.log 2>&1
# Rien n'est effacé là-bas. Le .env (toutes les clés) part aussi : gardez cet endroit privé.
set -eu
VERS=${1:?indiquez utilisateur@serveur}
PORT=${2:-22}
cd /opt/millions
rsync -a -e "ssh -p $PORT -o BatchMode=yes" --exclude '.*' sauvegardes/ "$VERS:millions-sauvegardes/"
rsync -a -e "ssh -p $PORT -o BatchMode=yes" volumes/storage/ "$VERS:millions-fichiers/"
rsync -a -e "ssh -p $PORT -o BatchMode=yes" .env volumes/functions "$VERS:millions-reglages/"
touch sauvegardes/.copie-externe # la veille vérifie cette date
echo "Copie faite : $(date)"
