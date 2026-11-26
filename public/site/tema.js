// Aplica o tema salvo antes da primeira pintura.
try { document.documentElement.dataset.theme = localStorage.getItem('op-tema-site') === 'light' ? 'light' : 'dark'; } catch (e) { /* padrão: escuro */ }
