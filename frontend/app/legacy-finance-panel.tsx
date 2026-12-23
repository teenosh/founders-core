'use client';

import { useEffect, useState } from 'react';
import { requestJson } from './api-client';

type AmountKey = 'revenue' | 'cost' | 'taxableBase' | 'accrued' | 'profit' | 'calculatedProfit' | 'scriptTax';
type Amounts = Record<AmountKey, number | null>;
type Summary = Amounts & { rowCount: number; financialRowCount: number; issueRowCount: number; missing: Record<AmountKey, number>; taxOnTotalBase: number | null; paid: null };
type ArchiveRow = Amounts & { id: string; sourceRow: number; date: string; name: string; category: string; paymentMethod: string; note: string; kind: string; reviewStatus: string; issues: string[]; missing: string[] };
type ArchiveData = {
  sources: { id: string; sourceName: string; importedAt: string; rowCount: number }[];
  selectedSourceId: string | null;
  report: null | {
    dateFrom: string | null; dateTo: string | null; historicalRatePercent: number; invalidDateRows: number; invalidDateSourceRows: number[];
    totals: Summary; months: (Summary & { period: string })[]; halves: (Summary & { period: string })[]; rows: ArchiveRow[]; acceptedHistorical?: boolean;
  };
};

const money = (value: number | null) => value === null ? 'Нет данных' : `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value)} ₸`;
const dateLabel = (value: string | null) => value ? value.slice(0, 10).split('-').reverse().join('.') : 'дата неизвестна';
const monthLabel = (value: string) => new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}-01T00:00:00Z`));
const fieldLabels: Record<string, string> = { revenue: 'цена продажи', cost: 'себестоимость', taxableBase: 'база налога', accrued: 'налог', profit: 'прибыль' };

function SummaryAmount({ data, field }: { data: Summary; field: AmountKey }) {
  return <span title={data.missing[field] > 0 ? `Сумма сохранённых значений; в ${data.missing[field]} записях значение отсутствует` : undefined}>{money(data[field])}</span>;
}

export function LegacyFinancePanel() {
  const [data, setData] = useState<ArchiveData | null>(null);
  const [sourceId, setSourceId] = useState('');
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [showRows, setShowRows] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    requestJson<ArchiveData>(`/api/finance/legacy-history${sourceId ? `?batchId=${encodeURIComponent(sourceId)}` : ''}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить архив'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [sourceId, retry]);

  function selectSource(value: string) {
    setLoading(true); setError(''); setData(null); setSourceId(value);
    setYear(''); setMonth(''); setOnlyIssues(false); setShowRows(false);
  }

  if (loading) return <section className="panel loading-panel" role="status">Загружаем историю из таблицы…</section>;
  if (error) return <section className="panel archive-empty" role="alert"><h2>Архив не загрузился</h2><p>{error}</p><button className="secondary-button" onClick={() => { setError(''); setLoading(true); setRetry((value) => value + 1); }}>Повторить</button></section>;
  if (!data?.report) return <section className="panel archive-empty"><h2>Таблица продаж ещё не загружена</h2><p>Добавьте Excel-файл с листом «Продажи» в разделе «Импорт». Архив покажет прежние суммы без повторного движения денег или товара.</p></section>;

  const report = data.report;
  const years = [...new Set(report.months.map((item) => item.period.slice(0, 4)))];
  const activeYear = years.includes(year) ? year : years[0] || '';
  const months = report.months.filter((item) => item.period.startsWith(activeYear));
  const halves = report.halves.filter((item) => item.period.startsWith(activeYear));
  const selectedSource = data.sources.find((item) => item.id === data.selectedSourceId);
  const rows = report.rows.filter((item) => item.date.startsWith(month || activeYear) && (!onlyIssues || item.issues.length));
  const issueCount = report.rows.filter((item) => item.date.startsWith(activeYear) && item.issues.length).length;
  const incomplete = issueCount > 0;

  return <div className="legacy-finance">
    <section className="panel archive-intro">
      <div className="archive-heading"><div><p className="eyebrow">История до перехода на сайт</p><h2>Прибыль и налоги из таблиц</h2></div>{years.length > 0 && <label>Год<select value={activeYear} onChange={(event) => { setYear(event.target.value); setMonth(''); }}>{years.map((item) => {
        const count = report.rows.filter((row) => row.date.startsWith(item) && row.issues.length).length;
        return <option key={item} value={item}>{item}{count > 0 ? ` · проверить ${count}` : ''}</option>;
      })}</select></label>}</div>
      {data.sources.length > 1 ? <label className="archive-source">Файл<select value={data.selectedSourceId || ''} onChange={(event) => selectSource(event.target.value)}>{data.sources.map((item) => <option key={item.id} value={item.id}>{item.sourceName} · загружен {dateLabel(item.importedAt)}</option>)}</select></label> : <p className="archive-source">{selectedSource?.sourceName}</p>}
      <p>Записи с {dateLabel(report.dateFrom)} по {dateLabel(report.dateTo)}. Сохранённые суммы из листа «Продажи», включая прочие доходы.{report.acceptedHistorical ? ' История принята и включена в общий список продаж.' : ' Исходный снимок таблицы.'}</p>
      <p className="archive-footnote">Налог сохранён как начисленный. Сведений о фактической уплате в таблице нет.</p>
      {report.totals.rowCount === 0 && <p role="status">В этом файле нет импортированных записей с корректной датой. Выберите другой файл или проверьте даты в исходной таблице.</p>}
      {report.invalidDateRows > 0 && <details className="archive-footnote"><summary>{report.acceptedHistorical ? 'Без даты' : 'Не включены в период'}: {report.invalidDateRows} строк</summary><p>Строки исходного листа: {report.invalidDateSourceRows.join(', ')}.</p></details>}
    </section>

    {report.totals.rowCount > 0 && <><section className="panel archive-months">
      <div className="archive-heading"><h2>По месяцам · {activeYear}</h2><button className="secondary-button" onClick={() => { setShowRows(!showRows); setMonth(''); setOnlyIssues(false); }}>{showRows ? 'Скрыть строки' : 'Все строки года'}</button></div>
      <div className="table-scroll"><table className="archive-table"><caption className="sr-only">Сохранённые показатели по месяцам</caption><thead><tr><th>Месяц / строки</th><th>Продажи и доходы</th><th>Себестоимость</th><th>Начисленный налог</th><th>Прибыль по таблице</th></tr></thead><tbody>{months.map((item) => <tr key={item.period}><th scope="row"><button className="archive-month-button" onClick={() => { setMonth(item.period); setShowRows(true); setOnlyIssues(false); }}>{monthLabel(item.period)}</button><small>{item.rowCount} записей{item.issueRowCount > 0 && <span className="archive-warning"> · проверить {item.issueRowCount}</span>}</small></th><td><SummaryAmount data={item} field="revenue" /></td><td><SummaryAmount data={item} field="cost" /></td><td><SummaryAmount data={item} field="accrued" /></td><td className={item.profit !== null && item.profit < 0 ? 'negative' : 'positive'}><SummaryAmount data={item} field="profit" /></td></tr>)}</tbody></table></div>
      <p className="archive-footnote">Нажмите на месяц, чтобы увидеть составляющие его строки. Прибыль сохранена как в таблице; это не подтверждённая чистая прибыль всего бизнеса.</p>
    </section>

    <section className="panel archive-halves">
      <div className="archive-heading"><h2>Налоги по полугодиям · {activeYear}</h2></div>
      <div className="table-scroll"><table className="archive-table"><thead><tr><th>Период</th><th>База из таблицы</th><th>{report.historicalRatePercent}% от общей базы</th><th>Сумма налогов строк</th><th>Реально уплачено</th></tr></thead><tbody>{halves.map((item) => <tr key={item.period}><th scope="row">{item.period.endsWith('H1') ? 'Январь — июнь' : 'Июль — декабрь'}</th><td><SummaryAmount data={item} field="taxableBase" /></td><td>{money(item.taxOnTotalBase)}</td><td><SummaryAmount data={item} field="accrued" /></td><td className="archive-unknown">Нет данных</td></tr>)}</tbody></table></div>
      <p className="archive-footnote">{report.historicalRatePercent}% — правило вашего старого скрипта, не новая настройка сайта. Итог по базе и сумма налогов отдельных строк могут отличаться из-за округления. Без реальных платежей остаток к уплате не рассчитывается.</p>
    </section></>}

    {incomplete && <section className="panel archive-check"><div><h2>Есть что проверить</h2><p>Исходные суммы не исправлялись автоматически. В {activeYear} году требуют проверки {issueCount} записей.</p></div><button className="secondary-button" onClick={() => { setShowRows(true); setOnlyIssues(true); setMonth(''); }}>Показать спорные суммы</button></section>}

    {showRows && <section className="panel archive-rows">
      <div className="archive-heading"><h2>{month ? monthLabel(month) : `Строки · ${activeYear}`}</h2><div className="archive-row-controls"><label><input type="checkbox" checked={onlyIssues} onChange={(event) => setOnlyIssues(event.target.checked)} />Требуют проверки</label>{month && <button className="secondary-button" onClick={() => setMonth('')}>Весь год</button>}</div></div>
      <div className="table-scroll archive-rows-scroll"><table className="archive-table"><thead><tr><th>Строка / дата</th><th>Товар или доход</th><th>Цена продажи</th><th>Себестоимость</th><th>База налога</th><th>Налог</th><th>Прибыль</th><th>Проверка</th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td>#{item.sourceRow}<small>{dateLabel(item.date)}</small></td><th scope="row">{item.name}<small>{[item.category, item.paymentMethod].filter(Boolean).join(' · ')}</small>{item.kind === 'financial' && <small>Прочая финансовая строка</small>}{item.note && <small>{item.note}</small>}{item.reviewStatus === 'ignored' && <small className="archive-warning">Пропущена при разборе импорта; оставлена в исходном архиве</small>}</th><td>{money(item.revenue)}</td><td>{money(item.cost)}</td><td>{money(item.taxableBase)}</td><td>{money(item.accrued)}</td><td>{money(item.profit)}</td><td className="archive-row-check">{item.issues.length ? <>
        {item.issues.includes('profit_mismatch') && <p>Прибыль по формуле: {money(item.calculatedProfit)}. В таблице другое значение.</p>}
        {item.issues.includes('tax_mismatch') && <p>Налог по старой формуле: {money(item.scriptTax)}.</p>}
        {item.issues.includes('missing_values') && <p>Нет данных: {item.missing.map((key) => fieldLabels[key] || key).join(', ')}.</p>}
        {item.issues.includes('possible_duplicate') && <p>Возможный дубль — сохранён как в источнике.</p>}
        {item.issues.includes('negative_tax_base') && <p>Отрицательная база налога — требуется проверка.</p>}
      </> : <span className="muted">{report.acceptedHistorical ? 'Принято как записано' : 'Формулы сходятся'}</span>}</td></tr>)}</tbody></table></div>
      {rows.length === 0 && <p className="archive-footnote">В выбранном периоде таких строк нет.</p>}
      <p className="archive-footnote">Прибыль по старой формуле = цена продажи − себестоимость − налог из столбца I. Наценка рассрочки не принимается за комиссию банка. Неполные суммы содержат только известные значения.</p>
    </section>}
  </div>;
}
