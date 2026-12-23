'use client';

import { FormEvent, useMemo, useRef, useState } from 'react';
import { WorkspaceDialog } from './workspace-dialog';
import { requestJson } from './api-client';
import { PAYMENT_METHOD_LABELS, suggestedPaymentRate } from './sale-payment-builder';
import type { BankInboxData, BankInboxEvent, BankInboxOperation, BonusExpectation, FinancialAccount, OperationDetailData, OperationPaymentPart, PaymentMethodCode } from './types';

function money(value: number) {
  return `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;
}

function dateTime(value: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function bankLabel(code: string) {
  if (code === 'kaspi_pay') return 'Kaspi Pay';
  if (code === 'kaspi_gold') return 'Kaspi Gold';
  if (code === 'freedom_business') return 'Freedom Бизнес';
  if (code === 'freedom') return 'Freedom';
  return code;
}

function deviceIsOnline(lastSeenAt: string | null) {
  return Boolean(lastSeenAt && Date.now() - new Date(lastSeenAt).getTime() < 5 * 60_000);
}

export function BankInboxPanel({
  data, accounts, canCreateDevice, onChanged,
}: {
  data: BankInboxData;
  accounts: FinancialAccount[];
  canCreateDevice: boolean;
  onChanged: () => Promise<void>;
}) {
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState('Мой Android');
  const [pairingToken, setPairingToken] = useState('');
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState('');
  const [error, setError] = useState('');
  const [devicesOpen, setDevicesOpen] = useState(() => !data.devices.some((device) => device.active));
  const pending = useMemo(() => data.events.filter((item) => item.status === 'pending'), [data.events]);
  const history = useMemo(() => data.events.filter((item) => item.status !== 'pending').slice(0, 8), [data.events]);
  const activeDevices = data.devices.filter((device) => device.active);
  const onlineDevices = activeDevices.filter((device) => deviceIsOnline(device.lastSeenAt));

  async function createDevice() {
    setCreating(true); setError('');
    try {
      const result = await requestJson('/api/bank-devices', {
        method: 'POST', body: JSON.stringify({ name: deviceName }),
      });
      setPairingToken(result.token);
      await onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось подключить телефон'); }
    finally { setCreating(false); }
  }

  async function revokeDevice(id: string, name: string) {
    if (!window.confirm(`Отключить «${name}»? Приложение на этом телефоне сразу потеряет доступ.`)) return;
    setRevoking(id); setError('');
    try { await requestJson(`/api/bank-devices/${id}`, { method: 'DELETE', body: '{}' }); await onChanged(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось отключить телефон'); }
    finally { setRevoking(''); }
  }

  async function copyPairingToken() {
    try { await navigator.clipboard.writeText(pairingToken); }
    catch { setError('Не удалось скопировать токен. Выделите его вручную.'); }
  }

  return <section className="panel bank-inbox-panel">
    <div className="bank-inbox-head">
      <div><p className="eyebrow">Требуют проверки</p><h2>Банковские входящие</h2><p>Уведомления Kaspi и Freedom сначала попадают сюда. Баланс изменится только после подтверждения.</p></div>
      <div className="bank-inbox-counter"><strong>{pending.length}</strong><span>ждут проверки</span></div>
    </div>

    <details className="bank-device-settings" open={devicesOpen} onToggle={(event) => setDevicesOpen(event.currentTarget.open)}>
      <summary><span>Телефоны-сборщики <em className={onlineDevices.length ? 'online' : 'offline'}>{onlineDevices.length ? `${onlineDevices.length} на связи` : 'нет связи'}</em></span><b>{activeDevices.length}</b></summary>
      <div className="bank-device-strip">
        <div className="bank-device-list">{data.devices.length ? data.devices.map((device) => { const online = device.active && deviceIsOnline(device.lastSeenAt); return <span key={device.id} className={online ? 'online' : device.active ? 'offline' : 'revoked'}><i /><b>{device.name}</b><small>{!device.active ? 'отключён' : online ? `на связи · ${dateTime(device.lastSeenAt!)}` : device.lastSeenAt ? `не в сети · был ${dateTime(device.lastSeenAt)}` : 'ещё не подключён'}</small>{canCreateDevice && device.active && <button type="button" onClick={() => revokeDevice(device.id, device.name)} disabled={revoking === device.id}>{revoking === device.id ? '…' : 'Отключить'}</button>}</span>; }) : <p>Телефон пока не подключён.</p>}</div>
        {canCreateDevice && <div className="bank-device-create"><a className="secondary-button apk-download" href="/downloads/Founders-Collector.apk" download>↓ Скачать APK</a><input value={deviceName} onChange={(event) => setDeviceName(event.target.value)} placeholder="Название телефона" /><button className="secondary-button" onClick={createDevice} disabled={creating}>{creating ? 'Создаём…' : '＋ Создать токен'}</button></div>}
      </div>
    </details>

    {pairingToken && <div className="pairing-token-card"><div><span>Одноразовый показ токена</span><strong>{pairingToken}</strong><small>Вставь его в Founders Collector. На сайте он больше не будет показан.</small></div><button className="primary-button" onClick={copyPairingToken}>Копировать</button></div>}
    {error && <div className="form-error">{error}</div>}

    <div className="bank-inbox-list">
      {pending.map((item) => <article className="bank-event" key={item.id}>
        <div className={`bank-event-mark ${item.bankCode}`}><span>{item.bankCode.startsWith('kaspi') ? 'K' : 'F'}</span><small>{bankLabel(item.bankCode)}</small></div>
        <div className="bank-event-copy"><strong>{item.merchant || item.title || 'Операция без получателя'}</strong><span>{item.text || item.title || 'Текст уведомления отсутствует'}</span><small>{dateTime(item.occurredAt)} · {item.deviceName}</small></div>
        <b className={item.direction === 'income' ? 'positive' : 'negative'}>{item.direction === 'income' ? '+' : '−'}{money(item.amount)}</b>
        <button className="row-action" onClick={() => setReviewing(reviewing === item.id ? null : item.id)}>{reviewing === item.id ? 'Свернуть' : 'Разобрать'}</button>
        {reviewing === item.id && <BankReviewForm key={item.id} onCancel={() => setReviewing(null)} event={item} accounts={accounts} operations={data.operations} bonusExpectations={data.bonusExpectations} onDone={async () => { setReviewing(null); await onChanged(); }} />}
      </article>)}
      {!pending.length && <div className="empty-state bank-empty"><strong>Очередь чистая</strong><span>{data.devices.length ? 'Новые банковские уведомления появятся здесь автоматически.' : 'Подключи Android-приложение, чтобы начать сбор операций.'}</span></div>}
    </div>

    {!!history.length && <details className="bank-inbox-history"><summary>Последние обработанные · {history.length}</summary><div>{history.map((item) => <span key={item.id}><b>{item.status === 'confirmed' ? item.movementNumber : 'Игнорировано'}</b><strong>{item.operationNumber || item.merchant || bankLabel(item.bankCode)}</strong><small>{item.accountName || 'Не проведено'} · {money(item.amount)}</small></span>)}</div></details>}
  </section>;
}

function BankReviewForm({ event, accounts, operations, bonusExpectations, onDone, onCancel }: {
  event: BankInboxEvent;
  accounts: FinancialAccount[];
  operations: BankInboxOperation[];
  bonusExpectations: BonusExpectation[];
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const suggested = accounts.find((item) => item.name === event.suggestedAccountName)
    || accounts.find((item) => event.bankCode.startsWith('kaspi') ? item.name === 'Каспи Gold' : item.name === 'Freedom')
    || accounts[0];
  const [direction, setDirection] = useState<'income' | 'expense'>(event.direction);
  const [accountId, setAccountId] = useState(suggested?.id || '');
  const [operationId, setOperationId] = useState('');
  const [paymentPartId, setPaymentPartId] = useState('');
  const [operationPaymentParts, setOperationPaymentParts] = useState<OperationPaymentPart[]>([]);
  const [partsLoading, setPartsLoading] = useState(false);
  const operationRequest = useRef(0);
  const isCashback = event.suggestedAccountName === 'Freedom Бонусы';
  const [bonusExpectationId, setBonusExpectationId] = useState('');
  const inferredPaymentMethod: PaymentMethodCode = event.bankCode === 'kaspi_pay'
    ? 'kaspi_invoice' : event.bankCode === 'freedom_business' || event.suggestedAccountName === 'Freedom Бизнес'
      ? 'freedom_qr' : 'bank_transfer';
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>(inferredPaymentMethod);
  const [productCode, setProductCode] = useState('0-0-24');
  const [customerAmount, setCustomerAmount] = useState(String(Number.isInteger(event.amount) ? event.amount : Math.ceil(event.amount)));
  const [installmentMonths, setInstallmentMonths] = useState('24');
  const [installmentRatePercent, setInstallmentRatePercent] = useState('10.35');
  const [cashbackRatePercent, setCashbackRatePercent] = useState('1');
  const [category, setCategory] = useState(isCashback ? 'Freedom кешбэк' : event.direction === 'income' ? 'Банковское поступление' : 'Покупки и расходы');
  const [note, setNote] = useState(event.merchant || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const candidates = useMemo(() => operations
    .filter((item) => (direction === 'income' ? item.type === 'sale' : ['purchase', 'expense', 'return'].includes(item.type)))
    .filter((item) => item.type === 'sale' ? item.outstanding >= event.amount : Number.isInteger(event.amount) && item.outstanding >= event.amount)
    .sort((left, right) => Number(right.outstanding === event.amount) - Number(left.outstanding === event.amount)),
  [direction, event.amount, operations]);
  const bonusCandidates = useMemo(() => [...bonusExpectations]
    .filter((item) => direction === 'expense'
      ? item.sourceKind === 'freedom_qr_sale' && item.receivedAmount > 0
      : item.remainingAmount > 0 && item.status !== 'waiting_payment')
    .sort((left, right) => Number(right.remainingAmount === event.amount) - Number(left.remainingAmount === event.amount)
      || new Date(left.dueAt || left.occurredAt).getTime() - new Date(right.dueAt || right.occurredAt).getTime()),
  [bonusExpectations, direction, event.amount]);

  function applyPaymentPart(part: OperationPaymentPart | null, operation: BankInboxOperation) {
    setPaymentPartId(part?.id || '');
    if (!part) {
      setCustomerAmount(String(operation.outstanding));
      return;
    }
    const remaining = Math.max(0, part.customerAmount - part.paidCustomerAmount);
    setPaymentMethod(part.methodCode);
    if (part.productCode || typeof part.calculation.campaignCode === 'string') {
      setProductCode(part.productCode || String(part.calculation.campaignCode));
    }
    setCustomerAmount(String(remaining));
    if (part.accountId) setAccountId(part.accountId);
    if (part.installmentMonths) setInstallmentMonths(String(part.installmentMonths));
    const rate = part.calculation.installmentRatePercent;
    if (typeof rate === 'number') setInstallmentRatePercent(String(rate));
    const cashbackRate = part.calculation.cashbackRatePercent;
    if (typeof cashbackRate === 'number') setCashbackRatePercent(String(cashbackRate));
  }

  function changePaymentMethod(method: PaymentMethodCode) {
    setPaymentMethod(method);
    if (method === 'freedom_installment') {
      setInstallmentMonths('24');
      setInstallmentRatePercent(suggestedPaymentRate(method, '24'));
    } else if (method === 'freedom_credit') {
      setInstallmentMonths('24');
      setInstallmentRatePercent(suggestedPaymentRate(method, '24'));
    } else if (method === 'kaspi_installment') {
      setProductCode('0-0-24');
      setInstallmentMonths('24');
      setInstallmentRatePercent(suggestedPaymentRate(method, '24', '0-0-24'));
    } else if (method === 'kaspi_credit') {
      setInstallmentRatePercent(suggestedPaymentRate(method, installmentMonths));
    }
  }

  function changeInstallmentMonths(months: string) {
    setInstallmentMonths(months);
    setInstallmentRatePercent(suggestedPaymentRate(paymentMethod, months, productCode));
  }

  function changeKaspiCampaign(campaign: string) {
    setProductCode(campaign);
    const allowedTerms = campaign === '0-0-12' ? ['3', '6', '12'] : ['3', '6', '12', '24'];
    const months = allowedTerms.includes(installmentMonths) ? installmentMonths : allowedTerms.at(-1)!;
    setInstallmentMonths(months);
    setInstallmentRatePercent(suggestedPaymentRate('kaspi_installment', months, campaign));
  }

  async function selectOperation(id: string) {
    const requestId = ++operationRequest.current;
    setOperationId(id);
    setPaymentPartId('');
    setOperationPaymentParts([]);
    const operation = operations.find((item) => item.id === id);
    if (!operation) return;
    const linkedDirection = operation.type === 'sale' ? 'income' : 'expense';
    setDirection(linkedDirection);
    setCategory(linkedDirection === 'income' ? 'Оплата продажи' : 'Оплата документа');
    if (operation.type !== 'sale') return;
    setCustomerAmount(String(operation.outstanding));
    setPartsLoading(true);
    try {
      const detail = await requestJson<OperationDetailData>(`/api/operations/${operation.id}`);
      if (operationRequest.current !== requestId) return;
      const pending = detail.paymentParts.filter((part) => part.status !== 'received');
      setOperationPaymentParts(pending);
      applyPaymentPart(pending[0] || null, operation);
    } catch (caught) {
      if (operationRequest.current === requestId) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить план оплаты');
    } finally {
      if (operationRequest.current === requestId) setPartsLoading(false);
    }
  }

  async function confirm(eventSubmit: FormEvent) {
    eventSubmit.preventDefault(); setSaving(true); setError('');
    try {
      const selectedBonus = bonusExpectations.find((item) => item.id === bonusExpectationId);
      if (isCashback && !selectedBonus) throw new Error('Выберите, к какому ожидаемому Freedom-бонусу относится уведомление');
      await requestJson(`/api/bank-inbox/${event.id}/review`, {
        method: 'POST', body: JSON.stringify({
          action: 'confirm', direction, accountId, operationId: operationId || null,
          customerAmount: operationId ? Number(customerAmount || 0) : null,
          paymentPartId: operationId ? paymentPartId || null : null,
          paymentMethod: operationId ? paymentMethod : null,
          productCode: operationId ? productCode : null,
          installmentMonths: Number(installmentMonths || 0) || null,
          installmentRatePercent: Number(installmentRatePercent.replace(',', '.') || 0),
          invoiceRatePercent: 0.95, serviceVatPercent: 16,
          cashbackRatePercent: Number(cashbackRatePercent.replace(',', '.') || 0),
          bonusPurchaseId: selectedBonus?.sourceKind === 'purchase' ? selectedBonus.id : null,
          bonusPaymentPartId: selectedBonus?.sourceKind === 'freedom_qr_sale' ? selectedBonus.paymentPartId : null,
          category, note,
        }),
      });
      await onDone();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось провести операцию'); }
    finally { setSaving(false); }
  }

  async function ignore() {
    if (!window.confirm('Игнорировать это уведомление? Оно не изменит баланс и уйдёт из очереди.')) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/bank-inbox/${event.id}/review`, {
        method: 'POST', body: JSON.stringify({ action: 'ignore' }),
      });
      await onDone();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось игнорировать уведомление'); }
    finally { setSaving(false); }
  }

  return <WorkspaceDialog title={`${event.direction === 'income' ? 'Поступление' : 'Списание'} · ${money(event.amount)}`} context={`${bankLabel(event.bankCode)} · ${event.merchant || 'Уведомление банка'}`} busy={saving} onClose={onCancel} wide><form className="bank-review-form" onSubmit={confirm}>
    <label><span>Тип</span><select value={direction} disabled={Boolean(operationId) || isCashback} onChange={(e) => { const next = e.target.value as 'income' | 'expense'; setDirection(next); setOperationId(''); setCategory(next === 'income' ? 'Банковское поступление' : 'Покупки и расходы'); }}><option value="expense">Списание</option><option value="income">Поступление</option></select></label>
    <label><span>Счёт</span><select value={accountId} onChange={(e) => setAccountId(e.target.value)} required disabled={isCashback}>{accounts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    {isCashback ? <label className="bank-document-field"><span>{direction === 'expense' ? 'Какой Freedom-кешбэк вернул банк' : 'К какому ожиданию отнести фактический бонус'}</span><select value={bonusExpectationId} onChange={(e) => setBonusExpectationId(e.target.value)} required><option value="">Выберите ожидаемый бонус</option>{bonusCandidates.map((item) => <option value={item.id} key={item.id}>{item.sourceKind === 'purchase' ? 'Закупка' : 'Freedom QR'} · {item.number} · {item.clientName} · {direction === 'expense' ? `получено ${money(item.receivedAmount)}` : `ожидается ${money(item.remainingAmount)}`}{item.remainingAmount === event.amount ? ' · точная сумма' : ''}</option>)}</select></label> : <label className="bank-document-field"><span>К какой операции привязать</span><select value={operationId} onChange={(e) => void selectOperation(e.target.value)}><option value="">Без документа · обычное движение денег</option>{candidates.map((item) => <option value={item.id} key={item.id}>{item.number} · {item.clientName} · осталось {money(item.outstanding)}{item.outstanding === event.amount ? ' · точное совпадение' : ''}</option>)}</select></label>}
    {operationId && operations.find((item) => item.id === operationId)?.type === 'sale' && <div className="bank-sale-payment-fields wide">
      {operationPaymentParts.length > 0 && <label><span>Часть оплаты</span><select value={paymentPartId} disabled={partsLoading} onChange={(event) => applyPaymentPart(operationPaymentParts.find((part) => part.id === event.target.value) || null, operations.find((item) => item.id === operationId)!)}>{operationPaymentParts.map((part) => <option key={part.id} value={part.id}>{String(part.position).padStart(2, '0')} · {PAYMENT_METHOD_LABELS[part.methodCode]} · осталось {money(part.customerAmount - part.paidCustomerAmount)}</option>)}</select></label>}
      <label><span>Способ оплаты</span><select value={paymentMethod} disabled={Boolean(paymentPartId) || partsLoading} onChange={(event) => changePaymentMethod(event.target.value as PaymentMethodCode)}>{(['bank_transfer', 'kaspi_invoice', 'kaspi_installment', 'kaspi_credit', 'freedom_qr', 'freedom_installment', 'freedom_credit', 'other'] as PaymentMethodCode[]).map((method) => <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>)}</select></label>
      <label><span>Сколько заплатил покупатель</span><div className="input-suffix"><input inputMode="numeric" value={customerAmount} onChange={(event) => setCustomerAmount(event.target.value.replace(/\D/g, ''))} required /><b>₸</b></div></label>
      {paymentMethod === 'kaspi_installment' && <><label><span>Акция Kaspi</span><select value={productCode} onChange={(event) => changeKaspiCampaign(event.target.value)}><option value="0-0-12">0-0-12</option><option value="0-0-24">0-0-24</option></select></label><label><span>Срок покупателя</span><select value={installmentMonths} onChange={(event) => changeInstallmentMonths(event.target.value)}>{(productCode === '0-0-12' ? ['3', '6', '12'] : ['3', '6', '12', '24']).map((months) => <option value={months} key={months}>{months} мес.</option>)}</select></label></>}
      {paymentMethod === 'kaspi_credit' && <label><span>Срок кредита</span><div className="input-suffix"><input type="number" inputMode="numeric" min="1" max="120" value={installmentMonths} onChange={(event) => setInstallmentMonths(event.target.value.replace(/\D/g, ''))} /><b>мес.</b></div></label>}
      {paymentMethod === 'freedom_installment' && <label><span>Срок Freedom</span><select value={installmentMonths} onChange={(event) => changeInstallmentMonths(event.target.value)}><option value="3">3 месяца</option><option value="6">6 месяцев</option><option value="12">12 месяцев</option><option value="24">24 месяца</option></select></label>}
      {paymentMethod === 'freedom_credit' && <label><span>Срок Freedom</span><div className="input-suffix"><input type="number" inputMode="numeric" min="6" max="48" value={installmentMonths} onChange={(event) => setInstallmentMonths(event.target.value.replace(/\D/g, ''))} /><b>мес.</b></div></label>}
      {['kaspi_installment', 'kaspi_credit', 'freedom_installment', 'freedom_credit'].includes(paymentMethod) && <label><span>{paymentMethod.startsWith('freedom_') ? 'Комиссия Freedom всего' : 'Услуга Kaspi без 0,95% и НДС'}</span><div className="input-suffix"><input inputMode="decimal" value={installmentRatePercent} onChange={(event) => setInstallmentRatePercent(event.target.value.replace(/[^\d.,]/g, ''))} /><b>%</b></div></label>}
      {paymentMethod === 'freedom_qr' && <label><span>Ожидаемый кешбэк</span><select value={cashbackRatePercent} onChange={(event) => setCashbackRatePercent(event.target.value)}><option value="0.3">Standard · 0,3%</option><option value="0.5">Silver · 0,5%</option><option value="1">Gold · 1%</option><option value="2">Platinum · 2%</option><option value="0">Не считать</option></select></label>}
      <div className="bank-link-hint">Банк перечислил {money(event.amount)}. Продажа погасится на {money(Number(customerAmount || 0))}; разница {money(Math.max(0, Number(customerAmount || 0) - event.amount))} будет комиссией банка.</div>
    </div>}
    <label><span>Категория</span><input value={operationId ? 'Оплата документа · автоматически' : category} onChange={(e) => setCategory(e.target.value)} disabled={Boolean(operationId) || isCashback} required /></label>
    <label className="wide"><span>Комментарий</span><input value={note} onChange={(e) => setNote(e.target.value)} /></label>
    {operationId && <div className="bank-link-hint wide">После подтверждения документ получит оплату, а движение денег появится внутри продажи или закупки.</div>}
    {bonusExpectationId && <div className="bank-link-hint wide">Будет записан фактический Freedom-бонус. Оплата продажи или закупки при этом не изменится.</div>}
    {!bonusExpectationId && isCashback && <div className="bank-link-hint wide">Выберите ожидание, чтобы бонус не потерял связь с закупкой или продажей.</div>}
    {!isCashback && !Number.isInteger(event.amount) && !operationId && <div className="bank-link-hint wide">Сумма содержит тиыны. Её можно привязать к продаже, если указать полную сумму покупателя и способ оплаты.</div>}
    {error && <div className="form-error wide">{error}</div>}
    <div className="bank-review-actions wide"><button type="button" className="secondary-button" onClick={ignore} disabled={saving}>Игнорировать</button><button className="primary-button" disabled={saving}>{saving ? 'Сохраняем…' : `Провести ${money(event.amount)}`}</button></div>
  </form></WorkspaceDialog>;
}
