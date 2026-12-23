'use client';

import { useEffect, useRef, useState } from 'react';
import { requestJson } from './api-client';
import type { OperationDocument, SessionUser } from './types';

export type SaleWarranty = {
  number: string;
  soldAt: string;
  soldDate?: string;
  months: number;
  pcName: string | null;
  items: Array<{ name: string; serialNumbers: string[]; quantity: number }>;
  issuedAt: string;
  version: number;
  status: 'ready' | 'expired' | 'cancelled' | 'returned' | 'unposted' | 'disabled';
  missingSerials: boolean;
  missingSerialCount: number;
};
type WarrantyResponse = { certificate: SaleWarranty | null; warrantyMonths: number; canIssue: boolean };

export function warrantyMonthValue(value: string): number {
  if (!/^\d+$/.test(value) || Number(value) > 120) throw new Error('Срок гарантии — целое число от 0 до 120 месяцев');
  return Number(value);
}
export function warrantyTerm(months: number): string {
  return months === 0 ? 'Без гарантии' : months === 12 ? '1 год' : `${months} мес.`;
}
const dateLabel = (value: string, soldDate?: string) => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: soldDate ? 'UTC' : 'Asia/Almaty' }).format(new Date(soldDate ? `${soldDate}T12:00:00Z` : value));
const blockedMessages: Partial<Record<SaleWarranty['status'], string>> = {
  cancelled: 'Скачивание талона для отменённой продажи недоступно.',
  returned: 'По продаже оформлен возврат. Исходный талон недоступен для выдачи.',
  unposted: 'Товар ещё не выдан. Талон станет доступен после проведения продажи.',
  disabled: 'Продажа без гарантии. При необходимости измените срок в редакторе продажи.',
};

export function SaleWarrantySummary({ certificate, downloading, onDownload }: { certificate: SaleWarranty; downloading: boolean; onDownload: () => void }) {
  const blocked = blockedMessages[certificate.status];
  return <div className="sale-warranty-document">
    <div className="sale-warranty-document-head"><div><strong>Талон № {certificate.number}</strong><small>От {dateLabel(certificate.soldAt, certificate.soldDate)} · {warrantyTerm(certificate.months)}</small></div><span className={`status status-${blocked ? 'muted' : certificate.status === 'expired' ? 'amber' : 'green'}`}><i />{blocked ? 'Выдача недоступна' : certificate.status === 'expired' ? 'Срок истёк' : 'Готов'}</span></div>
    {certificate.pcName && <p className="sale-warranty-pc">{certificate.pcName}</p>}
    <details className="sale-warranty-items"><summary>Состав талона · {certificate.items.length} поз.</summary><ul>{certificate.items.map((item, index) => <li key={index}><div><strong>{item.name}</strong><small>{item.serialNumbers.length ? `S/N: ${item.serialNumbers.join(', ')}` : 'Серийный номер не указан'}</small></div><span>× {item.quantity}</span></li>)}</ul></details>
    {certificate.missingSerials && <p className="sale-warranty-warning">Не все серийные номера заполнены. Проверьте талон перед выдачей покупателю.</p>}
    {blocked ? <p className="pc-config-hint">{blocked}</p> : <div className="sale-warranty-actions"><button type="button" className="secondary-button" disabled={downloading} onClick={onDownload}>{downloading ? 'Подготавливаем…' : 'Скачать талон · Word'}</button><small>Шаблон ИП Founders · версия {certificate.version}{certificate.status === 'expired' ? ' · для истории продажи' : ''}</small></div>}
  </div>;
}

export async function fetchWarrantyDocument(operationId: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`/api/operations/${encodeURIComponent(operationId)}/warranty/docx`, { credentials: 'include', cache: 'no-store', signal });
  if (response.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event('founders:unauthorized'));
  if (!response.ok) {
    let message = `Не удалось скачать талон (HTTP ${response.status})`;
    try { const data = await response.json() as { error?: unknown }; if (typeof data?.error === 'string') message = data.error; } catch { /* A proxy HTML error must not download as a document. */ }
    throw new Error(message);
  }
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/vnd.openxmlformats-officedocument.wordprocessingml.document')) throw new Error('Сервер вернул не документ. Попробуйте скачать талон ещё раз.');
  const file = await response.blob();
  if (!file.size) throw new Error('Сервер вернул пустой талон. Попробуйте ещё раз.');
  return file;
}

export function SaleWarrantyCard({ operation, user, onIssued }: { operation: OperationDocument; user: SessionUser; onIssued: () => Promise<void> }) {
  const [data, setData] = useState<WarrantyResponse | null>(null);
  const [months, setMonths] = useState(String(operation.warrantyMonths ?? (operation.pcName ? 12 : 6)));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'issue' | 'download' | null>(null);
  const [retry, setRetry] = useState(0);
  const guard = useRef(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    requestJson<WarrantyResponse>(`/api/operations/${operation.id}/warranty`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setData(result); setMonths(String(result.warrantyMonths)); } })
      .catch(caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить талон'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); pending.current?.abort(); };
  }, [operation.id, retry]);
  async function issue() {
    if (guard.current) return;
    guard.current = true; setBusy('issue'); setError('');
    const controller = new AbortController(); pending.current = controller;
    try {
      const warrantyMonths = warrantyMonthValue(months);
      if (!warrantyMonths) throw new Error('Для создания талона укажите срок гарантии больше нуля');
      const result = await requestJson<{ certificate: SaleWarranty }>(`/api/operations/${operation.id}/warranty`, { method: 'POST', signal: controller.signal, body: JSON.stringify({ warrantyMonths, version: operation.version }) });
      if (!controller.signal.aborted) { setData({ certificate: result.certificate, warrantyMonths: result.certificate.months, canIssue: false }); await onIssued(); }
    } catch (caught) { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'Не удалось создать талон'); }
    finally { if (pending.current === controller) { guard.current = false; pending.current = null; setBusy(null); } }
  }
  async function download() {
    if (guard.current || !data?.certificate) return;
    guard.current = true; setBusy('download'); setError('');
    const controller = new AbortController(); pending.current = controller;
    try {
      const file = await fetchWarrantyDocument(operation.id, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url; link.download = `Гарантийный талон ${data.certificate.number.replace(/[\\/:*?"<>|]/g, '-')}.docx`;
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (caught) { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'Не удалось скачать талон'); }
    finally { if (pending.current === controller) { guard.current = false; pending.current = null; setBusy(null); } }
  }
  const canIssue = data?.canIssue && ['owner', 'admin', 'manager'].includes(user.role);
  return <section className="drawer-section sale-warranty" aria-busy={loading || Boolean(busy)}>
    <div className="drawer-section-title"><span aria-hidden="true">□</span><div><h3>Гарантийный талон</h3><small>Закреплён за продажей {operation.number}</small></div></div>
    {loading ? <p className="pc-config-hint" role="status">Загружаем талон…</p> : data?.certificate ? <SaleWarrantySummary certificate={data.certificate} downloading={busy === 'download'} onDownload={download} /> : data ? <>
      <p className="pc-config-hint">{operation.status === 'cancelled' ? 'Продажа отменена — талон не выдаётся.' : operation.warrantyMonths === 0 ? 'Продажа оформлена без гарантии.' : 'Для этой продажи талон ещё не создавался.'}</p>
      {canIssue && <div className="sale-warranty-create"><label><span>Гарантия, месяцев</span><input type="number" min="1" max="120" step="1" inputMode="numeric" value={months} disabled={Boolean(busy)} onChange={event => setMonths(event.target.value)} /></label><button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={issue}>{busy === 'issue' ? 'Создаём…' : 'Создать талон'}</button></div>}
    </> : null}
    {error && <div className="sale-warranty-error"><p className="form-error" role="alert">{error}</p>{!data && !loading && <button type="button" className="row-action" onClick={() => { setLoading(true); setError(''); setRetry(value => value + 1); }}>Повторить</button>}</div>}
  </section>;
}
