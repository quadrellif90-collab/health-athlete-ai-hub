import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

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

if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
