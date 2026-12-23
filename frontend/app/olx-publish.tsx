'use client';
import { useEffect, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { WorkspaceDialog } from './workspace-dialog';
import { initialOlxDraft, updateOlxDraft, type OlxDraft } from './olx-template';
import type { Product, SessionUser } from './types';
import './olx-publish.css';

export function OlxPublishButton({ product, user, disabled = false }: { product: Product; user: SessionUser; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  if (user.role === 'viewer') return null;
  return <><button type="button" className="secondary-button" disabled={disabled} onClick={() => setOpen(true)}>Опубликовать в OLX</button>{open && <OlxDraftEditor product={product} onClose={() => setOpen(false)} />}</>;
}
export function OlxDraftEditor({ product, onClose }: { product: Product; onClose: () => void }) {
  const [draft, setDraft] = useState<OlxDraft>(() => initialOlxDraft(product));
  const [baseline, setBaseline] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    requestJson(`/api/olx/drafts/${product.id}`).then((data) => {
      if (!active) return;
      const value = data.draft || initialOlxDraft(product);
      setDraft(value); setBaseline(JSON.stringify(value));
    }).catch((caught) => { if (active) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить объявление'); setFailed(true); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [product]);
  const dirty = !loading && JSON.stringify(draft) !== baseline;
  function change<K extends keyof OlxDraft>(field: K, value: OlxDraft[K]) { setDraft((current) => updateOlxDraft(current, field, value)); setNotice(''); }
  async function save() {
    if (lock.current || failed) return;
    lock.current = true; setSaving(true); setError(''); setNotice('');
    try {
      const result = await requestJson(`/api/olx/drafts/${product.id}`, { method: 'PUT', body: JSON.stringify(draft) });
      setDraft(result.draft); setBaseline(JSON.stringify(result.draft)); setNotice('Черновик сохранён. На OLX ещё ничего не опубликовано.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить'); }
    finally { lock.current = false; setSaving(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(`${draft.title}\n\n${draft.description}`); setNotice('Текст скопирован. Фотографии нужно добавить при размещении.'); }
    catch { setError('Не удалось скопировать автоматически — выделите текст описания и скопируйте вручную.'); }
  }
  return <WorkspaceDialog title="Объявление для OLX" context="Публикация · подготовка" onClose={onClose} busy={saving} protectChanges={dirty} hasChanges={dirty} wide>
    <div className="olx-draft">
      <div className="olx-connection"><strong>Аккаунт OLX ещё не подключён</strong><p>Сейчас можно подготовить и сохранить объявление. Для публикации прямо с сайта сначала нужен одобренный доступ OLX API и вход владельца аккаунта.</p><a href="https://developer.olx.kz/articles/getting-access-to-api" target="_blank" rel="noreferrer">Как подключается OLX ↗</a></div>
      {loading ? <p role="status">Загружаем черновик…</p> : !failed && <>
        <div className="olx-draft-fields"><label className="olx-wide"><span>Заголовок</span><input value={draft.title} maxLength={70} disabled={saving} onChange={(event) => change('title', event.target.value)} /><small>{draft.title.length} / 70</small></label><label><span>Цена, ₸</span><input type="number" min="0" step="0.01" value={draft.price ?? ''} disabled={saving} onChange={(event) => change('price', event.target.value === '' ? null : Number(event.target.value))} /></label><label><span>Город</span><input value={draft.city} maxLength={120} disabled={saving} onChange={(event) => change('city', event.target.value)} /></label><label><span>Гарантия, месяцев</span><input type="number" min="0" max="120" value={draft.warrantyMonths} disabled={saving} onChange={(event) => change('warrantyMonths', Number(event.target.value))} /></label><p className="olx-field-note">Цена, город и гарантия обновляют соответствующие строки текста.</p><label className="olx-wide"><span>Текст объявления</span><textarea rows={17} maxLength={9000} value={draft.description} disabled={saving} onChange={(event) => change('description', event.target.value)} /></label></div>
        <p className="olx-field-note">Фотографии, состояние и комплектность нужно проверить отдельно. Размещение и оплата пока выполняются только на OLX вручную. Автопубликация и автоматические оплаты не включены.</p>
        <div className="olx-draft-actions"><button type="button" className="secondary-button" disabled={saving} onClick={copy}>Скопировать текст</button><a className="secondary-button" href="https://www.olx.kz/" target="_blank" rel="noreferrer">Открыть OLX ↗</a><button type="button" className="primary-button" disabled={saving || (!dirty && draft.version > 0)} onClick={save}>{saving ? 'Сохраняем…' : 'Сохранить черновик'}</button></div>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="olx-notice" role="status">{notice}</p>}
    </div>
  </WorkspaceDialog>;
}
