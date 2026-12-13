import { useEffect, useState } from 'react';
import { localMinute } from './domain.js';
import { Button } from './components/ui/button.jsx';
import { Input } from './components/ui/input.jsx';
import { Textarea } from './components/ui/textarea.jsx';
import { Label } from './components/ui/label.jsx';
import { NativeSelect, NativeSelectOption } from './components/ui/native-select.jsx';
import { Alert, AlertDescription } from './components/ui/alert.jsx';
import PeoplePicker from './PeoplePicker.jsx';
import AttachmentsPicker from './AttachmentsPicker.jsx';

function FieldError({ name, errors }) {
  return errors[name] ? <p className="field-error" id={`${name}-error`}>{errors[name]}</p> : null;
}
export default function MemoryForm({ formRef, headingRef, editing = false, draft, places, people, usedBytes, errors, saveError, saving, processing, onBusy, onCreatePerson, onChange, onSubmit, onPick, onCancel }) {
  const busy = saving || processing;
  const [now, setNow] = useState(localMinute);
  useEffect(() => {
    const refresh = () => { const next = localMinute(); setNow((previous) => previous.date === next.date && previous.time === next.time ? previous : next); };
    const interval = window.setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); };
  }, []);
  return <form className="memory-form" ref={formRef} onSubmit={onSubmit} noValidate>
    <div className="form-scroll">
      <p className="eyebrow">{editing ? 'Изменение посещения' : 'Новое посещение'}</p><h2 tabIndex={-1} ref={headingRef}>{editing ? 'Редактировать воспоминание' : 'Сохранить момент'}</h2>
      <p className="muted">Место, дата и время обязательны. Остальное можно оставить пустым.</p>
      <p className="field-hint">Дата и время не могут быть позже текущей минуты по Москве (Europe/Moscow).</p>
      <fieldset disabled={busy}>
        <legend className="visually-hidden">Данные воспоминания</legend>
        <Label htmlFor="place">Место *</Label>
        <NativeSelect id="place" name="placeId" value={draft.placeId} onChange={(event) => onChange({ placeId: event.target.value })}>
          <NativeSelectOption value="">Новое место на карте</NativeSelectOption>
          {places.map((place) => <NativeSelectOption key={place.id} value={place.id}>{place.name}</NativeSelectOption>)}
        </NativeSelect>
        {!draft.placeId && <div className="location-fields">
          <p className="field-hint" id="point-hint">{draft.point ? `Точка выбрана: ${draft.point.lat.toFixed(5)}, ${draft.point.lng.toFixed(5)}` : 'Сначала выберите точку на карте.'}</p>
          <Button variant="outline" name="point" type="button" className="full-width" aria-invalid={!!errors.point} aria-describedby={`point-hint${errors.point ? ' point-error' : ''}`} onClick={onPick}>{draft.point ? 'Изменить точку на карте' : 'Выбрать точку на карте'}</Button>
          <FieldError name="point" errors={errors} />
          <Label htmlFor="place-name">Название места *</Label>
          <Input id="place-name" name="name" value={draft.name} onChange={(event) => onChange({ name: event.target.value })} required maxLength={120} aria-invalid={!!errors.name} aria-describedby={errors.name ? 'name-error' : undefined} placeholder="Например, Нескучный сад" />
          <FieldError name="name" errors={errors} />
        </div>}
        <div className="date-fields">
          <div><Label htmlFor="date">Дата *</Label><Input id="date" name="date" type="date" required max={now.date} value={draft.date} onChange={(event) => onChange({ date: event.target.value })} aria-invalid={!!errors.date} aria-describedby={errors.date ? 'date-error' : undefined} /><FieldError name="date" errors={errors} /></div>
          <div><Label htmlFor="time">Время *</Label><Input id="time" name="time" type="time" required max={draft.date === now.date ? now.time : undefined} value={draft.time} onChange={(event) => onChange({ time: event.target.value })} aria-invalid={!!errors.time} aria-describedby={errors.time ? 'time-error' : undefined} /><FieldError name="time" errors={errors} /></div>
        </div>
        <p className="field-hint" role="status">{draft.dateSource === 'exif' ? `${draft.dateAutoId ? 'Предложено автоматически' : 'Выбрано'} из EXIF файла «${draft.dateFile}». Проверьте и при необходимости исправьте.` : 'Местное время события, без пересчета часового пояса.'}</p>
        <Label htmlFor="title">Название воспоминания <span className="optional">необязательно</span></Label>
        <Input id="title" name="title" value={draft.title} onChange={(event) => onChange({ title: event.target.value })} maxLength={160} placeholder="Что хочется запомнить?" />
        <Label htmlFor="note">Заметка <span className="optional">необязательно</span></Label>
        <Textarea id="note" name="note" value={draft.note} onChange={(event) => onChange({ note: event.target.value })} rows={3} maxLength={5000} placeholder="Пара слов об этом дне" />
        <PeoplePicker people={people} selected={draft.personIds} onChange={(personIds) => onChange({ personIds })} onCreate={onCreatePerson} onBusy={onBusy} />
        <AttachmentsPicker draft={draft} usedBytes={usedBytes} onChange={onChange} onBusy={onBusy} />
        <FieldError name="attachments" errors={errors} />
      </fieldset>
    </div>
    <div className="form-actions">
      {Object.keys(errors).length > 0 && <p className="field-error" role="alert">Исправьте отмеченные поля. Введенные данные остаются в форме.</p>}
      {saveError && <Alert variant="destructive" className="error"><AlertDescription className="message-copy">{saveError}</AlertDescription></Alert>}
      <div className="action-buttons"><Button type="submit" className="primary" disabled={busy}>{saving ? 'Сохраняем…' : processing ? 'Читаем данные…' : saveError ? 'Повторить сохранение' : editing ? 'Сохранить изменения' : 'Сохранить'}</Button><Button variant="outline" type="button" onClick={onCancel} disabled={busy}>Отменить ввод</Button></div>
      <p className="field-hint cancellation-note">{editing ? 'Отмена сохранит исходное посещение и его вложения. Новые люди останутся в списке.' : 'Отмена очистит форму. Новые люди останутся в списке.'}</p>
    </div>
  </form>;
}
