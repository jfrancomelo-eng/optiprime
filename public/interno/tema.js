// Aplica o tema salvo antes da primeira pintura (evita piscar claro/escuro).
try { document.documentElement.dataset.theme = localStorage.getItem('op-tema-loja') === 'light' ? 'light' : 'dark'; } catch (e) { /* padrão: escuro */ }
