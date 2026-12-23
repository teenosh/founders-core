'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { WorkspaceDialog } from './workspace-dialog';
import { requestJson } from './api-client';
import { DashboardPeriod, periodQuery, type PeriodChoice } from './dashboard-period';
import { PAYMENT_METHOD_LABELS } from './sale-payment-builder';
import type { BonusExpectation, OperationDetailData, OperationPaymentPart, OutstandingOperation, SessionUser, TaxPeriod, TaxSettings } from './types';
type HistoricalTotals = { rowCount: number; revenue: number | null; cost: number | null; accrued: number | null; profit: number | null; paid: null };
export type SimpleFinanceData = {
  accountingMode: 'simple';
  summary: { revenue: number; returns: number; netRevenue: number; cost: number; grossProfit: number; bankFees: number; expenses: number; taxAccrued: number; taxPaid: number; bonusIncome: number; netProfit: number; receivable: number; payable: number; combinedNetProfit: number; historicalTaxPaymentsUnknown: boolean };
  performance: Array<{ day: string; revenue: number; returns: number; cost: number; expenses: number; bankFees: number; tax: number; profit: number }>;
  outstanding: OutstandingOperation[]; bonusExpectations: BonusExpectation[];
  tax: { settings: TaxSettings; current: TaxPeriod; periods: TaxPeriod[] };
  legacyHistory: { report: null | { totals: HistoricalTotals }; sources: Array<{ id: string; name: string }> };
};
export function financeMoney(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value) + '\u00a0₸';
}
const money = financeMoney;
function shortDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', timeZone: 'Asia/Almaty' }).format(date) : value;
}
function localNow() { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
const operationLabels: Record<string, string> = { sale: 'Продажа', purchase: 'Закупка', expense: 'Расход', return: 'Возврат' };
const bonusLabels: Record<string, string> = { waiting_payment: 'Ждёт оплаты', pending: 'Ожидается', partial: 'Пришла часть', received: 'Получен', missing: 'Пока не поступил', shortfall: 'Пришла часть', excess: 'Больше ожидания', cancelled: 'Отменён', reversal_pending: 'Ожидается возврат', reversed: 'Возвращён' };
export function FinanceSummary({ data }: { data: SimpleFinanceData }) {
  const current = data.summary, history = data.legacyHistory?.report?.totals;
  const hasHistory = Boolean(history?.rowCount);
  return <><section className="module-summary finance-summary" aria-label="Финансовые показатели">
    <article className="finance-balance"><span>Чистая прибыль</span><strong className={current.combinedNetProfit < 0 ? 'negative' : 'positive'}>{money(current.combinedNetProfit)}</strong><small>{hasHistory ? 'Сайт и принятая история — по одному разу' : 'По фактам сайта'}</small></article>
    <article><span>Выручка сайта</span><strong>{money(current.netRevenue)}</strong><small>Возвраты: {money(current.returns)}</small></article>
    <article><span>Расходы сайта</span><strong>{money(current.expenses)}</strong><small>Комиссии отдельно: {money(current.bankFees)}</small></article>
    <article><span>Налог начислен на сайте</span><strong>{money(current.taxAccrued)}</strong><small>Фактически уплачено: {money(current.taxPaid)}</small></article>
  </section><section className="panel"><div className="panel-heading"><h2>Из чего складывается прибыль</h2></div><div className="table-scroll"><table className="finance-table"><thead><tr><th>Источник</th><th>Выручка</th><th>Себестоимость</th><th>Комиссии</th><th>Расходы</th><th>Налог начислен</th><th>Чистая прибыль</th></tr></thead><tbody>
    <tr><td>Продажи на сайте</td><td>{money(current.netRevenue)}</td><td>{money(current.cost)}</td><td>{money(current.bankFees)}</td><td>{money(current.expenses)}</td><td>{money(current.taxAccrued)}</td><td>{money(current.netProfit)}</td></tr>
    {hasHistory && <tr><td>История из Excel · {history!.rowCount} записей</td><td>{money(history!.revenue)}</td><td>{money(history!.cost)}</td><td title="Отдельно в источнике не записаны">—</td><td title="Отдельно в источнике не записаны">—</td><td>{money(history!.accrued)}</td><td>{money(history!.profit)}</td></tr>}
  </tbody></table></div><p className="panel-note">Прибыль сайта: выручка − себестоимость − комиссии − расходы − начисленный налог + фактически полученные бонусы ({money(current.bonusIncome)}). Уплата налога не вычитается повторно.</p>{hasHistory && <p className="panel-note">Историческая прибыль сохранена как записана. Пропуски не заменены нулями; исторические уплаты налога неизвестны. Подробности старых записей — в разделе «Продажи».</p>}</section></>;
}
export function FinancePanel({ user }: { user: SessionUser }) {
  const [data, setData] = useState<SimpleFinanceData | null>(null);
  const [period, setPeriod] = useState<PeriodChoice>({ mode: 'all' });
  const [view, setView] = useState<'overview' | 'tax' | 'expenses'>('overview');
  const [expenseOpen, setExpenseOpen] = useState(false), [payment, setPayment] = useState<OutstandingOperation | null>(null);
  const [loading, setLoading] = useState(user.canViewFinance), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  function clearView() { setLoading(true); setError(''); setData(null); }
  const query = periodQuery(period), refresh = async () => { clearView(); setRevision(value => value + 1); };
  useEffect(() => {
    if (!user.canViewFinance) return;
    const controller = new AbortController();
    requestJson<SimpleFinanceData>('/api/finance?' + query, { signal: controller.signal }).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить финансы'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [user.canViewFinance, query, revision]);
  if (!user.canViewFinance) return <section className="panel access-denied"><h1>Деньги</h1><p>Финансовые суммы защищены уровнем доступа.</p></section>;
  return <><section className="page-heading"><div><h1>Деньги</h1><p className="heading-copy">Прибыль, налоги и расходы.</p></div><button className="primary-button" onClick={() => setExpenseOpen(true)}>＋ Записать расход</button></section><DashboardPeriod value={period} onChange={next => { if (periodQuery(next) !== query) { clearView(); setPeriod(next); } }} />
    <nav className="section-tabs" aria-label="Разделы учёта денег">{([['overview', 'Прибыль'], ['tax', 'Налоги'], ['expenses', 'Расходы']] as const).map(([id, label]) => <button key={id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>{label}</button>)}</nav>
    {loading && <section className="panel loading-panel">Загружаем финансовые показатели…</section>}{error && <section className="panel"><p className="form-error" role="alert">{error}</p><button className="secondary-button" onClick={refresh}>Повторить</button></section>}
    {data && <>{view === 'overview' && <><FinanceSummary data={data} /><section className="panel debt-panel"><div className="panel-heading"><h2>Ожидает оплаты</h2><span className="muted">К получению {money(data.summary.receivable)} · к оплате {money(data.summary.payable)}</span></div>{data.outstanding.length ? <div className="debt-list">{data.outstanding.map(item => <div className="debt-row" key={item.id}><div><b>{item.number}</b><strong>{item.clientName}</strong><small>{operationLabels[item.type] || item.type}{item.dueAt ? ' · до ' + shortDate(item.dueAt) : ''}</small></div><div><span>{money(item.outstanding)}</span><small>из {money(item.totalAmount)}</small></div><button className="row-action" onClick={() => setPayment(item)}>{item.type === 'sale' ? 'Принять оплату' : 'Записать оплату'}</button></div>)}</div> : <div className="empty-state"><span>Нет неоплаченных операций</span></div>}</section>
      {data.bonusExpectations.length > 0 && <details className="panel"><summary>Ожидаемые бонусы · {data.bonusExpectations.length}</summary><p className="panel-note">Ожидания не увеличивают прибыль.</p><div className="table-scroll"><table className="finance-table"><thead><tr><th>Документ</th><th>Клиент</th><th>Ожидалось</th><th>Получено</th><th>Статус</th></tr></thead><tbody>{data.bonusExpectations.map(item => <tr key={item.id}><td>{item.number}</td><td>{item.clientName}</td><td>{money(item.expectedAmount)}</td><td>{money(item.receivedAmount)}</td><td>{bonusLabels[item.status] || item.status}</td></tr>)}</tbody></table></div></details>}</>}
      {view === 'tax' && <TaxPanel data={data} user={user} onChanged={refresh} />}
      {view === 'expenses' && <section className="panel"><div className="panel-heading"><h2>Расходы за выбранный период</h2></div><p className="panel-note">Общие расходы и расходы по продажам. Комиссии банка отдельно.</p><div className="module-summary"><article><span>Расходы</span><strong>{money(data.summary.expenses)}</strong></article><article><span>Комиссии</span><strong>{money(data.summary.bankFees)}</strong></article></div><div className="table-scroll"><table className="finance-table"><thead><tr><th>Дата</th><th>Расходы</th><th>Комиссии</th></tr></thead><tbody>{data.performance.filter(day => day.expenses || day.bankFees).map(day => <tr key={day.day}><td>{shortDate(day.day + 'T12:00:00Z')}</td><td>{money(day.expenses)}</td><td>{money(day.bankFees)}</td></tr>)}</tbody></table></div>{!data.performance.some(day => day.expenses || day.bankFees) && <div className="empty-state"><span>За этот период расходы не записаны</span></div>}</section>}
    </>}{expenseOpen && <ExpenseForm onClose={() => setExpenseOpen(false)} onSaved={async () => { setExpenseOpen(false); await refresh(); }} />}{payment && <PaymentModal operation={payment} onClose={() => setPayment(null)} onPaid={async () => { setPayment(null); await refresh(); }} />}</>;
}
function ExpenseForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [category, setCategory] = useState(''), [amount, setAmount] = useState(''), [occurredAt, setOccurredAt] = useState(localNow), [note, setNote] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const busy = useRef(false), requestKey = useRef(crypto.randomUUID());
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy.current) return; busy.current = true; setSaving(true); setError('');
    try { const value = Number(amount); if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Укажите сумму расхода в целых тенге, больше нуля');
      await requestJson('/api/operations', { method: 'POST', body: JSON.stringify({ type: 'expense', status: 'paid', amount: value, category, note, occurredAt: new Date(occurredAt).toISOString(), requestKey: requestKey.current }) }); await onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось записать расход'); } finally { busy.current = false; setSaving(false); }
  }
  return <WorkspaceDialog title="Записать расход" context="Деньги" busy={saving} onClose={onClose}><form className="entity-form" onSubmit={save} onChangeCapture={() => { requestKey.current = crypto.randomUUID(); }}>
    <label className="wide"><span>За что заплатили</span><input value={category} onChange={event => setCategory(event.target.value)} required disabled={saving} /></label><label><span>Сумма в целых тенге</span><input type="number" min="1" step="1" inputMode="numeric" value={amount} onChange={event => setAmount(event.target.value.replace(/\D/g, ''))} required disabled={saving} /></label><label><span>Когда оплачен расход</span><input type="datetime-local" value={occurredAt} onChange={event => setOccurredAt(event.target.value)} required disabled={saving} /></label><label className="wide"><span>Комментарий</span><textarea value={note} onChange={event => setNote(event.target.value)} disabled={saving} /></label><p className="panel-note wide">Расход уменьшит прибыль. Остатки товаров не изменятся.</p>{error && <p className="form-error wide" role="alert">{error}</p>}<div className="entity-form-actions"><button type="button" className="secondary-button" data-dialog-dismiss disabled={saving}>Отмена</button><button className="primary-button" disabled={saving}>{saving ? 'Сохраняем…' : 'Сохранить'}</button></div>
  </form></WorkspaceDialog>;
}

function periodLabel(period: TaxPeriod) {
  const start = new Date(`${period.periodStart}T00:00:00`);
  const half = start.getMonth() < 6 ? 'Январь — июнь' : 'Июль — декабрь';
  return `${half} ${start.getFullYear()}`;
}

export function TaxPanel({ data, user, onChanged }: { data: SimpleFinanceData; user: SessionUser; onChanged: () => Promise<void> }) {
  const current = data.tax.current;
  const [mode, setMode] = useState<'idle' | 'payment' | 'settings'>('idle');
  const [amount, setAmount] = useState(String(Math.max(0, current?.payable || 0)));
  const [rate, setRate] = useState(String(data.tax.settings.ratePercent));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const taxPaymentRequestKey = useRef(`tax-payment:${crypto.randomUUID()}`);
  const savingRef = useRef(false);

  async function saveSettings(event: FormEvent) {
    event.preventDefault(); if (savingRef.current) return; savingRef.current = true; setSaving(true); setError('');
    try {
      await requestJson('/api/tax/settings', {
        method: 'PATCH',
        body: JSON.stringify({ label: data.tax.settings.label, ratePercent: Number(rate.replace(',', '.')) }),
      });
      setMode('idle'); await onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить ставку'); }
    finally { savingRef.current = false; setSaving(false); }
  }

  async function savePayment(event: FormEvent) {
    event.preventDefault(); if (savingRef.current) return; savingRef.current = true; setSaving(true); setError('');
    try {
      await requestJson('/api/finance/tax-payments', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(amount.replace(',', '.')), periodStart: current.periodStart, requestKey: taxPaymentRequestKey.current }),
      });
      setMode('idle'); await onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось записать уплату'); }
    finally { savingRef.current = false; setSaving(false); }
  }

  return <section className="panel tax-panel">
    <div className="tax-panel-head">
      <div><p className="eyebrow">Ставка {data.tax.settings.ratePercent}%</p><h2>Начисления и уплаты</h2><p>Начисление уменьшает прибыль. Фактическая уплата фиксируется отдельно и не вычитается из прибыли повторно.</p></div>
      <div className="heading-actions"><button className="secondary-button" onClick={() => { setMode(mode === 'settings' ? 'idle' : 'settings'); setError(''); }} disabled={saving || !['owner', 'admin'].includes(user.role)}>Ставка {data.tax.settings.ratePercent}%</button><button className="primary-button" disabled={saving} onClick={() => { if (mode !== 'payment') taxPaymentRequestKey.current = `tax-payment:${crypto.randomUUID()}`; setAmount(String(Math.max(0, current.payable))); setMode(mode === 'payment' ? 'idle' : 'payment'); setError(''); }}>Записать уплату</button></div>
    </div>
    <div className="tax-current">
      <div><span>Текущий период</span><strong>{periodLabel(current)}</strong></div>
      <div><span>Налоговая база</span><strong>{money(current.taxableBase)}</strong></div>
      <div><span>Начислено</span><strong>{money(current.accrued)}</strong></div>
      <div><span>Уплачено</span><strong className="positive">{money(current.paid)}</strong></div>
      <div className={current.payable > 0 ? 'tax-due' : 'tax-clear'}><span>{current.payable < 0 ? 'Переплата' : 'К уплате'}</span><strong>{money(Math.abs(current.payable))}</strong></div>
    </div>
    {mode !== 'idle' && <WorkspaceDialog title={mode === 'settings' ? 'Ставка налога' : 'Записать фактическую уплату'} context="Налоги" busy={saving} onClose={() => setMode('idle')}>
    {mode === 'settings' && <form className="tax-inline-form" onSubmit={saveSettings}><label><span>Ставка для новых продаж</span><div className="input-suffix"><input inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value.replace(/[^\d.,]/g, ''))} required /><b>%</b></div><small>Уже созданные продажи сохранят свою ставку.</small></label><button className="primary-button" disabled={saving}>{saving ? 'Сохраняем…' : 'Сохранить ставку'}</button></form>}
    {mode === 'payment' && <form className="tax-inline-form" onSubmit={savePayment} onChangeCapture={() => { taxPaymentRequestKey.current = `tax-payment:${crypto.randomUUID()}`; }}><label><span>Сумма уплаты</span><div className="input-suffix"><input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/g, ''))} required /><b>₸</b></div><small>Записывайте только фактически уплаченную сумму.</small></label><button className="primary-button" disabled={saving}>{saving ? 'Записываем…' : 'Подтвердить уплату'}</button></form>}
    {error && <div className="form-error">{error}</div>}
    </WorkspaceDialog>}
    {!!data.legacyHistory?.report?.totals.rowCount && <p className="panel-note">В принятой истории начислено {money(data.legacyHistory.report.totals.accrued)}. Уплаты неизвестны, поэтому исторический остаток к уплате не вычисляется.</p>}<div className="tax-periods"><div className="tax-period-row tax-period-header"><span>Период</span><span>База</span><span>Начислено</span><span>Уплачено</span><span>Остаток</span></div>{data.tax.periods.map((period) => <div className="tax-period-row" key={period.periodStart}><strong>{periodLabel(period)}</strong><span>{money(period.taxableBase)}</span><span>{money(period.accrued)}</span><span>{money(period.paid)}</span><b className={period.payable > 0 ? 'negative' : 'positive'}>{period.payable < 0 ? `Переплата ${money(Math.abs(period.payable))}` : money(period.payable)}</b></div>)}</div>
  </section>;
}

function PaymentModal({ operation, onClose, onPaid }: { operation: OutstandingOperation; onClose: () => void; onPaid: () => Promise<void> }) {
  const [amount, setAmount] = useState(String(operation.outstanding));
  const [actualReceivedAmount, setActualReceivedAmount] = useState(String(operation.outstanding));
  const [paymentParts, setPaymentParts] = useState<OperationPaymentPart[]>([]);
  const [paymentPartId, setPaymentPartId] = useState('');
  const [detailLoading, setDetailLoading] = useState(operation.type === 'sale');
  const [detailLoadFailed, setDetailLoadFailed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const requestKey = useRef(`operation-payment:${crypto.randomUUID()}`);
  const incoming = operation.type === 'sale';
  const selectedPart = paymentParts.find((part) => part.id === paymentPartId) || null;
  const unplannedRemaining = Math.max(0, operation.outstanding - paymentParts.reduce(
    (sum, part) => sum + Math.max(0, part.customerAmount - part.paidCustomerAmount), 0,
  ));

  function expectedNet(part: OperationPaymentPart, gross: number) {
    const fee = part.customerAmount > 0 ? part.expectedFeeAmount * gross / part.customerAmount : 0;
    return Math.round(Math.max(0, gross - fee) * 100) / 100;
  }

  function choosePart(part: OperationPaymentPart | null) {
    setPaymentPartId(part?.id || '');
    const gross = part ? Math.max(0, part.customerAmount - part.paidCustomerAmount) : unplannedRemaining;
    setAmount(String(gross));
    setActualReceivedAmount(String(part ? expectedNet(part, gross) : gross).replace('.', ','));
  }

  useEffect(() => {
    if (!incoming) return;
    let cancelled = false;
    requestJson<OperationDetailData>(`/api/operations/${operation.id}`)
      .then((detail) => {
        if (cancelled) return;
        const pending = detail.paymentParts.filter((part) => part.status !== 'received');
        setPaymentParts(pending);
        const first = pending[0] || null;
        const plannedRemaining = pending.reduce(
          (sum, part) => sum + Math.max(0, part.customerAmount - part.paidCustomerAmount), 0,
        );
        const remainder = Math.max(0, operation.outstanding - plannedRemaining);
        setPaymentPartId(first?.id || '');
        const gross = first ? Math.max(0, first.customerAmount - first.paidCustomerAmount) : remainder || operation.outstanding;
        setAmount(String(gross));
        setActualReceivedAmount(String(first ? expectedNet(first, gross) : gross).replace('.', ','));
      })
      .catch((caught) => { if (!cancelled) { setDetailLoadFailed(true); setError(caught instanceof Error ? caught.message : 'Не удалось загрузить план оплаты'); } })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [incoming, operation.id, operation.outstanding]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current || detailLoading || detailLoadFailed) return;
    savingRef.current = true; setSaving(true); setError('');
    try {
      const gross = Number(amount.replace(',', '.') || 0);
      const partRemaining = selectedPart ? selectedPart.customerAmount - selectedPart.paidCustomerAmount : unplannedRemaining;
      if (incoming && gross > partRemaining) throw new Error(`В выбранной части осталось ${money(partRemaining)}`);
      await requestJson(`/api/operations/${operation.id}/payments`, {
        method: 'POST', body: JSON.stringify({
          amount: gross,
          actualReceivedAmount: incoming ? Number(actualReceivedAmount.replace(',', '.') || 0) : undefined,
          paymentPartId: selectedPart?.id || null,
          note, requestKey: requestKey.current,
        }),
      });
      await onPaid();
    }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось провести оплату'); }
    finally { savingRef.current = false; setSaving(false); }
  }
  const feeBearing = selectedPart && !['cash', 'bank_transfer', 'legacy'].includes(selectedPart.methodCode);
  return <WorkspaceDialog title={incoming ? 'Принять оплату' : 'Провести оплату'} context={operation.number} busy={saving} onClose={onClose}><p className="modal-copy">{operation.clientName} · осталось {money(operation.outstanding)}</p><form onSubmit={submit} className="payment-form" onChangeCapture={() => { requestKey.current = `operation-payment:${crypto.randomUUID()}`; }}>
    {incoming && paymentParts.length > 0 && <label className="wide"><span>Какую часть оплаты закрываем</span><select value={paymentPartId} onChange={(event) => choosePart(paymentParts.find((part) => part.id === event.target.value) || null)} disabled={saving || detailLoading || detailLoadFailed}>{paymentParts.map((part) => <option key={part.id} value={part.id}>{String(part.position).padStart(2, '0')} · {PAYMENT_METHOD_LABELS[part.methodCode]} · осталось {money(part.customerAmount - part.paidCustomerAmount)}</option>)}{unplannedRemaining > 0 && <option value="">Другая оплата · {money(unplannedRemaining)}</option>}</select></label>}
    <label><span>{incoming ? 'Заплатил покупатель' : 'Сумма платежа'}</span><div className="input-suffix"><input inputMode="decimal" value={amount} onChange={(event) => { const next = event.target.value.replace(/[^\d.,]/g, ''); setAmount(next); if (selectedPart && !feeBearing) setActualReceivedAmount(next); else if (selectedPart) setActualReceivedAmount(String(expectedNet(selectedPart, Number(next.replace(',', '.') || 0))).replace('.', ',')); }} required disabled={saving || detailLoading || detailLoadFailed} /><b>₸</b></div></label>
    {incoming && <label><span>Фактически поступило</span><div className="input-suffix"><input inputMode="decimal" value={actualReceivedAmount} onChange={(event) => setActualReceivedAmount(event.target.value.replace(/[^\d.,]/g, ''))} required disabled={saving || detailLoading || detailLoadFailed || Boolean(selectedPart && !feeBearing)} /><b>₸</b></div><small>{selectedPart ? `${PAYMENT_METHOD_LABELS[selectedPart.methodCode]} · разница станет комиссией банка` : 'Для обычной оплаты суммы совпадают'}</small></label>}
    <label className="wide"><span>Комментарий</span><textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} disabled={saving} /></label>{error && <div className="form-error wide">{error}</div>}<div className="modal-actions wide"><button type="button" className="secondary-button" data-dialog-dismiss onClick={onClose} disabled={saving}>Отмена</button><button className="primary-button" disabled={saving || detailLoading || detailLoadFailed || !amount || (incoming && !actualReceivedAmount)}>{saving ? 'Проводим…' : 'Провести платёж'}</button></div></form></WorkspaceDialog>;
}
