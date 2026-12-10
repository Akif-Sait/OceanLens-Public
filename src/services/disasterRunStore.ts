import type { DisasterSimulationPayload, ScientificSimulationResult } from './scientificApi';

export interface SavedDisasterRun {
  id: string;
  title: string;
  saved_at: string;
  config: DisasterSimulationPayload;
  result: ScientificSimulationResult;
}

const DATABASE_NAME = 'oceanlens-local-evidence';
const STORE_NAME = 'disaster-runs';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open local replay storage'));
  });
}

function transactionRequest<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase().then((database) => new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local replay storage failed'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => reject(transaction.error ?? new Error('Local replay transaction failed'));
  }));
}

export async function listDisasterRuns(): Promise<SavedDisasterRun[]> {
  const runs = await transactionRequest<SavedDisasterRun[]>('readonly', (store) => store.getAll());
  return runs.sort((left, right) => right.saved_at.localeCompare(left.saved_at));
}

export function saveDisasterRun(run: SavedDisasterRun): Promise<IDBValidKey> {
  return transactionRequest<IDBValidKey>('readwrite', (store) => store.put(run));
}

export function deleteDisasterRun(id: string): Promise<undefined> {
  return transactionRequest<undefined>('readwrite', (store) => store.delete(id));
}
