'use client';

import { useEffect, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';

export type Appearance = { theme: 'auto' | 'light' | 'dark'; accent: 'lime' | 'blue' | 'violet' | 'sand' | 'mono' };
export const defaultAppearance: Appearance = { theme: 'auto', accent: 'lime' };
const modes: [Appearance['theme'], string][] = [['light', 'Светлая'], ['dark', 'Тёмная'], ['auto', 'Как на устройстве']];
const accents: [Appearance['accent'], string][] = [['lime', 'Олива'], ['blue', 'Синий'], ['violet', 'Фиолетовый'], ['sand', 'Песочный'], ['mono', 'Графит']];

export function validatedAppearance(value: unknown): Appearance {
  const data = value as Partial<Appearance> | null;
  if (!data || !modes.some(([key]) => key === data.theme) || !accents.some(([key]) => key === data.accent)) throw new Error('Не удалось прочитать оформление');
  return { theme: data.theme!, accent: data.accent! };
}

export function useAppearance(userId: string) {
  const [saved, setSaved] = useState<Appearance>(defaultAppearance);
  const [draft, setDraft] = useState<Appearance | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const savingRef = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    const controller = new AbortController();
    requestJson('/api/preferences', { signal: controller.signal })
      .then((value) => { if (active) { setSaved(validatedAppearance(value)); setReady(true); setError(''); setDraft((draft) => draft ? validatedAppearance(value) : null); } })
      .catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить оформление'); });
    return () => { active = false; mounted.current = false; controller.abort(); };
  }, [userId, revision]);
  const current = draft || saved;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fcTheme = current.theme;
    root.dataset.fcAccent = current.accent;
    return () => { delete root.dataset.fcTheme; delete root.dataset.fcAccent; };
  }, [current.theme, current.accent]);
  function close() { if (!savingRef.current) { setDraft(null); if (ready) setError(''); } }
  async function save() {
    if (savingRef.current || !draft || !ready) return;
    savingRef.current = true; setSaving(true); setError('');
    try {
      const value = validatedAppearance(await requestJson('/api/preferences', { method: 'PATCH', body: JSON.stringify(draft) }));
      if (mounted.current) { setSaved(value); setDraft(null); }
    } catch (caught) { if (mounted.current) setError(caught instanceof Error ? caught.message : 'Не удалось сохранить оформление'); }
    finally { savingRef.current = false; if (mounted.current) setSaving(false); }
  }
  return { draft, ready, error, saving, open: () => setDraft(saved), close, save, retry: () => setRevision((value) => value + 1), change: (change: Partial<Appearance>) => { if (!savingRef.current && ready) setDraft((value) => ({ ...(value || saved), ...change })); } };
}

export function AppearanceDialog({ appearance }: { appearance: ReturnType<typeof useAppearance> }) {
  const { draft, ready, error, saving, close, save, retry, change } = appearance;
  if (!draft) return null;
  return <WorkspaceDialog title="Оформление" context="Только для вашего профиля" onClose={close} busy={saving} protectChanges={false}>
    <div className="appearance-editor">
      <p>Выберите настроение рабочего места. Настройки сохранятся для вас на всех устройствах.</p>
      {!ready && !error && <p role="status">Загружаем ваши настройки…</p>}
      <fieldset disabled={!ready || saving}><legend>Тема</legend><div className="appearance-modes">{modes.map(([key, label]) => <button type="button" key={key} aria-pressed={draft.theme === key} onClick={() => change({ theme: key })}><span className={`appearance-mode-preview preview-${key}`} aria-hidden="true"><i /><b /><b /></span>{label}</button>)}</div></fieldset>
      <fieldset disabled={!ready || saving}><legend>Акцент</legend><div className="appearance-accents">{accents.map(([key, label]) => <button type="button" key={key} aria-pressed={draft.accent === key} onClick={() => change({ accent: key })}><i className={`accent-swatch swatch-${key}`} aria-hidden="true" /><span>{label}</span></button>)}</div></fieldset>
      <p className="appearance-hint">Меняется не только обводка: цвет получают навигация, кнопки, карточки и фон. Зелёный и красный в суммах сохраняют своё значение.</p>
      {error && <div className="form-error" role="alert">{error}{!ready && <button className="secondary-button" type="button" onClick={retry}>Повторить</button>}</div>}
      <div className="appearance-footer"><button className="secondary-button" onClick={close} disabled={saving}>Отмена</button><button className="primary-button" onClick={() => void save()} disabled={!ready || saving}>{saving ? 'Сохраняем…' : 'Сохранить'}</button></div>
    </div>
  </WorkspaceDialog>;
}
