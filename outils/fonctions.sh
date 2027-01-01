heures_de_copie() { # quand part la copie externe
	cat >"/etc/cron.d/millions$SUITE" <<C
PATH=/usr/local/bin:/usr/bin:/bin
20 * * * * root $COMMANDE copie >>$R/journaux/copie.log 2>&1
* * * * * root $COMMANDE copie continu >>$R/journaux/copie.log 2>&1
C
	chmod 644 "/etc/cron.d/millions$SUITE"
}
# La console, donc Claude, pose et remplace les Edge Functions. « main », qui les aiguille, reste à root :
# le bit collant du dossier empêche la console d'y toucher. À lancer depuis supabase/.
fonctions_a_la_console() {
	mkdir -p volumes/functions
	chown 0:1000 volumes/functions
	chmod 1775 volumes/functions
	find volumes/functions -mindepth 1 -maxdepth 1 ! -name main -exec chown -R 1000:1000 {} +
}
