export const MB = 1024 * 1024;
export const LIMITS = { photos: 10, photoBytes: 15 * MB, videos: 2, videoBytes: 100 * MB, totalBytes: 500 * MB };
export const PERSON_COLORS = ['#B9A0FF', '#F59BD2', '#88C8FF', '#F5D982', '#FFAD98', '#ABDFB5'];
export const newDraft = () => ({ placeId: '', point: null, name: '', date: '', time: '', title: '', note: '', personIds: [], attachments: [], dateSource: 'manual', dateFile: '' });
export const chronological = (a, b) => a.localDateTime.localeCompare(b.localDateTime) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
export const normalizedVisit = (visit) => ({ ...visit, personIds: visit.personIds || [], media: visit.media || [], dateSource: visit.dateSource || 'manual' });
export function localMinute(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return { date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
}
export function validateDraft(draft) {
  const errors = {};
  if (!draft.placeId) {
    if (!draft.point) errors.point = 'Выберите точку на карте или существующее место из списка.';
    if (!draft.name.trim()) errors.name = 'Укажите название нового места.';
  }
  if (!draft.date) errors.date = 'Укажите дату посещения.';
  if (!draft.time) errors.time = 'Укажите время посещения.';
  const now = localMinute();
  if (draft.date > now.date) errors.date = 'Дата посещения не может быть в будущем. Выберите сегодня или более ранний день.';
  else if (draft.date === now.date && draft.time > now.time) errors.time = 'Время посещения не может быть в будущем. Укажите время не позже текущей минуты.';
  return errors;
}
export function dateLabel(value) {
  const [date, time] = value.split('T');
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}, ${time}`;
}
export const coordinates = (point) => `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
export const formatBytes = (bytes) => bytes >= MB ? `${(bytes / MB).toFixed(1)} МБ` : `${Math.ceil(bytes / 1024)} КБ`;
export const storedBytes = (visits) => visits.reduce((sum, visit) => sum + (visit.media || []).reduce((n, file) => n + file.size, 0), 0);
export function mediaType(file) {
  if (['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'].includes(file.type)) return file.type;
  return '';
}
export function attachmentError(files, usedBytes = 0) {
  const photos = files.filter((item) => item.type.startsWith('image/'));
  const videos = files.filter((item) => item.type.startsWith('video/'));
  if (photos.length > LIMITS.photos) return 'Можно добавить до 10 фотографий на воспоминание.';
  if (videos.length > LIMITS.videos) return 'Можно добавить до 2 видео на воспоминание.';
  for (const item of files) {
    if (!item.type || !item.file?.size) return `Не удалось прочитать файл «${item.name}».`;
    if (item.size > (item.type.startsWith('video/') ? LIMITS.videoBytes : LIMITS.photoBytes)) return `Файл «${item.name}» превышает лимит ${item.type.startsWith('video/') ? '100' : '15'} МБ.`;
  }
  if (usedBytes + files.reduce((sum, item) => sum + item.size, 0) > LIMITS.totalBytes) return 'Превышен общий лимит вложений 500 МБ. Выбранные файлы не сохранены.';
  return '';
}
