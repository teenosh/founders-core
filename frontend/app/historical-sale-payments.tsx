import type {OperationDetailData} from './types';
const money=(n:number)=>`${new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n)} ₸`;
export function HistoricalSalePayments({rows}:{rows:NonNullable<OperationDetailData['historicalSettlements']>}) {
  if(!rows.length)return null;
  const cash=rows.reduce((s,r)=>s+r.netAmount,0);
  const trade=rows.filter(r=>r.kind==='trade_in').reduce((s,r)=>s+r.grossAmount,0);
  const fees=rows.reduce((s,r)=>s+r.feeAmount,0);
  return <section className="drawer-section historical-sale-payments"><div className="drawer-section-title"><span>✓</span><div><h3>Как рассчитались по продаже</h3><small>Историческая оплата</small></div></div>
    <div className="historical-payment-totals"><div><small>Получено деньгами</small><strong>{money(cash)}</strong></div><div><small>Принято по Trade-In</small><strong>{money(trade)}</strong></div><div><small>Комиссии банка</small><strong>{money(fees)}</strong></div></div>
    <div className="historical-payment-rows">{rows.map(r=><article key={r.id}><div><strong>{r.label}</strong><small>{r.kind==='trade_in'?'Зачёт товара по Trade-In. Товар уже учтён на складе.':r.kind==='direct_salary'?'Покупатель заплатил сотруднику напрямую в счёт зарплаты.':`Покупатель оплатил ${money(r.grossAmount)} · получено ${money(r.netAmount)} · комиссия ${money(r.feeAmount)}`}</small>{r.expenseOperationId&&<span className="document-number">Расход по зарплате {r.expenseNumber}</span>}</div><b>{money(r.grossAmount)}</b></article>)}</div>
    <p className="historical-payment-hint">Ранее записанная разбивка оплаты, Trade-In и расходов этой продажи.</p>
  </section>;
}
