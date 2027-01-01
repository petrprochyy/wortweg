import { DEFAULTS } from './engine.js';

const STORES = ['words', 'progress', 'log', 'settings'];
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

const db = await new Promise((ok, no) => {
  const r = indexedDB.open('wortweg', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('words', { keyPath: 'id' });
    r.result.createObjectStore('progress', { keyPath: 'id' });
    r.result.createObjectStore('log', { keyPath: 'n', autoIncrement: true });
    r.result.createObjectStore('settings');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

// Everything inside one call is saved together or not at all.
function write(fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction(STORES, 'readwrite');
    tx.oncomplete = () => ok();
    tx.onabort = tx.onerror = () => no(tx.error);
    fn(Object.fromEntries(STORES.map((s) => [s, tx.objectStore(s)])));
  });
}

export async function load() {
  const tx = db.transaction(STORES);
  const [words, progress, log, settings, lastBackup] = await Promise.all([
    done(tx.objectStore('words').getAll()), done(tx.objectStore('progress').getAll()), done(tx.objectStore('log').getAll()),
    done(tx.objectStore('settings').get('settings')), done(tx.objectStore('settings').get('lastBackup')),
  ]);
  return { words, progress: new Map(progress.map((p) => [p.id, p])), log, settings: { ...DEFAULTS, ...settings }, lastBackup };
}

export const save = (progress, entry) => write((s) => { if (progress) s.progress.put(progress); if (entry) s.log.add(entry); });
export const saveWord = (word) => write((s) => s.words.put(word));
export const deleteWord = (id) => write((s) => { s.words.delete(id); s.progress.delete(id); });
export const saveSetting = (key, value) => write((s) => s.settings.put(value, key));
export const replaceAll = ({ words, progress, log, settings }) => write((s) => {
  STORES.forEach((k) => s[k].clear());
  words.forEach((w) => s.words.put(w));
  progress.forEach((p) => s.progress.put(p));
  log.forEach((e) => s.log.add(e));
  s.settings.put(settings, 'settings');
});
