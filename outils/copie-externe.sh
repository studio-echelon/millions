#!/bin/sh
# Envoie les sauvegardes et les fichiers vers un autre endroit (Storage Box, autre serveur) par SSH.
#   sh /opt/hosta/hosta/outils/copie-externe.sh u123456@u123456.your-storagebox.de 23
# Chaque nuit à 4 h, dans « sudo crontab -e » :
#   0 4 * * * sh /opt/hosta/hosta/outils/copie-externe.sh u123456@u123456.your-storagebox.de 23 >>/var/log/hosta-copie.log 2>&1
# Rien n'est effacé là-bas. Le .env (toutes les clés) part aussi : gardez cet endroit privé.
set -eu
VERS=${1:?indiquez utilisateur@serveur}
PORT=${2:-22}
cd /opt/hosta
rsync -a -e "ssh -p $PORT -o BatchMode=yes" --exclude '.*' sauvegardes/ "$VERS:hosta-sauvegardes/"
rsync -a -e "ssh -p $PORT -o BatchMode=yes" volumes/storage/ "$VERS:hosta-fichiers/"
rsync -a -e "ssh -p $PORT -o BatchMode=yes" .env volumes/functions "$VERS:hosta-reglages/"
echo "Copie faite : $(date)"
