import { useState } from 'react';
import { Button } from './components/ui/button.jsx';
import { Input } from './components/ui/input.jsx';
import { Label } from './components/ui/label.jsx';
import { PERSON_COLORS } from './domain.js';

export function PersonLabel({ person }) {
  return <span className="person-label" style={{ '--person-color': person.color }}><span className="person-avatar" aria-hidden="true">{Array.from(person.name.trim())[0]?.toLocaleUpperCase('ru')}</span><span className="person-name-text">{person.name}</span></span>;
}
export default function PeoplePicker({ people, selected, onChange, onCreate, onBusy }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(PERSON_COLORS[0]);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  async function create() {
    if (creating) return;
    const value = name.trim();
    if (value.length < 2) { setError('Укажите имя от 2 до 60 символов.'); return; }
    if (people.some((person) => person.name.toLocaleLowerCase('ru') === value.toLocaleLowerCase('ru'))) { setError('Такое имя уже есть. Выберите человека или уточните имя.'); return; }
    setCreating(true); onBusy(true); setError('');
    try { await onCreate({ name: value, color }); setName(''); }
    catch (failure) { setError(failure.message); }
    finally { setCreating(false); onBusy(false); }
  }
  return <fieldset className="people-picker">
    <legend>С кем вы были <span className="optional">Можно оставить пустым</span></legend>
    {!!people.length && <div className="people-options">{people.map((person) => <label className="person-option" key={person.id}>
      <input type="checkbox" checked={selected.includes(person.id)} onChange={(event) => onChange(event.target.checked ? [...selected, person.id] : selected.filter((id) => id !== person.id))} />
      <PersonLabel person={person} />
    </label>)}</div>}
    <details className="person-editor">
      <summary>Добавить человека</summary>
      <p className="field-hint">Это запись в вашем дневнике. Человеку не нужен аккаунт.</p>
      <Label htmlFor="person-name">Имя человека</Label>
      <Input id="person-name" name="newPersonName" value={name} maxLength={60} placeholder="Например, Аня" onChange={(event) => { setName(event.target.value); setError(''); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); create(); } }} aria-invalid={!!error} aria-describedby={error ? 'person-error' : undefined} />
      <Label htmlFor="person-color">Цвет человека</Label>
      <div className="color-choices">{PERSON_COLORS.map((value, i) => <button type="button" key={value} className="color-choice" style={{ backgroundColor: value }} aria-label={`Цвет ${['сиреневый', 'розовый', 'голубой', 'желтый', 'персиковый', 'зеленый'][i]}`} aria-pressed={color === value} onClick={() => setColor(value)}>{color === value ? '✓' : ''}</button>)}<Input id="person-color" name="personColor" type="color" value={color} onChange={(event) => setColor(event.target.value)} aria-label="Другой цвет человека" /></div>
      {error && <p className="field-error" id="person-error" role="alert">{error}</p>}
      <Button variant="outline" type="button" onClick={create} disabled={creating}>{creating ? 'Добавляем…' : 'Добавить и выбрать'}</Button>
    </details>
  </fieldset>;
}
