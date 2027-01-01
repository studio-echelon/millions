// Un petit état gardé sur le disque. Toujours entier, même si le courant saute pendant l'écriture,
// et une écriture à la fois : sur un disque lent, deux enregistrements rapprochés se marchaient dessus.
import fsp from 'node:fs/promises';

export function gardien(F, contenu) {
  let file = Promise.resolve();
  return () => {
    const ecriture = file.then(async () => { await fsp.writeFile(`${F}.neuf`, JSON.stringify(contenu()), { mode: 0o600 }); await fsp.rename(`${F}.neuf`, F); });
    file = ecriture.catch(() => {}); return ecriture;
  };
}
