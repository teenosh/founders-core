'use client';

import { useEffect, useState } from 'react';
import type { PaymentMethodCode } from './types';
import { CloseIcon } from './close-icon';

export type SalePaymentPartDraft = {
  key: string;
  methodCode: PaymentMethodCode;
  productCode: string;
  mode: 'received' | 'expected';
  customerAmount: string;
  actualReceivedAmount: string;
  installmentMonths: string;
  installmentRatePercent: string;
  cashbackRatePercent: string;
  taxable: boolean;
  note: string;
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  cash: 'Наличные',
  bank_transfer: 'Перевод',
  kaspi_invoice: 'Kaspi Pay · счёт',
  kaspi_credit: 'Kaspi · кредит',
  kaspi_installment: 'Kaspi · акционная рассрочка',
  freedom_qr: 'Freedom QR · POS',
  freedom_installment: 'Freedom · рассрочка',
  freedom_credit: 'Freedom · кредит',
  other: 'Другой способ',
  legacy: 'Старая запись',
};

const selectableMethods: PaymentMethodCode[] = [
  'cash', 'bank_transfer', 'kaspi_invoice', 'kaspi_installment',
  'kaspi_credit', 'freedom_qr', 'freedom_installment', 'freedom_credit', 'other',
];

const KASPI_PROMO_SERVICE_RATES: Record<string, string> = {
  '0-0-12': '9.95',
  '0-0-24': '10.35',
};
const KASPI_PROMO_TERMS: Record<string, string[]> = {
  '0-0-12': ['3', '6', '12'],
  '0-0-24': ['3', '6', '12', '24'],
};
const FREEDOM_INSTALLMENT_RATES: Record<string, string> = {
  '3': '5',
  '6': '7',
  '12': '12',
  '24': '18',
};

export function suggestedPaymentRate(methodCode: PaymentMethodCode, months: string, productCode = '') {
  if (methodCode === 'kaspi_installment') {
    return KASPI_PROMO_SERVICE_RATES[productCode]
      || (months === '12' ? KASPI_PROMO_SERVICE_RATES['0-0-12'] : KASPI_PROMO_SERVICE_RATES['0-0-24']);
  }
  if (methodCode === 'kaspi_credit') return '5.45';
  if (methodCode === 'freedom_installment') return FREEDOM_INSTALLMENT_RATES[months] || '18';
  if (methodCode === 'freedom_credit') return '5';
  return '0';
}

function numberValue(value: string) {
  return Number(String(value || '').replace(',', '.'));
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function money(value: number) {
  return `${new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)} ₸`;
}

export function paymentDraftQuote(part: SalePaymentPartDraft) {
  const gross = Math.max(0, Math.round(numberValue(part.customerAmount) || 0));
  const parsedInstallmentRate = numberValue(part.installmentRatePercent);
  const installmentRate = Math.max(0, part.installmentRatePercent.trim() !== ''
    && Number.isFinite(parsedInstallmentRate)
    ? parsedInstallmentRate : Number(suggestedPaymentRate(part.methodCode, part.installmentMonths, part.productCode)));
  let expectedFee = 0;
  if (part.methodCode === 'kaspi_invoice') {
    expectedFee = roundMoney(gross * 0.0095);
  } else if (part.methodCode === 'kaspi_installment' || part.methodCode === 'kaspi_credit') {
    const invoiceFee = roundMoney(gross * 0.0095);
    const installmentFee = roundMoney(gross * installmentRate / 100);
    expectedFee = roundMoney(invoiceFee + installmentFee + roundMoney(installmentFee * 0.16));
  } else if (part.methodCode === 'freedom_qr') {
    expectedFee = roundMoney(gross * 0.005);
  } else if (['freedom_installment', 'freedom_credit'].includes(part.methodCode)) {
    expectedFee = roundMoney(gross * installmentRate / 100);
  }
  const expectedNet = roundMoney(Math.max(0, gross - expectedFee));
  const actualNet = part.mode === 'expected'
    ? 0
    : roundMoney(numberValue(part.actualReceivedAmount) || 0);
  const actualFee = part.mode === 'expected'
    ? expectedFee
    : roundMoney(Math.max(0, gross - actualNet));
  const cashbackRate = part.methodCode === 'freedom_qr'
    ? Math.max(0, numberValue(part.cashbackRatePercent) || 0) : 0;
  return {
    gross, expectedFee, expectedNet, actualNet, actualFee,
    cashbackRate, expectedCashback: roundMoney(gross * cashbackRate / 100),
  };
}

export function newPaymentPart(amount: number): SalePaymentPartDraft {
  const normalized = Math.max(0, Math.round(amount));
  return {
    key: crypto.randomUUID(), methodCode: 'cash', productCode: '', mode: 'received',
    customerAmount: normalized ? String(normalized) : '',
    actualReceivedAmount: normalized ? String(normalized) : '',
    installmentMonths: '24', installmentRatePercent: '10.35',
    cashbackRatePercent: '1', taxable: true, note: '',
  };
}

export function SalePaymentBuilder({
  total, parts, onChange, disabled = false, compact = false,
}: {
  total: number;
  parts: SalePaymentPartDraft[];
  onChange: (parts: SalePaymentPartDraft[]) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [selectedPaymentMode, setPaymentMode] = useState<'single' | 'split'>(parts.length > 1 ? 'split' : 'single');
  // A saved draft may arrive after mount. Never collapse its payment parts.
  const paymentMode = parts.length > 1 ? 'split' : selectedPaymentMode;
  const quotes = parts.map(paymentDraftQuote);
  const assigned = quotes.reduce((sum, quote) => sum + quote.gross, 0);
  const paid = parts.reduce((sum, part, index) => sum + (part.mode === 'received' ? quotes[index].gross : 0), 0);
  const actualReceived = parts.reduce((sum, part, index) => sum + (part.mode === 'received' ? quotes[index].actualNet : 0), 0);
  const fees = quotes.reduce((sum, quote) => sum + quote.actualFee, 0);
  const unassigned = Math.max(0, total - assigned);
  useEffect(() => {
    if (disabled || paymentMode !== 'single') return;
    const first = parts[0] || newPaymentPart(total);
    const changedTotal = Number(first.customerAmount || 0) !== total;
    const next = { ...first, mode: compact ? first.mode : 'received' as const, customerAmount: total ? String(total) : '' };
    if (changedTotal && next.mode === 'received') next.actualReceivedAmount = String(paymentDraftQuote(next).expectedNet);
    if (!parts.length || changedTotal || (!compact && first.mode !== 'received')) onChange([next]);
  }, [total, parts, onChange, disabled, paymentMode, compact]);

  function replacePart(key: string, change: Partial<SalePaymentPartDraft>) {
    onChange(parts.map((part) => part.key === key ? { ...part, ...change } : part));
  }

  function updateCustomerAmount(part: SalePaymentPartDraft, value: string) {
    const customerAmount = value.replace(/\D/g, '');
    const next = { ...part, customerAmount };
    if (part.mode === 'received' && ['cash', 'bank_transfer'].includes(part.methodCode)) {
      next.actualReceivedAmount = customerAmount;
    } else if (part.mode === 'received') {
      const quote = paymentDraftQuote(next);
      next.actualReceivedAmount = ['cash', 'bank_transfer', 'kaspi_invoice', 'kaspi_installment', 'kaspi_credit', 'freedom_qr', 'freedom_installment', 'freedom_credit']
        .includes(next.methodCode)
        ? String(quote.expectedNet).replace('.', ',') : customerAmount;
    }
    replacePart(part.key, next);
  }

  function updateMethod(part: SalePaymentPartDraft, methodCode: PaymentMethodCode) {
    const productCode = methodCode === 'kaspi_installment'
      ? (KASPI_PROMO_SERVICE_RATES[part.productCode] ? part.productCode : '0-0-24')
      : part.productCode;
    const installmentMonths = methodCode === 'freedom_installment'
      ? (FREEDOM_INSTALLMENT_RATES[part.installmentMonths] ? part.installmentMonths : '24')
      : methodCode === 'kaspi_installment'
        ? (KASPI_PROMO_TERMS[productCode].includes(part.installmentMonths) ? part.installmentMonths : '24')
        : part.installmentMonths;
    const next = {
      ...part,
      methodCode,
      productCode,
      installmentMonths,
      installmentRatePercent: ['kaspi_installment', 'kaspi_credit', 'freedom_installment', 'freedom_credit'].includes(methodCode)
        ? suggestedPaymentRate(methodCode, installmentMonths, productCode) : part.installmentRatePercent,
      taxable: part.taxable,
    };
    if (part.mode === 'received') {
      const quote = paymentDraftQuote(next);
      next.actualReceivedAmount = String(quote.expectedNet).replace('.', ',');
    }
    replacePart(part.key, next);
  }

  function updateInstallmentMonths(part: SalePaymentPartDraft, installmentMonths: string) {
    const next = {
      ...part,
      installmentMonths,
      installmentRatePercent: suggestedPaymentRate(part.methodCode, installmentMonths, part.productCode),
    };
    if (part.mode === 'received') {
      next.actualReceivedAmount = String(paymentDraftQuote(next).expectedNet).replace('.', ',');
    }
    replacePart(part.key, next);
  }

  function updateKaspiCampaign(part: SalePaymentPartDraft, productCode: string) {
    const allowedTerms = KASPI_PROMO_TERMS[productCode] || KASPI_PROMO_TERMS['0-0-24'];
    const installmentMonths = allowedTerms.includes(part.installmentMonths)
      ? part.installmentMonths : allowedTerms.at(-1)!;
    const next = {
      ...part,
      productCode,
      installmentMonths,
      installmentRatePercent: suggestedPaymentRate(part.methodCode, installmentMonths, productCode),
    };
    if (part.mode === 'received') {
      next.actualReceivedAmount = String(paymentDraftQuote(next).expectedNet).replace('.', ',');
    }
    replacePart(part.key, next);
  }

  function updateInstallmentRate(part: SalePaymentPartDraft, installmentRatePercent: string) {
    const next = { ...part, installmentRatePercent };
    if (part.mode === 'received') {
      next.actualReceivedAmount = String(paymentDraftQuote(next).expectedNet).replace('.', ',');
    }
    replacePart(part.key, next);
  }

  function addPart() {
    onChange([...parts, newPaymentPart(unassigned)]);
  }

  function useSinglePayment() {
    if (paymentMode === 'single') return;
    if (parts.length > 1 && !window.confirm('Оставить один способ оплаты? Заполненные платежи будут заменены одним.')) return;
    setPaymentMode('single');
    const first = parts[0] || newPaymentPart(total);
    const next = { ...first, customerAmount: String(total) };
    if (!compact || next.mode === 'received') next.actualReceivedAmount = String(paymentDraftQuote(next).expectedNet);
    onChange([next]);
  }

  function splitPayment() {
    if (paymentMode === 'split') return;
    setPaymentMode('split');
    if (parts.length < 2) onChange([parts[0] || newPaymentPart(total), newPaymentPart(0)]);
  }

  if (compact) return <section className={`payment-builder payment-builder-compact ${assigned > total ? 'invalid' : assigned === total && total > 0 ? 'complete' : ''}`} aria-label="Оплата продажи">
    <div className="payment-compact-head"><span>К оплате</span><strong>{money(total)}</strong></div>
    {paymentMode === 'split' && <p className="payment-compact-hint">Укажите, сколько покупатель оплатил каждым способом.</p>}
    <div className="payment-parts">
      {parts.map((part, index) => {
        const quote = quotes[index];
        const bankMethod = ['kaspi_invoice', 'kaspi_installment', 'kaspi_credit', 'freedom_qr', 'freedom_installment', 'freedom_credit', 'other'].includes(part.methodCode);
        const financed = ['kaspi_installment', 'kaspi_credit', 'freedom_installment', 'freedom_credit'].includes(part.methodCode);
        return <article className="payment-part" key={part.key}>
          {paymentMode === 'split' && <div className="payment-part-title"><span>{String(index + 1).padStart(2, '0')}</span><div><strong>Часть оплаты</strong></div><button type="button" disabled={disabled} onClick={() => onChange(parts.filter((item) => item.key !== part.key))} aria-label={`Убрать способ оплаты ${index + 1}`}><CloseIcon /></button></div>}
          <div className="payment-part-grid">
            <label className={paymentMode === 'single' ? 'payment-method-full' : undefined}><span>Способ оплаты</span><select value={part.methodCode} disabled={disabled} onChange={(event) => updateMethod(part, event.target.value as PaymentMethodCode)}>{part.methodCode === 'legacy' && <option value="legacy">Ранее записанная оплата</option>}{selectableMethods.map((method) => <option value={method} key={method}>{PAYMENT_METHOD_LABELS[method]}</option>)}</select></label>
            {paymentMode === 'split' && <label><span>Сумма этим способом</span><div className="input-suffix"><input inputMode="numeric" value={part.customerAmount} disabled={disabled} onChange={(event) => updateCustomerAmount(part, event.target.value)} required /><b>₸</b></div></label>}
            {part.methodCode === 'kaspi_installment' && <><label><span>Акция Kaspi</span><select value={part.productCode || '0-0-24'} disabled={disabled} onChange={(event) => updateKaspiCampaign(part, event.target.value)}><option value="0-0-12">0-0-12</option><option value="0-0-24">0-0-24</option></select></label><label><span>Срок покупателя</span><select value={part.installmentMonths} disabled={disabled} onChange={(event) => updateInstallmentMonths(part, event.target.value)}>{(KASPI_PROMO_TERMS[part.productCode] || KASPI_PROMO_TERMS['0-0-24']).map((months) => <option value={months} key={months}>{months} мес.</option>)}</select></label></>}
            {part.methodCode === 'kaspi_credit' && <label><span>Срок кредита</span><div className="input-suffix"><input type="number" inputMode="numeric" min="1" max="120" value={part.installmentMonths} disabled={disabled} onChange={(event) => replacePart(part.key, { installmentMonths: event.target.value.replace(/\D/g, '') })} /><b>мес.</b></div></label>}
            {part.methodCode === 'freedom_installment' && <label><span>Срок Freedom</span><select value={part.installmentMonths} disabled={disabled} onChange={(event) => updateInstallmentMonths(part, event.target.value)}><option value="3">3 месяца</option><option value="6">6 месяцев</option><option value="12">12 месяцев</option><option value="24">24 месяца</option></select></label>}
            {part.methodCode === 'freedom_credit' && <label><span>Срок Freedom</span><div className="input-suffix"><input type="number" inputMode="numeric" min="6" max="48" value={part.installmentMonths} disabled={disabled} onChange={(event) => replacePart(part.key, { installmentMonths: event.target.value.replace(/\D/g, '') })} /><b>мес.</b></div></label>}
          </div>
          {financed && <p className="payment-compact-hint">При рассрочке и кредите всю сумму перечисляет банк.</p>}
          {part.mode === 'expected' && <div className="payment-compact-actions"><span className="payment-compact-hint">В черновике эта оплата ещё ожидается.</span><button type="button" className="secondary-button" disabled={disabled} onClick={() => replacePart(part.key, { mode: 'received', actualReceivedAmount: String(quote.expectedNet).replace('.', ',') })}>Подтвердить получение оплаты</button></div>}
          {bankMethod && <details className="payment-adjustments">
            <summary><span>Комиссия и поступление</span><small>{part.mode === 'received' ? 'Получено' : 'Ожидается'} {money(part.mode === 'received' ? quote.actualNet : quote.expectedNet)} · комиссия {money(quote.actualFee)}</small></summary>
            <div className="payment-part-grid">
              {part.mode === 'received' && <label><span>Фактически поступило</span><div className="input-suffix"><input inputMode="decimal" value={part.actualReceivedAmount} disabled={disabled} onChange={(event) => replacePart(part.key, { actualReceivedAmount: event.target.value.replace(/[^\d.,]/g, '') })} required /><b>₸</b></div></label>}
              {financed && <label><span>{part.methodCode.startsWith('freedom_') ? 'Комиссия Freedom всего' : 'Услуга Kaspi без 0,95% и НДС'}</span><div className="input-suffix"><input inputMode="decimal" value={part.installmentRatePercent} disabled={disabled} onChange={(event) => updateInstallmentRate(part, event.target.value.replace(/[^\d.,]/g, ''))} /><b>%</b></div></label>}
              {part.methodCode === 'freedom_qr' && <label><span>Кешбэк продавцу</span><select value={part.cashbackRatePercent} disabled={disabled} onChange={(event) => replacePart(part.key, { cashbackRatePercent: event.target.value })}><option value="0.3">Standard · 0,3%</option><option value="0.5">Silver · 0,5%</option><option value="1">Gold · 1%</option><option value="2">Platinum · 2%</option><option value="0">Не считать</option></select></label>}
            </div>
            {part.methodCode === 'kaspi_invoice' && <p className="payment-formula">Расчёт: 0,95% от суммы покупателя. Фактическое поступление можно поправить по банку.</p>}
            {(part.methodCode === 'kaspi_installment' || part.methodCode === 'kaspi_credit') && <p className="payment-formula">Kaspi: 0,95% за QR/счёт + {part.installmentRatePercent || '0'}% услуги + 16% НДС только на услугу. 0,95% уже входит в опубликованный итог и второй раз не добавляется.{part.methodCode === 'kaspi_installment' ? ' Внутри одной акции срок, выбранный покупателем, тариф не меняет.' : ' Это обычный тариф; если Kaspi Pay показывает льготную ставку, замени процент выше.'} Тариф для электроники, проверен 01.09.2026.</p>}
            {part.methodCode === 'freedom_qr' && <p className="payment-formula">Freedom QR на POS: комиссия 0,5%. Кешбэк — отдельный прогноз, а не фактический доход. Тариф проверен 01.09.2026.</p>}
            {part.methodCode === 'freedom_installment' && <p className="payment-formula">Freedom: итоговый опубликованный тариф для {part.installmentMonths || '24'} мес. — {part.installmentRatePercent || '0'}%. QR-комиссия сверху не добавляется. Тариф проверен 01.09.2026.</p>}
            {part.methodCode === 'freedom_credit' && <p className="payment-formula">Freedom: кредит на 6–48 месяцев — {part.installmentRatePercent || '5'}% независимо от срока. QR-комиссия сверху не добавляется. Тариф проверен 01.09.2026.</p>}
            {part.methodCode === 'freedom_qr' && quote.expectedCashback > 0 && <p className="payment-compact-hint">Ожидаемый бонус: <strong className="positive">+{money(quote.expectedCashback)}</strong></p>}
          </details>}
        </article>;
      })}
    </div>
    <div className="payment-compact-actions">
      {paymentMode === 'single'
        ? <button className="secondary-button" type="button" disabled={disabled} onClick={splitPayment}>Разделить оплату</button>
        : <><button className="secondary-button" type="button" disabled={disabled || parts.length >= 12} onClick={addPart}>＋ Добавить способ</button><button className="text-button" type="button" disabled={disabled} onClick={useSinglePayment}>Оплатить одним способом</button></>}
    </div>
    {paymentMode === 'split' && <div className="payment-compact-balance" aria-live="polite"><span>Распределено <strong>{money(assigned)}</strong></span><span className={assigned > total ? 'negative' : unassigned > 0 ? 'amber-text' : 'positive'}>{assigned === total ? 'Вся сумма учтена' : assigned > total ? `Лишние ${money(assigned - total)}` : `Осталось ${money(unassigned)}`}</span></div>}
    {assigned > total && <div className="form-error payment-builder-error">Части оплаты превышают сумму продажи на {money(assigned - total)}. Уменьшите или удалите лишнюю часть.</div>}
  </section>;

  return <section className={`payment-builder ${assigned > total ? 'invalid' : assigned === total && total > 0 ? 'complete' : ''}`}>
    <div className="payment-builder-head">
      <div><h3>Как оплачено</h3><small>Рассрочка тоже считается полной оплатой продажи — деньги перечисляет банк.</small></div>
      <strong>{money(assigned)} <span>/ {money(total)}</span></strong>
    </div>

    <div className="sale-payment-mode" role="group" aria-label="Как оплачена продажа"><button type="button" aria-pressed={paymentMode === 'single'} disabled={disabled} onClick={useSinglePayment}>Одним способом</button><button type="button" aria-pressed={paymentMode === 'split'} disabled={disabled} onClick={splitPayment}>Несколькими способами</button></div>

    <div className="payment-parts">
      {parts.map((part, index) => {
        const quote = quotes[index];
        const bankMethod = ['kaspi_invoice', 'kaspi_installment', 'kaspi_credit', 'freedom_qr', 'freedom_installment', 'freedom_credit', 'other'].includes(part.methodCode);
        return <article className="payment-part" key={part.key}>
          <div className="payment-part-title"><span>{String(index + 1).padStart(2, '0')}</span><div><strong>{PAYMENT_METHOD_LABELS[part.methodCode]}</strong></div>{paymentMode === 'split' && <button type="button" disabled={disabled} onClick={() => onChange(parts.filter((item) => item.key !== part.key))} aria-label="Убрать способ оплаты"><CloseIcon /></button>}</div>
          <div className="payment-part-grid">
            <label><span>Способ</span><select value={part.methodCode} disabled={disabled} onChange={(event) => updateMethod(part, event.target.value as PaymentMethodCode)}>{part.methodCode === 'legacy' && <option value="legacy">Ранее записанная оплата</option>}{selectableMethods.map((method) => <option value={method} key={method}>{PAYMENT_METHOD_LABELS[method]}</option>)}</select></label>
            <label><span>{paymentMode === 'single' ? 'Вся сумма продажи' : 'Сумма этим способом'}</span><div className="input-suffix"><input inputMode="numeric" value={part.customerAmount} disabled={disabled} readOnly={paymentMode === 'single'} onChange={(event) => updateCustomerAmount(part, event.target.value)} required /><b>₸</b></div></label>
            {part.mode === 'received' && bankMethod && <label><span>Фактически поступило</span><div className="input-suffix"><input inputMode="decimal" value={part.actualReceivedAmount} disabled={disabled || ['cash', 'bank_transfer'].includes(part.methodCode)} onChange={(event) => replacePart(part.key, { actualReceivedAmount: event.target.value.replace(/[^\d.,]/g, '') })} required /><b>₸</b></div></label>}
            {part.methodCode === 'kaspi_installment' && <><label><span>Акция Kaspi</span><select value={part.productCode || '0-0-24'} disabled={disabled} onChange={(event) => updateKaspiCampaign(part, event.target.value)}><option value="0-0-12">0-0-12</option><option value="0-0-24">0-0-24</option></select></label><label><span>Срок покупателя</span><select value={part.installmentMonths} disabled={disabled} onChange={(event) => updateInstallmentMonths(part, event.target.value)}>{(KASPI_PROMO_TERMS[part.productCode] || KASPI_PROMO_TERMS['0-0-24']).map((months) => <option value={months} key={months}>{months} мес.</option>)}</select></label></>}
            {part.methodCode === 'kaspi_credit' && <label><span>Срок кредита</span><div className="input-suffix"><input type="number" inputMode="numeric" min="1" max="120" value={part.installmentMonths} disabled={disabled} onChange={(event) => replacePart(part.key, { installmentMonths: event.target.value.replace(/\D/g, '') })} /><b>мес.</b></div></label>}
            {part.methodCode === 'freedom_installment' && <label><span>Срок Freedom</span><select value={part.installmentMonths} disabled={disabled} onChange={(event) => updateInstallmentMonths(part, event.target.value)}><option value="3">3 месяца</option><option value="6">6 месяцев</option><option value="12">12 месяцев</option><option value="24">24 месяца</option></select></label>}
            {part.methodCode === 'freedom_credit' && <label><span>Срок Freedom</span><div className="input-suffix"><input type="number" inputMode="numeric" min="6" max="48" value={part.installmentMonths} disabled={disabled} onChange={(event) => replacePart(part.key, { installmentMonths: event.target.value.replace(/\D/g, '') })} /><b>мес.</b></div></label>}
            {['kaspi_installment', 'kaspi_credit', 'freedom_installment', 'freedom_credit'].includes(part.methodCode) && <label><span>{part.methodCode.startsWith('freedom_') ? 'Комиссия Freedom всего' : 'Услуга Kaspi без 0,95% и НДС'}</span><div className="input-suffix"><input inputMode="decimal" value={part.installmentRatePercent} disabled={disabled} onChange={(event) => updateInstallmentRate(part, event.target.value.replace(/[^\d.,]/g, ''))} /><b>%</b></div></label>}
            {part.methodCode === 'freedom_qr' && <label><span>Кешбэк продавцу</span><select value={part.cashbackRatePercent} disabled={disabled} onChange={(event) => replacePart(part.key, { cashbackRatePercent: event.target.value })}><option value="0.3">Standard · 0,3%</option><option value="0.5">Silver · 0,5%</option><option value="1">Gold · 1%</option><option value="2">Platinum · 2%</option><option value="0">Не считать</option></select></label>}
          </div>
          <div className="payment-part-result">
            <span>Покупатель <b>{money(quote.gross)}</b></span>
            <span>{part.mode === 'received' ? 'Получено' : 'Ожидается'} <b>{money(part.mode === 'received' ? quote.actualNet : quote.expectedNet)}</b></span>
            <span>Комиссия <b className={quote.actualFee > 0 ? 'amber-text' : ''}>{money(quote.actualFee)}</b></span>
            {part.methodCode === 'freedom_qr' && quote.expectedCashback > 0 && <span>Ожидаемый бонус <b className="positive">+{money(quote.expectedCashback)}</b></span>}
          </div>
          {bankMethod && <details className="payment-fee-details"><summary>Как рассчитана комиссия</summary>
          {part.methodCode === 'kaspi_invoice' && <p className="payment-formula">Расчёт: 0,95% от суммы покупателя. Фактическое поступление можно поправить по банку.</p>}
          {(part.methodCode === 'kaspi_installment' || part.methodCode === 'kaspi_credit') && <p className="payment-formula">Kaspi: 0,95% за QR/счёт + {part.installmentRatePercent || '0'}% услуги + 16% НДС только на услугу. 0,95% уже входит в опубликованный итог и второй раз не добавляется.{part.methodCode === 'kaspi_installment' ? ' Внутри одной акции срок, выбранный покупателем, тариф не меняет.' : ' Это обычный тариф; если Kaspi Pay показывает льготную ставку, замени процент выше.'} Тариф для электроники, проверен 01.09.2026.</p>}
          {part.methodCode === 'freedom_qr' && <p className="payment-formula">Freedom QR на POS: комиссия 0,5%. Кешбэк — отдельный прогноз, а не фактический доход. Тариф проверен 01.09.2026.</p>}
          {part.methodCode === 'freedom_installment' && <p className="payment-formula">Freedom: итоговый опубликованный тариф для {part.installmentMonths || '24'} мес. — {part.installmentRatePercent || '0'}%. QR-комиссия сверху не добавляется. Тариф проверен 01.09.2026.</p>}
          {part.methodCode === 'freedom_credit' && <p className="payment-formula">Freedom: кредит на 6–48 месяцев — {part.installmentRatePercent || '5'}% независимо от срока. QR-комиссия сверху не добавляется. Тариф проверен 01.09.2026.</p>}
          </details>}
        </article>;
      })}
    </div>

    {paymentMode === 'split' && <button className="secondary-button payment-add" type="button" disabled={disabled || parts.length >= 12} onClick={addPart}>＋ Добавить способ оплаты</button>}
    <div className="payment-summary">
      <span><small>Покупатель оплатил</small><strong>{money(paid)}</strong></span>
      <span><small>Фактически получено</small><strong>{money(actualReceived)}</strong></span>
      <span><small>Комиссии банка</small><strong className={fees > 0 ? 'amber-text' : ''}>{money(fees)}</strong></span>
      <span><small>{assigned === total ? 'Оплата сходится' : 'Разница с ценой продажи'}</small><strong className={assigned > total ? 'negative' : unassigned > 0 ? 'amber-text' : 'positive'}>{assigned === total ? '✓' : assigned > total ? `+${money(assigned - total)}` : money(unassigned)}</strong></span>
    </div>
    {assigned > total && <div className="form-error payment-builder-error">Части оплаты превышают сумму продажи на {money(assigned - total)}. Уменьшите или удалите лишнюю часть.</div>}
  </section>;
}
