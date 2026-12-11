import { useEffect, useRef, useState } from 'react';
import { Orbit, LogOut, Plus, Sparkles } from 'lucide-react';
import MemoryMap from './MemoryMap.jsx';
import MemoryForm from './MemoryForm.jsx';
import MediaGallery from './MediaGallery.jsx';
import DemoGate, { useDemoProfile } from './DemoGate.jsx';
import { PersonLabel } from './PeoplePicker.jsx';
import { Button } from './components/ui/button.jsx';
import { Badge } from './components/ui/badge.jsx';
import { Card } from './components/ui/card.jsx';
import { Label } from './components/ui/label.jsx';
import { NativeSelect, NativeSelectOption } from './components/ui/native-select.jsx';
import { Alert, AlertDescription } from './components/ui/alert.jsx';
import { readMemories, saveMemory, savePerson, readAttachments, updateMemory, deleteMemory, storageError } from './storage.js';
import { newDraft, validateDraft, dateLabel, coordinates, chronological, storedBytes, attachmentError } from './domain.js';

function MemoryApp({ profile, warning, onSignOut }) {
  const [data, setData] = useState({ places: [], visits: [], people: [] });
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState('home');
  const [selectedId, setSelectedId] = useState(null);
  const [personId, setPersonId] = useState('');
  const [draft, setDraft] = useState(newDraft);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [savedVisitId, setSavedVisitId] = useState(null);
  const [notice, setNotice] = useState('');
  const [editingVisit, setEditingVisit] = useState(null);
  const [editLoad, setEditLoad] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const deleteDialog = useRef(null);
  const deleteCancel = useRef(null);
  const actionOpener = useRef(null);
  const mutationBusy = useRef(false);
  useEffect(() => {
    if (deleteTarget) { deleteDialog.current.showModal(); deleteCancel.current?.focus(); }
  }, [deleteTarget]);
  function returnActionFocus() {
    requestAnimationFrame(() => { (actionOpener.current?.isConnected ? actionOpener.current : document.getElementById(actionOpener.current?.id) || heading.current)?.focus(); });
  }
  async function startEdit(visit, opener) {
    if (mutationBusy.current || saving || processing) return;
    mutationBusy.current = true;
    if (opener) actionOpener.current = opener;
    setEditLoad({ id: visit.id, error: '' }); setProcessing(true); setNotice('');
    try {
      const records = await readAttachments(visit.id);
      const attachments = (visit.media || []).map((item) => {
        const record = records.find((entry) => entry.id === item.id);
        if (!(record?.blob instanceof Blob) || record.blob.size !== item.size) throw new Error('missing-file');
        return { ...item, file: record.blob };
      });
      const [date, time] = visit.localDateTime.split('T');
      setDraft({ ...newDraft(), placeId: visit.placeId, date, time, title: visit.title || '', note: visit.note || '',
        personIds: [...(visit.personIds || [])], attachments, dateSource: visit.dateSource || 'manual', dateFile: visit.dateFile || '', dateAutoId: '', dateNeedsChoice: false });
      setEditingVisit(visit); setEditLoad(null); setFieldErrors({}); setSaveError(''); setSavedVisitId(null); setPicking(false); setView('form');
    } catch {
      setEditLoad({ id: visit.id, error: 'Не удалось прочитать все исходные вложения. Запись не изменена. Повторите открытие редактирования.' });
    } finally { setProcessing(false); mutationBusy.current = false; }
  }
  function askDelete(visit, opener) {
    if (mutationBusy.current || saving || processing) return;
    actionOpener.current = opener; setDeleteError(''); setDeleteTarget(visit);
  }
  async function confirmDelete() {
    if (mutationBusy.current || !deleteTarget) return;
    mutationBusy.current = true; setDeleting(true); setDeleteError('');
    try {
      const { removedPlaceId } = await deleteMemory(deleteTarget.id);
      setData((previous) => ({ ...previous, visits: previous.visits.filter((visit) => visit.id !== deleteTarget.id), places: previous.places.filter((place) => place.id !== removedPlaceId) }));
      if (removedPlaceId === selectedId) { setSelectedId(null); setFocusPlace(null); setView('home'); }
      setSavedVisitId(null); setEditLoad(null); setNotice('Посещение и его вложения удалены из этого браузера.');
      deleteDialog.current.close();
    } catch { setDeleteError('Не удалось удалить посещение. Данные не изменены. Повторите удаление.'); }
    finally { setDeleting(false); mutationBusy.current = false; }
  }
  const [focusPlace, setFocusPlace] = useState(null);
  const heading = useRef(null);
  const formRef = useRef(null);
  const savedVisit = useRef(null);
  const wasPicking = useRef(false);
  async function load() {
    setLoadError('');
    try { setData(await readMemories()); setLoaded(true); }
    catch (failure) { setLoadError(storageError(failure, 'load')); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => { if (view !== 'place' || !savedVisitId) heading.current?.focus(); }, [view, selectedId]);
  useEffect(() => {
    if (wasPicking.current && !picking && view === 'form') {
      const field = draft.placeId ? 'placeId' : draft.name ? 'point' : 'name';
      formRef.current?.elements.namedItem(field)?.focus();
    }
    wasPicking.current = picking;
  }, [picking, view, draft.placeId, draft.name]);
  useEffect(() => {
    if (view === 'place' && savedVisitId && savedVisit.current) {
      savedVisit.current.focus({ preventScroll: true });
      savedVisit.current.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [view, savedVisitId]);

  const selectedPlace = data.places.find((place) => place.id === selectedId);
  const selectedPerson = data.people.find((person) => person.id === personId);
  const filteredVisits = data.visits.filter((visit) => !personId || visit.personIds.includes(personId)).sort(chronological);
  const visiblePlaceIds = new Set(filteredVisits.map((visit) => visit.placeId));
  const visiblePlaces = personId ? data.places.filter((place) => visiblePlaceIds.has(place.id)) : data.places;
  const visits = filteredVisits.filter((visit) => visit.placeId === selectedId);
  const trail = selectedPerson ? filteredVisits.map((visit) => data.places.find((place) => place.id === visit.placeId)).filter(Boolean).map(({ lat, lng }) => [lat, lng]) : [];
  function patchDraft(fields) {
    const patch = { ...fields };
    if (('date' in fields || 'time' in fields) && !('dateSource' in fields)) Object.assign(patch, { dateSource: 'manual', dateFile: '', dateAutoId: '', dateNeedsChoice: false });
    const next = { ...draft, ...patch };
    setDraft(next); setSaveError('');
    setFieldErrors((previous) => {
      const remaining = validateDraft(next);
      return Object.fromEntries(Object.keys(previous).filter((key) => remaining[key]).map((key) => [key, remaining[key]]));
    });
  }
  function startVisit(placeId = '') {
    if (!loaded || saving || processing || mutationBusy.current || view === 'form') return;
    setEditingVisit(null); setEditLoad(null); setDraft({ ...newDraft(), placeId }); setFieldErrors({}); setSaveError(''); setSavedVisitId(null); setNotice(''); setView('form'); setPicking(false);
  }
  function choosePoint(point) {
    if (!loaded || saving || processing) return;
    if (view !== 'form') {
      setDraft({ ...newDraft(), point: { lat: point.lat, lng: point.lng } }); setView('form'); setNotice(''); setFieldErrors({}); setSaveError(''); setSavedVisitId(null);
    } else if (picking) patchDraft({ placeId: '', point: { lat: point.lat, lng: point.lng } });
    else return;
    setPicking(false);
  }
  function openPlace(id) {
    if (!loaded || saving || processing) return;
    if (view === 'form') { if (picking) { patchDraft({ placeId: id }); setPicking(false); } return; }
    setSelectedId(id); setSavedVisitId(null); setFocusPlace(data.places.find((place) => place.id === id)); setView('place'); setNotice('');
  }
  function cancelForm() { const wasEditing = !!editingVisit; setEditingVisit(null); setView(selectedPlace ? 'place' : 'home'); setPicking(false); setFieldErrors({}); setSaveError(''); setDraft(newDraft()); if (wasEditing) returnActionFocus(); }
  async function createPerson(fields) {
    const person = { id: crypto.randomUUID(), ...fields, createdAt: Date.now() };
    try { await savePerson(person); }
    catch (failure) { throw new Error(storageError(failure)); }
    setData((previous) => ({ ...previous, people: [...previous.people, person] }));
    setDraft((previous) => ({ ...previous, personIds: [...previous.personIds, person.id] }));
  }
  async function submit(event) {
    event.preventDefault();
    if (saving || processing || mutationBusy.current) return;
    setSaveError('');
    const errors = validateDraft(draft);
    if (draft.date && !errors.date && !formRef.current.elements.namedItem('date').validity.valid && !formRef.current.elements.namedItem('date').validity.rangeOverflow) errors.date = 'Укажите корректную дату посещения.';
    if (draft.time && !errors.time && !formRef.current.elements.namedItem('time').validity.valid && !formRef.current.elements.namedItem('time').validity.rangeOverflow) errors.time = 'Укажите корректное время посещения.';
    const mediaError = attachmentError(draft.attachments, storedBytes(data.visits.filter((visit) => visit.id !== editingVisit?.id)));
    if (mediaError) errors.attachments = mediaError;
    setFieldErrors(errors);
    if (Object.keys(errors).length) { requestAnimationFrame(() => formRef.current?.elements.namedItem(Object.keys(errors)[0] === 'attachments' ? 'files' : Object.keys(errors)[0])?.focus()); return; }
    mutationBusy.current = true; setSaving(true);
    try {
      const newPlace = draft.placeId ? null : { id: crypto.randomUUID(), name: draft.name.trim(), ...draft.point };
      const placeId = draft.placeId || newPlace.id;
      const visit = {
        ...(editingVisit || {}), id: editingVisit?.id || crypto.randomUUID(), placeId, localDateTime: `${draft.date}T${draft.time}`,
        title: draft.title.trim(), note: draft.note.trim(), createdAt: editingVisit ? editingVisit.createdAt : Date.now(), personIds: [...draft.personIds],
        dateSource: draft.dateSource, dateFile: draft.dateFile,
        media: draft.attachments.map(({ id, name, type, size, shotAt }) => ({ id, name, type, size, shotAt })),
      };
      const result = editingVisit ? await updateMemory(newPlace, visit, draft.attachments) : await saveMemory(newPlace, visit, draft.attachments);
      setData((previous) => ({ ...previous,
        places: [...previous.places.filter((place) => place.id !== result?.removedPlaceId), ...(newPlace ? [newPlace] : [])],
        visits: editingVisit ? previous.visits.map((item) => item.id === visit.id ? visit : item) : [...previous.visits, visit] }));
      const cleared = personId && !visit.personIds.includes(personId);
      if (cleared) setPersonId('');
      setSelectedId(placeId); setFocusPlace(newPlace || data.places.find((place) => place.id === placeId)); setDraft(newDraft()); setSavedVisitId(visit.id); setView('place');
      setNotice(`${editingVisit ? 'Изменения сохранены' : 'Воспоминание сохранено'} в этом браузере.${cleared ? ' Фильтр по человеку сброшен, чтобы показать запись.' : ''}`); setEditingVisit(null);
    } catch (failure) { setSaveError(storageError(failure)); }
    finally { setSaving(false); mutationBusy.current = false; }
  }
  function changeFilter(value) { if (processing || deleting) return; setPersonId(value); setSavedVisitId(null); setNotice(''); }
  return <div className={`app ${selectedPerson ? 'has-person' : ''}`} style={{ '--thread-color': selectedPerson?.color || '#B9A0FF' }}>
    <a className="skip-link" href="#side-panel">К содержимому панели</a>
    <header className="app-header">
      <div className="brand"><span className="brand-icon" aria-hidden="true">◎</span><div><h1>Карта воспоминаний</h1><p>Места, в которые хочется вернуться</p></div></div>
      <div className="profile-control"><span className="profile-name"><Orbit size={20} aria-hidden="true" />{profile.name}</span><Badge variant="outline" className="stage-label">Демо-вход</Badge>{view !== 'form' && <Button variant="ghost" type="button" className="logout-button" onClick={onSignOut} disabled={saving || processing || deleting}><LogOut size={16} aria-hidden="true" />Выйти</Button>}</div>
      {view !== 'form' && <Button type="button" className="primary add-button" onClick={() => startVisit()} disabled={!loaded || saving || processing || deleting}><Plus size={18} aria-hidden="true" />Добавить воспоминание</Button>}
    </header>
    {warning && <p className="session-warning" role="status">{warning}</p>}
    <main className={`workspace ${view === 'form' ? 'editing' : ''}`}>
      <div className="atlas-sky" aria-hidden="true"><svg viewBox="0 0 1200 800" preserveAspectRatio="none" fill="none"><path d="M-90 210C140-120 680-50 1140 32M-70 226C150-94 680-31 1130 43M310 822C490 660 980 650 1280 290" stroke="#B9A0FF" strokeWidth="1"/><path d="M-40 240C160-62 670-12 1020 35M345 820C510 688 980 680 1250 320" stroke="#F59BD2" strokeWidth="2" opacity=".5"/></svg><span /><span /><span /><span /><span /></div>
      <MemoryMap places={view === 'form' ? data.places : visiblePlaces} selectedPlaceId={view === 'form' ? draft.placeId : selectedId}
        draftPoint={view === 'form' && !draft.placeId ? draft.point : null} picking={picking} saving={saving || processing}
        editing={view === 'form'} focusPlace={focusPlace} onPoint={choosePoint} onPlace={openPlace} onFinishPicking={() => setPicking(false)}
        trail={view === 'form' ? [] : trail} trailColor={selectedPerson?.color} filterKey={personId} />
      <aside className={`side-panel ${view === 'form' ? 'has-form' : ''} ${picking ? 'panel-picking' : ''}`} id="side-panel" aria-label="Воспоминания">
        {loaded && view === 'form' ? <MemoryForm formRef={formRef} headingRef={heading} draft={draft} places={data.places} people={data.people} editing={!!editingVisit} usedBytes={storedBytes(data.visits.filter((visit) => visit.id !== editingVisit?.id))}
          errors={fieldErrors} saveError={saveError} saving={saving} processing={processing} onBusy={setProcessing} onCreatePerson={createPerson} onChange={patchDraft} onSubmit={submit} onPick={() => setPicking(true)} onCancel={cancelForm} /> : <div className="panel-body">
          {editLoad && <Alert className="error" variant="destructive"><AlertDescription className="message-copy">
            {editLoad.error ? <><p role="alert">{editLoad.error}</p><Button variant="outline" type="button" disabled={processing} onClick={() => startEdit(data.visits.find((visit) => visit.id === editLoad.id))}>Повторить открытие редактирования</Button><Button variant="ghost" type="button" onClick={() => { setEditLoad(null); returnActionFocus(); }}>Закрыть сообщение</Button></> : <p role="status">Читаем исходные вложения…</p>}
          </AlertDescription></Alert>}
          {notice && !savedVisitId && <p role="status" className="success">{notice}</p>}
          {!loaded ? <><h2 tabIndex={-1} ref={heading}>Ваша карта</h2>{loadError ? <Alert variant="destructive" className="error"><AlertDescription className="message-copy"><p>{loadError}</p><Button variant="outline" type="button" onClick={load}>Повторить загрузку</Button></AlertDescription></Alert> : <p role="status">Открываем хранилище браузера…</p>}</> : <>
            <div className="person-filter"><Label htmlFor="person-filter">Воспоминания с человеком</Label><NativeSelect id="person-filter" disabled={processing || deleting} value={personId} onChange={(event) => changeFilter(event.target.value)}><NativeSelectOption value="">Все воспоминания</NativeSelectOption>{data.people.map((person) => <NativeSelectOption key={person.id} value={person.id}>{person.name}</NativeSelectOption>)}</NativeSelect>
              {selectedPerson && <div className="filter-status" role="status"><PersonLabel person={selectedPerson} /><Button variant="ghost" type="button" onClick={() => changeFilter('')}>Сбросить</Button><p className="field-hint">Событий: {filteredVisits.length}. Линия показывает порядок встреч, а не маршрут.{filteredVisits.length === 1 ? ' Для линии нужно еще одно событие.' : ''}</p></div>}
            </div>
            {view === 'place' && selectedPlace ? <>
              <Button variant="ghost" className="text-button back-button" type="button" disabled={processing || deleting} onClick={() => { setView('home'); setSelectedId(null); setSavedVisitId(null); setNotice(''); }}>← Все места</Button>
              <p className="eyebrow">Посещения места</p><h2 tabIndex={-1} ref={heading}>{selectedPlace.name}</h2><p className="muted coordinates">{coordinates(selectedPlace)}</p>
              <Button variant="outline" className="full-width" type="button" onClick={() => startVisit(selectedId)} disabled={processing || deleting}>Добавить посещение этого места</Button>
              <ol className="visit-list">{visits.map((visit) => <li className={`visit-card ${visit.id === savedVisitId ? 'visit-card-new' : ''}`} key={visit.id} ref={visit.id === savedVisitId ? savedVisit : null} tabIndex={-1} aria-label={visit.id === savedVisitId ? 'Сохраненное посещение' : undefined}>
                <Card className="visit-content block gap-0 rounded-none border-0 bg-transparent p-0 shadow-none">
                  {visit.id === savedVisitId && <Alert className="success" role="status"><AlertDescription className="message-copy">{notice}</AlertDescription></Alert>}
                  <time dateTime={visit.localDateTime}>{dateLabel(visit.localDateTime)}</time><h3>{visit.title || 'Без названия'}</h3>
                  {!!visit.personIds.length && <ul className="visit-people" aria-label="Участники">{visit.personIds.map((id) => data.people.find((person) => person.id === id)).filter(Boolean).map((person) => <li key={person.id}><PersonLabel person={person} /></li>)}</ul>}
                  {visit.note && <p className="visit-note">{visit.note}</p>}<MediaGallery visit={visit} />
                  <div className="visit-actions"><Button variant="outline" type="button" disabled={saving || processing || deleting} id={`edit-${visit.id}`} aria-label={`Редактировать: ${visit.title || 'Без названия'}, ${dateLabel(visit.localDateTime)}`} onClick={(event) => startEdit(visit, event.currentTarget)}>Редактировать</Button><Button variant="outline" type="button" disabled={saving || processing || deleting} id={`delete-${visit.id}`} aria-label={`Удалить: ${visit.title || 'Без названия'}, ${dateLabel(visit.localDateTime)}`} onClick={(event) => askDelete(visit, event.currentTarget)}>Удалить</Button></div>
                </Card>
              </li>)}</ol>
              {!visits.length && <Card className="empty block gap-0 shadow-none">{selectedPerson ? `Здесь пока нет воспоминаний с ${selectedPerson.name}. Сбросьте фильтр, чтобы увидеть остальные.` : 'Здесь пока нет посещений. Добавьте первое воспоминание.'}</Card>}
            </> : <>
              <p className="eyebrow">Личная коллекция</p><h2 tabIndex={-1} ref={heading}>{selectedPerson ? 'Ваши общие места' : 'Ваши места'}</h2><p className="muted">Каждая звезда хранит посещения места.</p>
              {visiblePlaces.length ? <ul className="place-list">{visiblePlaces.map((place) => <li key={place.id}><Button variant="outline" type="button" className="place-button block h-auto whitespace-normal" onClick={() => openPlace(place.id)}><Sparkles className="place-list-icon" size={20} aria-hidden="true" /><span>{place.name}</span><small>Посещений: {filteredVisits.filter((visit) => visit.placeId === place.id).length}</small></Button></li>)}</ul> : <Card className="empty block gap-0 shadow-none"><span className="empty-icon" aria-hidden="true">⌖</span><h3>{selectedPerson ? 'Общие воспоминания впереди' : 'Первые воспоминания впереди'}</h3><p>{selectedPerson ? `С ${selectedPerson.name} пока нет сохраненных событий. Добавьте встречу или сбросьте фильтр.` : 'Выберите место на карте или нажмите «Добавить воспоминание».'}</p><Button type="button" className="primary full-width" onClick={() => startVisit()}>Добавить воспоминание</Button></Card>}
            </>}
          </>}
        </div>}
        {view !== 'form' && <footer className="panel-footer">Данные и вложения хранятся в этом браузере. Демо-вход не защищает доступ. Очистка данных сайта удалит дневник.</footer>}
      </aside>
    </main>
    <dialog ref={deleteDialog} className="delete-dialog" aria-busy={deleting} aria-labelledby="delete-title" aria-describedby="delete-description" onCancel={(event) => { if (deleting) event.preventDefault(); }} onClose={() => { setDeleteTarget(null); setDeleteError(''); returnActionFocus(); }}>
      <h2 id="delete-title">Удалить посещение?</h2>
      {deleteTarget && <p className="delete-memory-name">{deleteTarget.title || 'Без названия'} · {dateLabel(deleteTarget.localDateTime)}</p>}
      <p id="delete-description">Это посещение и его фото и видео будут удалены из этого браузера. Отменить удаление будет нельзя. Другие посещения и люди останутся.</p>
      {deleteError && <p className="field-error" role="alert">{deleteError}</p>}
      <div className="action-buttons"><Button ref={deleteCancel} variant="outline" type="button" autoFocus disabled={deleting} onClick={() => deleteDialog.current.close()}>Отмена</Button><Button type="button" className="primary" disabled={deleting} onClick={confirmDelete}>{deleting ? 'Удаляем…' : deleteError ? 'Повторить удаление' : 'Удалить посещение'}</Button></div>
    </dialog>
  </div>;
}
export default function App() {
  const { profile, warning, signIn, signOut } = useDemoProfile();
  return profile ? <MemoryApp profile={profile} warning={warning} onSignOut={signOut} /> : <DemoGate onSignIn={signIn} />;
}
