import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initAppearance } from './appearance-dom';
import './styles.css';

// Tema e densità salvati sul dispositivo si applicano prima del primo render.
initAppearance();

// Errori non gestiti: riga in console e, se il server lo accetta, un invio a /api/client-error.
function report(message: string, where: string, stack?: string) {
  try {
    void fetch('/api/client-error', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.slice(0, 500), where, stack: (stack || '').slice(0, 2000) })
    }).catch(() => {});
  } catch { /* ignore */ }
}
window.addEventListener('error', (e) => report(e.message || 'Errore', `${e.filename || ''}:${e.lineno || 0}`, e.error?.stack));
window.addEventListener('unhandledrejection', (e) => report(String((e.reason && e.reason.message) || e.reason || 'Promise rifiutata'), 'unhandledrejection', e.reason?.stack));

// PWA: service worker solo in produzione HTTPS (mai in dev/demo locale).
// Nuova versione: si attiva subito (skipWaiting nel SW) e la pagina si
// ricarica una sola volta, così non restano gusci vecchi in giro.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.location.protocol === 'https:') {
  window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return; // prima installazione: niente ricarica
      reloading = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('/sw.js')
      .then((reg) => { reg.update().catch(() => {}); })
      .catch(() => {});
  });
}


// Rete di sicurezza UI: un errore di rendering mostra un messaggio italiano
// con ricarica invece di una pagina bianca; l'errore viene anche segnalato.
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { report(error.message || 'Errore di rendering', 'ErrorBoundary', error.stack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main style={{ maxWidth: 480, margin: '12vh auto', padding: '0 20px', textAlign: 'center' }}>
        <h1>Qualcosa è andato storto</h1>
        <p>Errore imprevisto. I dati salvati sono al sicuro: ricarica la pagina.</p>
        <button className="btn primary" type="button" onClick={() => window.location.reload()}>Ricarica la pagina</button>
      </main>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
