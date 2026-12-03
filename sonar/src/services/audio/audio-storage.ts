/**
 * Stockage local des fichiers audio importés (IndexedDB).
 * Remplacé à terme par le stockage S3 : seule cette interface change.
 */
export interface AudioBlobStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  delete(key: string): Promise<void>;
}

const DB_NAME = 'sonar-audio';
const STORE = 'files';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans ce navigateur.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Ouverture IndexedDB impossible.'));
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('Erreur IndexedDB.'));
        t.oncomplete = () => db.close();
      }),
  );
}

export const indexedDbAudioStore: AudioBlobStore = {
  async put(key, blob) {
    await tx('readwrite', (s) => s.put(blob, key));
  },
  async get(key) {
    const result = await tx<unknown>('readonly', (s) => s.get(key));
    return result instanceof Blob ? result : null;
  },
  async delete(key) {
    await tx('readwrite', (s) => s.delete(key));
  },
};
