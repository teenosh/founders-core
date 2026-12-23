'use client';

import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { requestJson } from './api-client';
import type { InventoryCountItem, InventorySession, InventorySessionDetail, ScannerOverview, SessionUser } from './types';

function shortDate(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function scannerIsOnline(lastSeenAt: string | null) {
  if (!lastSeenAt) return false;
  const seenAt = new Date(lastSeenAt).getTime();
  return Number.isFinite(seenAt) && Date.now() - seenAt < 2 * 60_000;
}

const sessionStatus: Record<string, string> = {
  in_progress: 'Идёт подсчёт', completed: 'Завершена', cancelled: 'Отменена',
};

export function InventoryPanel({ user }: { user: SessionUser }) {
  const [sessions, setSessions] = useState<InventorySession[]>([]);
  const [detail, setDetail] = useState<InventorySessionDetail | null>(null);
  const [activeItemId, setActiveItemId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'all' | 'uncounted' | 'variance'>('all');
  const [blindCount, setBlindCount] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [scanner, setScanner] = useState<ScannerOverview | null>(null);
  const [scannerToken, setScannerToken] = useState('');
  const sessionRequestRef = useRef(0);
  const canManage = ['owner', 'admin', 'manager'].includes(user.role);
  const canCount = user.role !== 'viewer';
  const editable = canCount && detail?.session.status === 'in_progress';
  const pollingTargetId = scanner?.activeTarget?.type === 'inventory' ? scanner.activeTarget.id : null;
  const pollingSessionId = detail?.session.id || null;

  function selectItem(item: InventoryCountItem) {
    setActiveItemId(item.id);
    setQuantity(item.actualQuantity === null ? '' : String(item.actualQuantity));
    setNote(item.note || '');
    setSerialNumber('');
    setError('');
  }

  async function openSession(id: string, preferredItemId = '') {
    const requestId = ++sessionRequestRef.current;
    try {
      const result = await requestJson(`/api/inventory-sessions/${id}`);
      if (sessionRequestRef.current !== requestId) return;
      setDetail(result); setError('');
      const preferred = preferredItemId
        ? result.items.find((item: InventoryCountItem) => item.id === preferredItemId) : null;
      const next = preferred || result.items.find((item: InventoryCountItem) => item.actualQuantity === null) || result.items[0];
      if (next) selectItem(next);
    } catch (caught) {
      if (sessionRequestRef.current === requestId) setError(caught instanceof Error ? caught.message : 'Не удалось открыть инвентаризацию');
      throw caught;
    }
  }

  async function load() {
    setLoading(true);
    try {
      const result = await requestJson('/api/inventory-sessions');
      setSessions(result.sessions);
      setLoadedOnce(true);
      const active = result.sessions.find((session: InventorySession) => session.status === 'in_progress');
      if (active) await openSession(active.id);
      else { sessionRequestRef.current += 1; setDetail(null); }
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось загрузить инвентаризацию');
    } finally { setLoading(false); }
  }

  useEffect(() => {
    let cancelled = false;
    requestJson('/api/inventory-sessions')
      .then(async (result) => {
        if (cancelled) return;
        setSessions(result.sessions);
        setLoadedOnce(true);
        const active = result.sessions.find((session: InventorySession) => session.status === 'in_progress');
        if (active) {
          const opened = await requestJson(`/api/inventory-sessions/${active.id}`);
          if (!cancelled) {
            setDetail(opened);
            const next = opened.items.find((item: InventoryCountItem) => item.actualQuantity === null) || opened.items[0];
            if (next) selectItem(next);
          }
        }
      })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить инвентаризацию'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!canCount || pollingTargetId) return;
    let cancelled = false;
    const refreshScanner = () => requestJson('/api/scanner')
      .then((result) => { if (!cancelled) setScanner(result); })
      .catch(() => {});
    refreshScanner();
    const interval = window.setInterval(refreshScanner, 10_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [canCount, pollingTargetId]);
  useEffect(() => {
    if (!pollingTargetId) return;
    const interval = window.setInterval(async () => {
      try {
        const [overview, opened] = await Promise.all([
          requestJson('/api/scanner'),
          pollingSessionId ? requestJson(`/api/inventory-sessions/${pollingSessionId}`) : Promise.resolve(null),
        ]);
        setScanner(overview);
        if (opened) setDetail(opened);
      } catch { /* explicit sync and form actions report errors */ }
    }, 2500);
    return () => window.clearInterval(interval);
  }, [pollingSessionId, pollingTargetId]);

  const activeItem = detail?.items.find((item) => item.id === activeItemId) || null;
  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru');
    return (detail?.items || []).filter((item) => {
      if (view === 'uncounted' && item.actualQuantity !== null) return false;
      if (view === 'variance' && (!item.variance || item.variance === 0)) return false;
      return !normalized || [item.sku, item.productName, item.category].some((value) => value.toLocaleLowerCase('ru').includes(normalized));
    });
  }, [detail, query, view]);

  async function startInventory() {
    setSaving(true); setError('');
    try {
      const created = await requestJson('/api/inventory-sessions', { method: 'POST', body: '{}' });
      await openSession(created.id);
      const result = await requestJson('/api/inventory-sessions');
      setSessions(result.sessions);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось начать инвентаризацию'); }
    finally { setSaving(false); }
  }

  async function saveCount(forcedQuantity?: number) {
    if (!detail || !activeItem) return;
    if (activeItem.serialTracked) { setError('Серийный товар проверяется сканированием каждой единицы'); return; }
    if (forcedQuantity === undefined && !quantity.trim()) { setError('Введите фактическое количество'); return; }
    const actual = forcedQuantity === undefined ? Number(quantity) : forcedQuantity;
    if (!Number.isSafeInteger(actual) || actual < 0) { setError('Введите целое количество от нуля'); return; }
    setSaving(true); setError('');
    try {
      const result = await requestJson(`/api/inventory-sessions/${detail.session.id}/items/${activeItem.id}`, {
        method: 'PATCH', body: JSON.stringify({ actualQuantity: actual, note }),
      });
      const items = detail.items.map((item) => item.id === activeItem.id ? {
        ...item, actualQuantity: actual, variance: result.variance,
        note: note || null, countedByName: user.displayName, countedAt: new Date().toISOString(),
      } : item);
      setDetail({
        ...detail,
        session: {
          ...detail.session, countedItems: result.countedItems,
          discrepancyItems: result.discrepancyItems,
          varianceUnits: items.reduce((sum, item) => sum + Math.abs(item.variance || 0), 0),
        },
        items,
      });
      const currentIndex = items.findIndex((item) => item.id === activeItem.id);
      const next = items.slice(currentIndex + 1).find((item) => item.actualQuantity === null)
        || items.find((item) => item.actualQuantity === null);
      if (next) selectItem(next);
      else {
        setQuantity(String(actual));
        setNote(note);
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить подсчёт'); }
    finally { setSaving(false); }
  }

  async function scanSerial(event: FormEvent) {
    event.preventDefault();
    if (!detail || !activeItem || !serialNumber.trim()) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/inventory-sessions/${detail.session.id}/items/${activeItem.id}/serials/scan`, {
        method: 'POST', body: JSON.stringify({ serialNumber }),
      });
      setSerialNumber('');
      await openSession(detail.session.id, activeItem.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось отметить серийник'); }
    finally { setSaving(false); }
  }

  async function confirmSerials() {
    if (!detail || !activeItem) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/inventory-sessions/${detail.session.id}/items/${activeItem.id}/serials/confirm`, {
        method: 'POST', body: JSON.stringify({ note }),
      });
      await openSession(detail.session.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось завершить проверку серийников'); }
    finally { setSaving(false); }
  }

  async function startPhoneScanner() {
    if (!activeItem) return;
    setSaving(true); setError('');
    try {
      const result = await requestJson('/api/scanner-targets', {
        method: 'POST', body: JSON.stringify({ inventorySessionItemId: activeItem.id }),
      });
      setScanner((current) => ({ devices: current?.devices || [], events: current?.events || [], activeTarget: result.target }));
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось включить сканер'); }
    finally { setSaving(false); }
  }

  async function createScannerAccess() {
    setSaving(true); setError('');
    try {
      const device = await requestJson('/api/scanner-devices', {
        method: 'POST', body: JSON.stringify({ name: `${user.displayName} · Android` }),
      });
      setScannerToken(device.token);
      setScanner(await requestJson('/api/scanner'));
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось создать доступ сканера'); }
    finally { setSaving(false); }
  }

  async function revokeScannerAccess(deviceId: string, deviceName: string) {
    if (!window.confirm(`Отключить сканер «${deviceName}»? Его сохранённый токен сразу перестанет работать.`)) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/scanner-devices/${deviceId}`, { method: 'DELETE', body: '{}' });
      setScanner(await requestJson('/api/scanner'));
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось отключить сканер'); }
    finally { setSaving(false); }
  }

  function handleQuantityKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') { event.preventDefault(); saveCount(); }
  }

  async function completeInventory() {
    if (!detail || !window.confirm('Завершить инвентаризацию и применить все расхождения к складу?')) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/inventory-sessions/${detail.session.id}/complete`, { method: 'POST', body: '{}' });
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось завершить инвентаризацию'); }
    finally { setSaving(false); }
  }

  async function cancelInventory() {
    if (!detail || !window.confirm('Отменить эту сессию? Уже введённые подсчёты сохранятся в истории, склад не изменится.')) return;
    setSaving(true); setError('');
    try {
      await requestJson(`/api/inventory-sessions/${detail.session.id}/cancel`, { method: 'POST', body: '{}' });
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось отменить инвентаризацию'); }
    finally { setSaving(false); }
  }

  const progress = detail?.session.totalItems ? Math.round(detail.session.countedItems / detail.session.totalItems * 100) : 0;
  const initialLoadFailed = !loading && !loadedOnce && Boolean(error);
  const activeSession = sessions.find((session) => session.status === 'in_progress') || null;

  return <>
    <section className="page-heading inventory-heading">
      <div><p className="eyebrow">Фактический пересчёт</p><h1>Инвентаризация</h1><p className="heading-copy">Последовательно пересчитайте каждое комплектующее. Прогресс сохраняется после каждой позиции.</p></div>
      <div className="heading-actions">
        {detail?.session.status === 'in_progress' && <button className="secondary-button" onClick={load}>↻ Синхронизировать</button>}
        {detail && detail.session.status !== 'in_progress' && <button className="secondary-button" onClick={() => { sessionRequestRef.current += 1; setDetail(null); }}>← К истории</button>}
      </div>
    </section>
    {error && <div className="context-banner error-banner"><span>!</span><p><strong>{error}</strong></p></div>}
    {canCount && <details className="panel workspace-disclosure"><summary><span><strong>Сканеры и подключение телефона</strong><small>{scanner?.devices.filter((device) => device.active).length || 0} подключённых устройств · сканов к проверке: {scanner?.events.length || 0}</small></span></summary><section className="scanner-setup-card">
      <div><p className="eyebrow">Подключение телефона</p><h2>Сканер серийников</h2><p>Установите отдельное приложение, один раз вставьте персональный токен — и сканы будут попадать в выбранную позицию.</p></div>
      <div className="scanner-setup-actions"><a className="secondary-button" href="/downloads/Founders-Scanner.apk" download>↓ Скачать APK</a><button className="primary-button" onClick={createScannerAccess} disabled={saving}>＋ Создать токен</button></div>
      {scannerToken && <div className="scanner-token"><span>Скопируйте сейчас — второй раз токен не показывается</span><code>{scannerToken}</code><button type="button" onClick={() => navigator.clipboard.writeText(scannerToken)}>Копировать</button></div>}
      <div className="scanner-devices">{(scanner?.devices || []).map((device) => { const online = device.active && scannerIsOnline(device.lastSeenAt); return <span key={device.id}><i className={online ? 'online' : ''} /><b>{device.name}</b><small>{!device.active ? 'отключён' : online ? `на связи · ${shortDate(device.lastSeenAt)}` : device.lastSeenAt ? `не в сети · был ${shortDate(device.lastSeenAt)}` : 'ещё не подключался'}</small>{canManage && device.active && <button type="button" disabled={saving} onClick={() => revokeScannerAccess(device.id, device.name)}>Отключить</button>}</span>; })}{!scanner?.devices.length && <small>Подключённых сканеров пока нет.</small>}</div>
      {scanner && <div className="scanner-event-queue"><div className="scanner-event-head"><span>Требуют внимания</span><b>{scanner.events.length}</b></div>{scanner.events.length ? scanner.events.map((event) => <article key={event.id} className={event.status}><span className="scanner-event-state">{event.status === 'conflict' ? '!' : '○'}</span><div><strong>{event.serialNumber}</strong><small>{event.error || (event.status === 'pending' ? 'Скан сделан без активной позиции' : 'Нужно проверить скан')}{event.productName ? ` · ${event.productName}` : ''}</small></div><time>{event.deviceName} · {shortDate(event.createdAt)}</time></article>) : <small className="scanner-event-empty">Необработанных и конфликтных сканов нет.</small>}</div>}
    </section></details>}

    {loading ? <div className="panel loading-panel">Загружаем сессию…</div> : detail ? <>
      <section className="inventory-session-bar">
        <div><p className="eyebrow">{detail.session.number}{' // '}{detail.session.warehouseName}</p><strong>{detail.session.countedItems} из {detail.session.totalItems}</strong><span>позиций проверено</span></div>
        <div className="inventory-progress"><i style={{ width: `${progress}%` }} /></div>
        <div className="inventory-session-stats"><span><b>{progress}%</b> готово</span><span className={detail.session.discrepancyItems ? 'negative' : ''}><b>{detail.session.discrepancyItems}</b> расхождений</span><span><b>{detail.session.varianceUnits}</b> единиц разницы</span></div>
      </section>

      {activeItem && <section className="panel count-console">
        <div className="count-console-index"><span>{String(activeItem.position).padStart(2, '0')}</span><small>/ {detail.session.totalItems}</small></div>
        <div className="count-product"><p className="eyebrow">{activeItem.category}{' // '}{activeItem.sku}</p><h2>{activeItem.productName}</h2><span>{activeItem.unit}</span></div>
        <div className="count-reference">
          <span>По системе</span>
          <strong>{blindCount && activeItem.actualQuantity === null ? '••' : activeItem.expectedQuantity}</strong>
          <button type="button" onClick={() => setBlindCount((value) => !value)}>{blindCount ? 'Показать' : 'Слепой подсчёт'}</button>
        </div>
        {!activeItem.serialTracked ? <div className="count-entry">
          <label><span>Фактически найдено</span><input autoFocus inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value.replace(/\D/g, ''))} onKeyDown={handleQuantityKey} placeholder="0" disabled={!editable || saving} /></label>
          <div className="count-quick-actions"><button type="button" onClick={() => saveCount(activeItem.expectedQuantity)} disabled={!editable || saving || blindCount} title={blindCount ? 'Недоступно в слепом подсчёте' : undefined}>✓ Совпало</button><button type="button" onClick={() => saveCount(0)} disabled={!editable || saving}>Ø Нет на складе</button></div>
          <label><span>Комментарий к расхождению</span><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Например: лежит в ремонте" disabled={!editable || saving} /></label>
          <button className="primary-button count-save" onClick={() => saveCount()} disabled={!editable || saving}>{saving ? 'Сохраняем…' : 'Сохранить и дальше →'}</button>
        </div> : <div className="count-entry serial-count-entry"><div className="serial-count-progress"><span>Найдено</span><strong>{activeItem.serialUnits.filter((unit) => unit.scanned).length} / {activeItem.serialUnits.length}</strong><small>Отсканируйте каждую физически найденную единицу. Несканированные после подтверждения станут недостачей.</small></div><form onSubmit={scanSerial}><label><span>Серийный номер</span><input autoFocus value={serialNumber} onChange={(event) => setSerialNumber(event.target.value)} placeholder="Сканируйте или введите S/N" autoCapitalize="characters" disabled={!editable || saving} /></label><button className="secondary-button" disabled={!editable || saving || !serialNumber.trim()}>Добавить</button></form><button className={`primary-button ${scanner?.activeTarget?.inventorySessionItemId === activeItem.id ? 'scanner-live' : ''}`} type="button" onClick={startPhoneScanner} disabled={!editable || saving}>{scanner?.activeTarget?.inventorySessionItemId === activeItem.id ? `● Телефон подключён · ${scanner.activeTarget.captured}/${scanner.activeTarget.quantity}` : '▣ Сканировать телефоном'}</button><div className="serial-inventory-list">{activeItem.serialUnits.map((unit) => <span key={unit.id} className={unit.scanned ? 'found' : ''}><i>{unit.scanned ? '✓' : '○'}</i><b>{blindCount && !unit.scanned ? '••••••••' : unit.serialNumber}</b><small>{unit.scanned ? `найден${unit.scannedByName ? ` · ${unit.scannedByName}` : ''}` : 'ожидается'}</small></span>)}</div><label><span>Комментарий</span><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Например: одна карта передана в сервис" disabled={!editable || saving} /></label><button className="primary-button count-save" onClick={confirmSerials} disabled={!editable || saving}>{saving ? 'Сохраняем…' : 'Зафиксировать найденные →'}</button></div>}
      </section>}

      <section className="panel inventory-list-panel">
        <div className="panel-heading inventory-toolbar">
          <div><p className="eyebrow">COUNT QUEUE</p><h2>Все комплектующие</h2></div>
          <div className="inventory-filters">
            {(['all', 'uncounted', 'variance'] as const).map((filter) => <button key={filter} className={view === filter ? 'active' : ''} onClick={() => setView(filter)}>{filter === 'all' ? 'Все' : filter === 'uncounted' ? 'Не проверено' : 'Расхождения'}</button>)}
          </div>
          <label className="module-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SKU или название" /></label>
        </div>
        <div className="inventory-count-list">
          {filteredItems.map((item) => <button type="button" key={item.id} onClick={() => selectItem(item)} className={`${activeItemId === item.id ? 'active' : ''} ${item.actualQuantity === null ? 'uncounted' : item.variance ? 'variance' : 'matched'}`}>
            <span className="count-status">{item.actualQuantity === null ? '○' : item.variance ? '!' : '✓'}</span>
            <span className="count-position">{String(item.position).padStart(2, '0')}</span>
            <span className="count-item-name"><b>{item.productName} {item.serialTracked && <em className="serial-badge">S/N</em>}</b><small>{item.sku} · {item.category}{item.serialTracked ? ` · найдено ${item.serialUnits.filter((unit) => unit.scanned).length}/${item.serialUnits.length}` : ''}{item.countedByName ? ` · ${item.countedByName}` : ''}</small></span>
            <span className="count-expected">система <b>{blindCount && item.actualQuantity === null ? '••' : item.expectedQuantity}</b></span>
            <span className="count-actual">факт <b>{item.actualQuantity ?? '—'}</b></span>
            <span className="count-variance">{item.variance === null ? 'не проверено' : item.variance === 0 ? 'совпало' : `${item.variance > 0 ? '+' : ''}${item.variance}`}</span>
          </button>)}
          {!filteredItems.length && <div className="empty-state"><strong>В этом фильтре позиций нет</strong></div>}
        </div>
      </section>

      {canManage && detail.session.status === 'in_progress' && <section className="inventory-finish-bar"><div><strong>Завершение применит расхождения к реальному складу</strong><span>До завершения остатки и FIFO-партии не изменяются.</span></div><button className="danger-button" onClick={cancelInventory} disabled={saving}>Отменить сессию</button><button className="primary-button" onClick={completeInventory} disabled={saving || detail.session.countedItems !== detail.session.totalItems}>Завершить и применить</button></section>}
    </> : initialLoadFailed ? <section className="panel access-denied"><span>!</span><div><h2>Инвентаризация не загрузилась</h2><p>Проверьте соединение с сервером и повторите запрос.</p><button className="secondary-button" onClick={load}>Повторить</button></div></section> : activeSession ? <section className="panel access-denied"><span>!</span><div><h2>Активная сессия не открылась</h2><p>{activeSession.number} уже идёт — новая инвентаризация не будет создана поверх неё.</p><button className="secondary-button" onClick={() => { void openSession(activeSession.id).catch(() => {}); }}>Открыть повторно</button></div></section> : <>
      <section className="panel inventory-empty">
        <span>◎</span><div><p className="eyebrow">Новая инвентаризация</p><h2>Склад готов к пересчёту</h2><p>При запуске зафиксируем текущие остатки и построим очередь из каждого активного комплектующего.</p></div>
        {canManage && <button className="primary-button" onClick={startInventory} disabled={saving}>Начать подсчёт</button>}
      </section>
      {sessions.length > 0 && <section className="panel inventory-history"><div className="panel-heading"><div><p className="eyebrow">Завершённые пересчёты</p><h2>История инвентаризаций</h2></div></div><div>{sessions.map((session) => <button key={session.id} onClick={() => { void openSession(session.id).catch(() => {}); }}><span className={`stock-state ${session.status === 'completed' ? 'ready' : 'muted'}`}>{sessionStatus[session.status]}</span><strong>{session.number}</strong><span>{session.warehouseName}</span><span>{session.countedItems} / {session.totalItems}</span><span className={session.discrepancyItems ? 'negative' : ''}>{session.discrepancyItems} расхождений</span><time>{shortDate(session.completedAt || session.startedAt)}</time></button>)}</div></section>}
    </>}
  </>;
}
