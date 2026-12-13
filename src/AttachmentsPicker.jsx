import { useEffect, useState } from 'react';
import { Button } from './components/ui/button.jsx';
import { Input } from './components/ui/input.jsx';
import { Label } from './components/ui/label.jsx';
import { attachmentError, dateLabel, formatBytes, mediaType } from './domain.js';
import { readCaptureDate } from './exif.js';

function Preview({ item }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => { const next = URL.createObjectURL(item.file); setUrl(next); return () => URL.revokeObjectURL(next); }, [item.file]);
  if (failed) return <span className="field-error media-preview-error" role="status">Не удалось показать файл. Проверьте его формат.</span>;
  return item.type.startsWith('video/') ? <video src={url || undefined} aria-label={`Предпросмотр видео: ${item.name}`} muted playsInline preload="metadata" onError={() => setFailed(true)} /> : <img src={url || undefined} alt={`Предпросмотр: ${item.name}`} onError={() => setFailed(true)} />;
}
export default function AttachmentsPicker({ draft, usedBytes, onChange, onBusy }) {
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  async function add(event) {
    const input = event.currentTarget;
    const files = Array.from(input.files || []);
    if (!files.length) return;
    const candidates = files.map((file) => ({ id: crypto.randomUUID(), file, name: file.name, size: file.size, type: mediaType(file), shotAt: null }));
    const unsupported = candidates.find((item) => !item.type);
    const validation = unsupported ? `Формат «${unsupported.name}» не поддерживается. Выберите JPEG, PNG, WebP, MP4 или WebM.` : attachmentError([...draft.attachments, ...candidates]);
    if (validation) { setError(validation); input.value = ''; return; }
    const duplicate = candidates.some((item, i) => [...draft.attachments, ...candidates.slice(0, i)].some((other) => other.name === item.name && other.size === item.size && other.file.lastModified === item.file.lastModified));
    if (duplicate) { setError('Один из выбранных файлов уже добавлен. Выберите остальные отдельно.'); input.value = ''; return; }
    setReading(true); onBusy(true); setError('');
    try {
      const prepared = await Promise.all(candidates.map(async (item) => ({ ...item, shotAt: item.type.startsWith('image/') ? await readCaptureDate(item.file) : null })));
      const attachments = [...draft.attachments, ...prepared];
      const suggestions = attachments.filter((item) => item.shotAt);
      const uniqueDates = new Set(suggestions.map((item) => `${item.shotAt.date}T${item.shotAt.time}`));
      const patch = { attachments };
      if (uniqueDates.size > 1 && (draft.dateAutoId || (!draft.date && !draft.time))) {
        Object.assign(patch, { date: '', time: '', dateSource: 'manual', dateFile: '', dateAutoId: '', dateNeedsChoice: true });
      } else if (!draft.date && !draft.time && uniqueDates.size === 1 && !draft.dateNeedsChoice) {
        Object.assign(patch, suggestions[0].shotAt, { dateSource: 'exif', dateFile: suggestions[0].name, dateAutoId: suggestions[0].id });
      }
      onChange(patch);
    } catch { setError('Не удалось прочитать выбранные файлы. Попробуйте добавить их еще раз.'); }
    finally { input.value = ''; setReading(false); onBusy(false); }
  }
  const suggestions = draft.attachments.filter((item) => item.shotAt);
  return <fieldset className="attachment-picker">
    <legend>Фото и видео <span className="optional">Необязательно</span></legend>
    <Label htmlFor="attachments" className="visually-hidden">Добавить фото и видео</Label>
    <Input id="attachments" name="files" type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={add} aria-invalid={!!error} aria-describedby={`attachments-hint${error ? ' attachments-error' : ''}`} />
    <p className="field-hint" id="attachments-hint">До 10 фото по 15 МиБ (15 728 640 байт) и 2 видео по 50 МБ (50 000 000 байт). Занято с резервами {formatBytes(usedBytes)} из 300 МБ. Каждый новый файл резервирует полный лимит до проверки загрузки. Фото: JPEG, PNG, WebP. Видео: MP4, WebM; воспроизведение зависит от кодека и браузера.</p>
    {reading && <p role="status" className="field-hint">Читаем файлы и дату съемки…</p>}
    {error && <p className="field-error" id="attachments-error" role="alert">{error}</p>}
    {!!draft.attachments.length && <ul className="draft-media">{draft.attachments.map((item) => <li key={item.id}>
      <Preview item={item} /><div><span className="file-name">{item.name}</span><small>{formatBytes(item.size)}</small><Button variant="ghost" type="button" aria-label={`Убрать файл ${item.name}`} onClick={() => { onChange({ attachments: draft.attachments.filter((other) => other.id !== item.id), ...(draft.dateAutoId === item.id ? { date: '', time: '', dateSource: 'manual', dateFile: '', dateAutoId: '', dateNeedsChoice: true } : draft.dateFile === item.name ? { dateSource: 'manual', dateFile: '' } : {}) }); setError(''); }}>Убрать</Button></div>
    </li>)}</ul>}
    {draft.dateNeedsChoice && <p className="field-error" role="status">Нужно уточнить дату: даты фото различаются или файл-источник убран. Выберите дату съемки ниже либо введите дату и время вручную.</p>}
    {!!suggestions.length && <div className="date-suggestions"><p className="field-hint">Дата съемки из EXIF. Можно выбрать и исправить:</p>{suggestions.map((item) => <Button variant="outline" className="date-suggestion" type="button" key={item.id} onClick={() => onChange({ ...item.shotAt, dateSource: 'exif', dateFile: item.name, dateAutoId: '', dateNeedsChoice: false })}>{dateLabel(`${item.shotAt.date}T${item.shotAt.time}`)}<small>{item.name}</small></Button>)}</div>}
    {!!draft.attachments.length && !suggestions.length && <p className="field-hint">Дата съемки не найдена. Укажите дату и время вручную. Дата изменения файла не используется.</p>}
  </fieldset>;
}
