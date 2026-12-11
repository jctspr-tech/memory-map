import { useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button.jsx';
import { readAttachments } from './storage.js';

export default function MediaGallery({ visit }) {
  const [expanded, setExpanded] = useState(false);
  const [files, setFiles] = useState(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(null);
  const [mediaError, setMediaError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dialog = useRef(null);
  const opener = useRef(null);
  const media = visit.media || [];
  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    const urls = [];
    setError(''); setFiles(null);
    readAttachments(visit.id).then((records) => {
      if (cancelled) return;
      const next = media.map((item) => {
        const record = records.find((file) => file.id === item.id);
        const url = record?.blob ? URL.createObjectURL(record.blob) : null;
        if (url) urls.push(url);
        return { ...item, url };
      });
      setFiles(next);
    }).catch(() => { if (!cancelled) setError('Не удалось открыть вложения. Попробуйте еще раз.'); });
    return () => { cancelled = true; urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [expanded, visit.id, attempt]);
  if (!media.length) return null;
  function open(item, event) { opener.current = event.currentTarget; setMediaError(false); setActive(item); dialog.current.showModal(); }
  function close() { dialog.current.close(); }
  return <div className="media-gallery">
    <Button variant="outline" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Скрыть вложения' : `Открыть вложения (${media.length})`}</Button>
    {expanded && <>
      {error ? <p className="field-error" role="alert">{error} <Button variant="outline" type="button" onClick={() => setAttempt(attempt + 1)}>Повторить</Button></p> : !files ? <p className="field-hint" role="status">Открываем файлы…</p> : <ul className="media-grid">{files.map((item) => <li key={item.id}>
        {item.url ? <button type="button" className="media-thumb" aria-label={`Открыть ${item.name}`} onClick={(event) => open(item, event)}>{item.type.startsWith('video/') ? <video src={item.url} muted playsInline preload="metadata" aria-label={`Видео: ${item.name}`} /> : <img src={item.url} alt={item.name} loading="lazy" />}<span>{item.type.startsWith('video/') ? '▶ Видео · ' : ''}{item.name}</span></button> : <p className="field-error">Файл «{item.name}» недоступен в хранилище этого браузера.</p>}
      </li>)}</ul>}
    </>}
    <dialog ref={dialog} className="media-dialog" onClose={() => { setActive(null); opener.current?.focus(); }} onCancel={() => setActive(null)} aria-label={active?.name || 'Просмотр вложения'}>
      <header><h2>{active?.name}</h2><Button variant="outline" type="button" onClick={close} autoFocus>Закрыть</Button></header>
      {active && (mediaError ? <p role="alert">Браузер не смог открыть этот файл. Для видео поддержка зависит от кодека. Попробуйте другой файл MP4 или WebM.</p> : active.type.startsWith('video/') ? <video key={active.id} src={active.url} controls playsInline preload="metadata" aria-label={active.name} onError={() => setMediaError(true)} /> : <img src={active.url} alt={active.name} onError={() => setMediaError(true)} />)}
    </dialog>
  </div>;
}
