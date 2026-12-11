import { LIMITS, attachmentError, mediaType, normalizedVisit, storedBytes } from './domain.js';
let databasePromise;

// Settle transactions on complete/abort: request errors bubble before rollback
// finishes and before transaction.error contains the failure's cause.

function openDatabase() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('Браузер не поддерживает IndexedDB.')); return; }
      const request = indexedDB.open('memory-map', 2);
      let blocked = false;
      request.onupgradeneeded = () => {
        const database = request.result;
        for (const name of ['places', 'visits', 'people']) {
          if (!database.objectStoreNames.contains(name)) database.createObjectStore(name, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('attachments')) {
          const files = database.createObjectStore('attachments', { keyPath: 'id' });
          files.createIndex('visitId', 'visitId');
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) { database.close(); return; }
        database.onversionchange = () => { database.close(); databasePromise = undefined; };
        resolve(database);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        const error = new Error('Хранилище занято другой вкладкой.');
        error.name = 'BlockedError';
        reject(error);
      };
    }).catch((error) => { databasePromise = undefined; throw error; });
  }
  return databasePromise;
}
export async function readMemories() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['places', 'visits', 'people'], 'readonly');
    const requests = Object.fromEntries(['places', 'visits', 'people'].map((name) => [name, transaction.objectStore(name).getAll()]));
    transaction.oncomplete = () => resolve({ places: requests.places.result, visits: requests.visits.result.map(normalizedVisit), people: requests.people.result });
    transaction.onabort = () => reject(transaction.error || new Error('Чтение прервано.'));
  });
}
export async function savePerson(person) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('people', 'readwrite');
    let validationError;
    const store = transaction.objectStore('people');
    const existing = store.getAll();
    existing.onsuccess = () => {
      if (existing.result.some((item) => item.name.toLocaleLowerCase('ru') === person.name.toLocaleLowerCase('ru'))) {
        validationError = new Error('Такое имя уже есть. Выберите человека из списка или уточните имя.');
        validationError.name = 'ValidationError';
        transaction.abort();
      } else store.add(person);
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(validationError || transaction.error || new Error('Запись прервана.'));
  });
}
export async function saveMemory(newPlace, visit, files = []) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['places', 'visits', 'attachments'], 'readwrite');
    let validationError;
    const records = transaction.objectStore('visits');
    const existing = records.getAll();
    existing.onsuccess = () => {
      if (storedBytes(existing.result) + files.reduce((sum, file) => sum + file.size, 0) > LIMITS.totalBytes) {
        validationError = new Error('Превышен общий лимит вложений 500 МБ. Выбранные файлы остаются в форме.');
        validationError.name = 'AppLimitError';
        transaction.abort();
        return;
      }
      if (newPlace) transaction.objectStore('places').add(newPlace);
      records.add(visit);
      files.forEach((file) => transaction.objectStore('attachments').add({ id: file.id, visitId: visit.id, blob: file.file }));
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(validationError || transaction.error || new Error('Запись прервана.'));
  });
}

function validationFailure(message) {
  const error = new Error(message);
  error.name = 'ValidationError';
  return error;
}

function changeMemory(database, change) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['places', 'visits', 'attachments'], 'readwrite');
    let failure;
    let removedPlaceId = null;
    // Keep synchronous request failures too (for example DataCloneError), but
    // expose them only once abort has rolled back every store.
    const guard = (callback) => (...args) => {
      try { callback(...args); }
      catch (error) { failure = error; transaction.abort(); }
    };
    transaction.oncomplete = () => resolve({ removedPlaceId });
    transaction.onabort = () => reject(failure || transaction.error || new Error('Изменение прервано.'));
    guard(() => change(transaction, (id) => { removedPlaceId = id; }, guard))();
  });
}

export async function updateMemory(newPlace, visit, files = []) {
  const database = await openDatabase();
  return changeMemory(database, (transaction, removed, guard) => {
    const records = transaction.objectStore('visits');
    const places = transaction.objectStore('places');
    const attachments = transaction.objectStore('attachments');
    const existing = records.getAll();
    existing.onsuccess = guard(() => {
      const previous = existing.result.find((item) => item.id === visit?.id);
      if (!previous) throw validationFailure('Посещение не найдено. Обновите список воспоминаний.');
      const updated = normalizedVisit(visit);
      if (!Array.isArray(updated.media) || !Array.isArray(files)) throw validationFailure('Не удалось прочитать итоговый список вложений. Откройте редактирование еще раз.');
      const ids = new Set(files.map((file) => file.id));
      const metadataIds = new Set(updated.media.map((file) => file.id));
      if (ids.size !== files.length || metadataIds.size !== updated.media.length || ids.size !== metadataIds.size ||
          files.some((file) => !file.id || !mediaType(file) || !(file.file instanceof Blob) || file.size !== file.file.size ||
            !updated.media.some((item) => item.id === file.id && item.size === file.size && item.name === file.name && item.type === file.type))) {
        throw validationFailure('Список файлов не совпадает с вложениями посещения. Откройте редактирование еще раз.');
      }
      const limit = attachmentError(files, storedBytes(existing.result.filter((item) => item.id !== previous.id)));
      if (limit) {
        const error = new Error(limit);
        error.name = 'AppLimitError';
        throw error;
      }
      if (!updated.placeId || (newPlace && newPlace.id !== updated.placeId)) throw validationFailure('Выберите место посещения еще раз.');
      if (Object.hasOwn(previous, 'createdAt')) updated.createdAt = previous.createdAt;
      else delete updated.createdAt;

      const oldKeys = attachments.index('visitId').getAllKeys(previous.id);
      const target = places.get(updated.placeId);
      let pending = files.length + 2;
      const ready = guard(() => {
        if (--pending) return;
        if (newPlace) places.add(newPlace);
        records.put(updated);
        for (const key of oldKeys.result) if (!ids.has(key)) attachments.delete(key);
        for (const file of files) attachments.put({ id: file.id, visitId: previous.id, blob: file.file });
        if (previous.placeId !== updated.placeId && !existing.result.some((item) => item.id !== previous.id && item.placeId === previous.placeId)) {
          places.delete(previous.placeId);
          removed(previous.placeId);
        }
      });
      oldKeys.onsuccess = ready;
      target.onsuccess = guard(() => {
        if (!newPlace && !target.result) throw validationFailure('Выбранное место больше недоступно. Обновите список воспоминаний.');
        ready();
      });
      // put must never transfer another visit's attachment to this visit.
      for (const file of files) {
        const owner = attachments.get(file.id);
        owner.onsuccess = guard(() => {
          if (owner.result && owner.result.visitId !== previous.id) throw validationFailure('Один из файлов принадлежит другому посещению. Добавьте его заново.');
          ready();
        });
      }
    });
  });
}

export async function deleteMemory(visitId) {
  const database = await openDatabase();
  return changeMemory(database, (transaction, removed, guard) => {
    const records = transaction.objectStore('visits');
    const existing = records.getAll();
    existing.onsuccess = guard(() => {
      const previous = existing.result.find((item) => item.id === visitId);
      // An already absent visit is an idempotent no-op, including on retry.
      if (!previous) return;
      const attachments = transaction.objectStore('attachments');
      const keys = attachments.index('visitId').getAllKeys(previous.id);
      keys.onsuccess = guard(() => {
        for (const key of keys.result) attachments.delete(key);
        records.delete(previous.id);
        if (!existing.result.some((item) => item.id !== previous.id && item.placeId === previous.placeId)) {
          transaction.objectStore('places').delete(previous.placeId);
          removed(previous.placeId);
        }
      });
    });
  });
}

export async function readAttachments(visitId) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('attachments', 'readonly');
    const request = transaction.objectStore('attachments').index('visitId').getAll(visitId);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || new Error('Чтение файлов прервано.'));
  });
}
export function storageError(error, operation = 'save') {
  if (error?.name === 'ValidationError' || error?.name === 'AppLimitError') return error.message;
  const retained = operation === 'save' ? ' Введенные данные и выбранные файлы остаются в форме. Повторите сохранение.' : ' Повторите загрузку.';
  if (error?.name === 'QuotaExceededError') return 'В браузере недостаточно места. Освободите место, не удаляя данные этого сайта.' + retained;
  if (error?.name === 'BlockedError') return 'Закройте другие вкладки приложения, которые удерживают хранилище.' + retained;
  if (error?.name === 'SecurityError' || !window.indexedDB) return 'Браузер не разрешает хранение данных для этого сайта. Проверьте разрешения сайта.' + retained;
  return (operation === 'save' ? 'Не удалось сохранить данные в браузере.' : 'Не удалось загрузить данные из браузера.') + retained;
}
