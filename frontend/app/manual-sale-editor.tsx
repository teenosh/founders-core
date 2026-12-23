'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestJson } from './api-client';
import { productCategoryOptions } from './product-categories';
import { WorkspaceDialog } from './workspace-dialog';
import { saleTaxFromBase, saleTaxIsManual } from './sale-tax';

export type ManualSale = {
  id: string; number: string; version: number; kind: 'sale' | 'bonus_income';
  sourceKey: string; sourceText: string; title: string; occurredAt: string; date: string;
  quantity: number | null; category: string; buyer: string; contact: string; paymentMethod: string;
  note: string; warrantyMonths: number | null; serialNumbers: string;
  revenue: number | null; cost: number | null; fee: number | null; expenses: number | null;
  taxableBase: number | null; taxAmount: number | null; profit: number | null;
  financialConfirmed: boolean; archived: boolean; createdAt: string; updatedAt: string;
};
export type ManualSalesData = { entries: ManualSale[]; incompleteCount: number };
const moneyFields = ['revenue', 'cost', 'fee', 'expenses', 'taxableBase', 'taxAmount'] as const;
type MoneyField = typeof moneyFields[number];
export type ManualSaleDraft = Pick<ManualSale, 'title' | 'kind' | 'category' | 'buyer' | 'contact' | 'paymentMethod' | 'note' | 'serialNumbers' | 'financialConfirmed'>
  & Record<MoneyField | 'quantity' | 'warrantyMonths' | 'occurredAt', string>;
const amountFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function manualSaleLocalDate(value: string) {
  if (!Number.isFinite(Date.parse(value))) return '';
  const parts = dateFormat.formatToParts(new Date(value));
  const get = (name: string) => parts.find(part => part.type === name)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function manualSaleDraft(entry: ManualSale): ManualSaleDraft {
  return {
    title: entry.title, kind: entry.kind, category: entry.category, buyer: entry.buyer, contact: entry.contact,
    paymentMethod: entry.paymentMethod, note: entry.note, serialNumbers: entry.serialNumbers,
    financialConfirmed: entry.financialConfirmed, occurredAt: manualSaleLocalDate(entry.occurredAt),
    quantity: entry.quantity === null ? '' : String(entry.quantity), warrantyMonths: entry.warrantyMonths === null ? '' : String(entry.warrantyMonths),
    ...Object.fromEntries(moneyFields.map(field => [field, entry[field] === null ? '' : String(entry[field])])) as Record<MoneyField, string>,
  };
}

export function manualSaleAmount(value: string, label = 'Сумма'): number | null {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error(`${label}: укажите неотрицательную сумму, до двух знаков после запятой.`);
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount > 10_000_000_000) throw new Error(`${label}: сумма слишком большая.`);
  return amount;
}

const fieldLabels: Record<MoneyField, string> = {
  revenue: 'Продажа, ₸', cost: 'Себестоимость, ₸', fee: 'Комиссия банка, ₸',
  expenses: 'Дополнительные расходы, ₸', taxableBase: 'Сумма для налога, ₸', taxAmount: 'Налог, ₸',
};

export function manualSaleTaxChange(draft: ManualSaleDraft, manual: boolean, field: 'taxableBase' | 'taxAmount', value: string) {
  return {
    draft: { ...draft, [field]: value, ...(field === 'taxableBase' && !manual ? { taxAmount: saleTaxFromBase(value) ?? '' } : {}) },
    manual: field === 'taxAmount' ? true : manual,
  };
}
export function manualSalePayload(draft: ManualSaleDraft) {
  const title = draft.title.trim();
  if (!title) throw new Error('Укажите название.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(draft.occurredAt)) throw new Error('Укажите дату и время.');
  // These notes and the business calendar use Kazakhstan time, not the device time zone.
  const occurredAt = `${draft.occurredAt}:00+05:00`;
  if (manualSaleLocalDate(occurredAt) !== draft.occurredAt) throw new Error('Укажите корректную дату и время.');
  function integer(value: string, label: string, min: number, max: number) {
    if (!value.trim()) return null;
    const number = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max) throw new Error(`${label}: укажите целое число от ${min} до ${max}.`);
    return number;
  }
  const amounts = Object.fromEntries(moneyFields.map(field => [field, manualSaleAmount(draft[field], fieldLabels[field])])) as Record<MoneyField, number | null>;
  if (draft.kind === 'bonus_income' && draft.financialConfirmed && ['revenue', 'cost', 'taxAmount'].some(field => amounts[field as MoneyField] === null)) throw new Error('Для учёта бонусов заполните доход, себестоимость и налог. Если себестоимости или налога нет, укажите 0.');
  const { financialConfirmed, ...fields } = draft;
  return { ...fields, ...amounts, title, occurredAt, quantity: integer(draft.quantity, 'Количество', 1, 1_000_000), warrantyMonths: integer(draft.warrantyMonths, 'Гарантия', 0, 120),
    ...(draft.kind === 'bonus_income' ? { financialConfirmed } : {}) };
}

// Send only intentional edits. In particular, a comment change must not round the
// original timestamp to the minute or overwrite unrelated financial metadata.
export function manualSalePatch(draft: ManualSaleDraft, source: ManualSale) {
  const payload = manualSalePayload(draft);
  const original = manualSaleDraft(source);
  const patch = Object.fromEntries(Object.entries(payload).filter(([key]) =>
    draft[key as keyof ManualSaleDraft] !== original[key as keyof ManualSaleDraft]));
  // An older complete entry may still be excluded by the former checkbox. An
  // explicit save can include it without asking the owner to alter a true value.
  if (Object.keys(patch).length === 0 && manualSaleNeedsAccounting(draft, source)) patch.revenue = payload.revenue;
  return patch;
}

export function manualSaleNeedsAccounting(draft: ManualSaleDraft, source: ManualSale) {
  return source.kind === 'sale' && draft.kind === 'sale' && !source.financialConfirmed && !source.archived && manualSalePreview(draft) !== null;
}

export function manualSalePreview(draft: ManualSaleDraft) {
  try {
    const revenue = manualSaleAmount(draft.revenue), cost = manualSaleAmount(draft.cost), tax = manualSaleAmount(draft.taxAmount);
    if (revenue === null || cost === null || tax === null) return null;
    const fee = manualSaleAmount(draft.fee) ?? 0, expenses = manualSaleAmount(draft.expenses) ?? 0;
    return (Math.round(revenue * 100) - [cost, fee, expenses, tax].reduce((sum, value) => sum + Math.round(value * 100), 0)) / 100;
  } catch { return null; }
}

export function ManualSaleEditor({ entry, onClose, onSaved }: { entry: ManualSale; onClose: () => void; onSaved: (entry: ManualSale) => void }) {
  const [source, setSource] = useState(entry);
  const [draft, setDraft] = useState(() => manualSaleDraft(entry));
  const [taxManual, setTaxManual] = useState(() => saleTaxIsManual(entry.taxableBase === null ? '' : String(entry.taxableBase), entry.taxAmount === null ? '' : String(entry.taxAmount)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [dialogGeneration, setDialogGeneration] = useState(0);
  const guard = useRef(false);
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(manualSaleDraft(source));
  const preview = manualSalePreview(draft);
  const complete = preview !== null;
  const needsAccounting = manualSaleNeedsAccounting(draft, source);
  const bonus = draft.kind === 'bonus_income';
  const categories = productCategoryOptions(['Готовые ПК', 'Доход от бонусов', draft.category]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function change<K extends keyof ManualSaleDraft>(field: K, value: ManualSaleDraft[K]) {
    if (field === 'taxAmount') setTaxManual(true);
    setDraft(current => field === 'taxableBase' || field === 'taxAmount'
      ? manualSaleTaxChange(current, taxManual, field, String(value)).draft
      : { ...current, [field]: value, ...(field === 'kind' && value === 'bonus_income' && current.kind !== value ? { financialConfirmed: false } : {}) });
    setError(''); setConfirmArchive(false);
  }
  function calculateTax() {
    const calculated = saleTaxFromBase(draft.taxableBase);
    if (calculated === null || busy || conflict) return;
    setDraft(current => ({ ...current, taxAmount: calculated }));
    setTaxManual(false); setError(''); setConfirmArchive(false);
  }
  async function save(event?: FormEvent, archived?: boolean) {
    event?.preventDefault();
    if (guard.current || conflict) return;
    guard.current = true; setBusy(true); setError('');
    try {
      const payload = archived === undefined ? manualSalePatch(draft, source) : { archived };
      const signature = JSON.stringify({ ...payload, version: source.version });
      // A retry of an uncertain response keeps the same idempotency key and version.
      if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
      const result = await requestJson<{ entry: ManualSale }>(`/api/manual-sales/${encodeURIComponent(source.id)}`, {
        method: 'PATCH', body: JSON.stringify({ ...payload, version: source.version, requestKey: pending.current.key }),
      });
      if (!result.entry || result.entry.id !== source.id || !Number.isSafeInteger(result.entry.version)) throw new Error('Сервер не подтвердил сохранение. Повторите попытку.');
      onSaved(result.entry);
    } catch (caught) {
      const isConflict = (caught as { status?: number })?.status === 409;
      setConflict(isConflict);
      setError(isConflict ? 'Запись изменена в другом окне. Ваши правки ещё не сохранены. Загрузите актуальную запись перед редактированием.' : caught instanceof Error ? caught.message : 'Не удалось сохранить запись.');
    } finally { guard.current = false; setBusy(false); }
  }
  async function reload() {
    if (guard.current) return;
    guard.current = true; setBusy(true);
    try {
      const [active, archived] = await Promise.all([requestJson<ManualSalesData>('/api/manual-sales'), requestJson<ManualSalesData>('/api/manual-sales?archived=1')]);
      const current = [...active.entries, ...archived.entries].find(row => row.id === source.id);
      if (!current) throw new Error('Запись не найдена. Закройте окно и обновите продажи.');
      const nextDraft = manualSaleDraft(current);
      setSource(current); setDraft(nextDraft); setTaxManual(saleTaxIsManual(nextDraft.taxableBase, nextDraft.taxAmount)); setConflict(false); setError(''); setConfirmArchive(false); pending.current = null;
      // The shared shell also tracks DOM input dirtiness. An explicit discard/reload
      // starts a clean editor session, so closing it must not warn about discarded edits.
      setDialogGeneration(value => value + 1);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить актуальную запись.'); }
    finally { guard.current = false; setBusy(false); }
  }

  return <WorkspaceDialog key={dialogGeneration} title="Подробности продажи" context={source.number} busy={busy} hasChanges={dirty} onClose={onClose} wide>
    <form className="manual-sale-editor" onSubmit={event => void save(event)}>
      {source.archived && <p className="manual-sale-warning">Запись в корзине и не входит в финансовые итоги. Чтобы вернуть её в продажи, нажмите «Восстановить из корзины».</p>}
      <fieldset disabled={busy || conflict} className="manual-sale-fields">
        <legend className="sr-only">Основные данные продажи</legend>
        <label className="manual-sale-wide"><span>Товар / название</span><input value={draft.title} onChange={event => change('title', event.target.value)} required maxLength={240} /></label>
        <label><span>Дата и время · Казахстан, UTC+5</span><input type="datetime-local" value={draft.occurredAt} onChange={event => change('occurredAt', event.target.value)} required /></label>
        <label><span>Клиент</span><input value={draft.buyer} onChange={event => change('buyer', event.target.value)} maxLength={200} placeholder="Имя" /></label>
      </fieldset>
      <section className="manual-sale-finance" aria-labelledby="manual-sale-finance-title">
        <div className="manual-sale-section-heading"><h3 id="manual-sale-finance-title">{bonus ? 'Доход от бонусов' : 'Суммы'}</h3><span>За всю продажу, в тенге</span></div>
        <fieldset disabled={busy || conflict} className="manual-sale-amounts"><legend className="sr-only">Основные суммы</legend>{(['cost', 'revenue', 'taxableBase', 'taxAmount'] as const).map(field => <label key={field}><span>{field === 'revenue' && bonus ? 'Доход, ₸' : fieldLabels[field]}</span><input inputMode="decimal" value={draft[field]} onChange={event => change(field, event.target.value)} placeholder="Указать" />{field === 'taxableBase' && <small>С какой суммы считать 3%</small>}</label>)}</fieldset>
        <div className="manual-sale-tax-mode"><span aria-live="polite">{taxManual ? 'Исправлен вручную' : '3% автоматически'}</span><button type="button" className="secondary-button" disabled={busy || conflict || saleTaxFromBase(draft.taxableBase) === null} onClick={calculateTax}>Рассчитать 3%</button></div>
        <div className="manual-sale-result"><div><span>Прибыль</span><small>{source.archived ? 'Запись в корзине - в итогах не учитывается' : bonus ? (draft.financialConfirmed ? 'Доход отмечен для учёта в отчётах' : 'Подтвердите учёт дохода ниже') : complete ? 'После сохранения попадёт в отчёты автоматически' : 'Укажите продажу, себестоимость и налог'}</small></div><strong>{preview === null ? '—' : `${amountFormat.format(preview)} ₸`}</strong></div>
        <p className="manual-sale-help">Налог считается от указанной суммы для налога. Его можно исправить вручную; после этого изменение базы сохранит вашу правку. Пусто - сумма неизвестна, 0 - налога нет.</p>
        {bonus && <p className="manual-sale-warning">Вывод бонусов сам по себе не создаёт новый доход. Подтверждайте его здесь только если эти бонусы раньше не были учтены в прибыли, иначе получится дубль.</p>}
        {bonus && <label className="manual-sale-confirm"><input type="checkbox" checked={draft.financialConfirmed} disabled={busy || conflict || (!complete && !draft.financialConfirmed)} onChange={event => change('financialConfirmed', event.target.checked)} /><span>Учитывать в прибыли и налогах<small>Эти бонусы ещё не были учтены в доходах.</small></span></label>}
      </section>
      <fieldset disabled={busy || conflict} className="manual-sale-fields">
        <legend className="sr-only">Оплата и комментарий</legend>
        <label className="manual-sale-wide"><span>Оплата</span><input value={draft.paymentMethod} onChange={event => change('paymentMethod', event.target.value)} maxLength={120} placeholder="Например, перевод + рассрочка" /></label>
        <label className="manual-sale-wide"><span>Комментарий</span><textarea value={draft.note} onChange={event => change('note', event.target.value)} rows={2} maxLength={10000} placeholder="Состав ПК, Trade-In, детали продажи" /></label>
      </fieldset>
      <details className="manual-sale-details">
        <summary>Комиссия и дополнительные расходы{(draft.fee !== '' || draft.expenses !== '') && <span> · {draft.fee !== '' ? `комиссия ${draft.fee} ₸` : ''}{draft.fee !== '' && draft.expenses !== '' ? ', ' : ''}{draft.expenses !== '' ? `расходы ${draft.expenses} ₸` : ''}</span>}</summary>
        <div className="manual-sale-details-content">
          <p className="manual-sale-help">Неуказанные комиссия и дополнительные расходы не вычитаются. Если в продаже уже записана сумма после комиссии, не добавляйте ту же комиссию ещё раз.</p>
          <fieldset disabled={busy || conflict} className="manual-sale-fields"><legend className="sr-only">Дополнительные суммы</legend>{(['fee', 'expenses'] as const).map(field => <label key={field}><span>{fieldLabels[field]}</span><input inputMode="decimal" value={draft[field]} onChange={event => change(field, event.target.value)} placeholder="Не указано" /></label>)}</fieldset>
          <p className="manual-sale-help">Фактическая уплата налога здесь не записывается.</p>
        </div>
      </details>
      <details className="manual-sale-details">
        <summary>Товар, контакт и гарантия</summary>
        <fieldset disabled={busy || conflict} className="manual-sale-fields manual-sale-details-content">
          <legend className="sr-only">Дополнительные сведения</legend>
          <label><span>Категория</span><select value={draft.category} onChange={event => change('category', event.target.value)}><option value="">Не указана</option>{categories.filter(Boolean).map(category => <option key={category} value={category}>{category}</option>)}</select></label>
          <label><span>Количество</span><input type="number" min="1" max="1000000" step="1" value={draft.quantity} onChange={event => change('quantity', event.target.value)} placeholder="Не указано" /></label>
          <label><span>Контакт</span><input value={draft.contact} onChange={event => change('contact', event.target.value)} maxLength={200} placeholder="Телефон или @имя" /></label>
          <label><span>Гарантия, месяцев</span><input type="number" min="0" max="120" step="1" value={draft.warrantyMonths} onChange={event => change('warrantyMonths', event.target.value)} placeholder="Не указано" /><small>0 - без гарантии. Срок справочный, талон здесь не выпускается.</small></label>
          <label className="manual-sale-wide"><span>Серийные номера</span><textarea value={draft.serialNumbers} onChange={event => change('serialNumbers', event.target.value)} rows={2} maxLength={4000} placeholder="Можно дополнить позже" /></label>
          <label className="manual-sale-wide"><span>Тип записи</span><select value={draft.kind} onChange={event => change('kind', event.target.value as ManualSale['kind'])}><option value="sale">Продажа товара / ПК</option><option value="bonus_income">Доход от Freedom-бонусов</option></select></label>
        </fieldset>
      </details>
      <details className="manual-sale-details manual-sale-source"><summary>Исходная заметка</summary><div className="manual-sale-details-content"><pre>{source.sourceText}</pre><p>Сохраняется без изменений. Редактирование записи не меняет склад и не создаёт движения денег.</p></div></details>
      {error && <p className="form-error" role="alert">{error}</p>}
      {conflict && <button type="button" className="secondary-button" disabled={busy} onClick={() => void reload()}>Отбросить мои правки и загрузить актуальную запись</button>}
      {confirmArchive && <div className="manual-sale-archive-confirm" role="alert"><p>{source.archived ? 'Вернуть запись в продажи? Её прежняя настройка учёта в прибыли и налогах сохранится.' : 'Убрать запись в корзину? Она исчезнет из продаж и финансовых итогов. Её можно будет восстановить.'}</p><button type="button" className="secondary-button" disabled={busy || conflict} onClick={() => void save(undefined, !source.archived)}>{source.archived ? 'Да, восстановить' : 'Да, убрать в корзину'}</button><button type="button" className="secondary-button" disabled={busy} onClick={() => setConfirmArchive(false)}>Оставить как есть</button></div>}
      <footer className="manual-sale-actions"><button type="button" className="row-action" disabled={busy || dirty || conflict} onClick={() => setConfirmArchive(true)} title={dirty ? 'Сначала сохраните изменения или откройте запись заново' : undefined}>{source.archived ? 'Восстановить из корзины' : 'Убрать в корзину'}</button><button type="button" className="secondary-button" disabled={busy} data-dialog-dismiss>Закрыть</button><button type="submit" className="primary-button" disabled={busy || (!dirty && !needsAccounting) || conflict}>{busy ? 'Сохраняем…' : !dirty && needsAccounting ? 'Учесть в отчётах' : 'Применить изменения'}</button></footer>
    </form>
  </WorkspaceDialog>;
}
