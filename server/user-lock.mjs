import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Lock per-utente in-process: serializza le mutazioni read-modify-write dello
 * stato dello stesso utente (route, sync, cron) su questa istanza.
 * Rientrante: una route che tiene già il lock può chiamare sync/helper che lo
 * richiedono di nuovo per lo stesso utente senza deadlock.
 * Limite dichiarato: non coordina istanze diverse (serve CAS su DB, tranche futura).
 */
export function createUserLock() {
  const tails = new Map();
  const held = new AsyncLocalStorage();

  return function withUserLock(userId, fn) {
    const key = String(userId || '');
    const current = held.getStore();
    if (current && current.has(key)) return fn();
    const previous = tails.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => gate);
    tails.set(key, tail);
    return previous.then(async () => {
      const next = new Set(current || []);
      next.add(key);
      try {
        return await held.run(next, fn);
      } finally {
        release();
        if (tails.get(key) === tail) tails.delete(key);
      }
    });
  };
}
