// Chargé avant tout le reste, pour que la page n'éclaire pas la pièce avant de devenir sombre.
{ const t = localStorage.getItem('theme'); document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme:dark)').matches ? 'sombre' : 'clair'); }
