'use client';

import { GlobalSearch, type SearchResult } from './global-search';
import { DashboardPeriod, periodQuery, type PeriodChoice } from './dashboard-period';
import { PersonalDraft, type DraftControls } from './personal-draft';
import { OperationNote } from './operation-note';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceDialog } from './workspace-dialog';
import { CloseIcon } from './close-icon';
import { AppearanceDialog, useAppearance } from './appearance';
import { PcConfigurator } from './pc-configurator';
import { availableStock, emptyPcConfiguration, pcEstimatedCost, returnLineAmount, type PcConfiguration } from './pc-configurator-model';
import { PcBuildsPanel } from './pc-builds-panel';
import type { PcBuild } from './types';
import { CatalogPanel } from './catalog-panel';
import { ContactsPanel } from './contacts-panel';
import { FinancePanel } from './finance-panel';
import { InventoryPanel } from './inventory-panel';
import { MarketPanel } from './market-panel';
import { ImportPanel } from './import-panel';
import { OperationsWorkspace, OperationDrawer } from './operations-workspace';
import { SalePaymentBuilder, PAYMENT_METHOD_LABELS, paymentDraftQuote, type SalePaymentPartDraft } from './sale-payment-builder';
import { warrantyMonthValue } from './sale-warranty';
import { requestJson } from './api-client';
import { PRODUCT_CATEGORIES } from './product-categories';
import type { CatalogData, Contact, DashboardData, DashboardDeepLink, InventoryUnit, Operation, OperationDetailData, OperationDocument, Role, SessionUser, TaxSettings, TeamUser } from './types';
import { StockPicker } from './stock-picker';
import { AiTeamPanel } from './ai-team-panel';

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'muted';

const navGroups = [
  {
    title: 'Работа',
    items: [
      { icon: '⌁', label: 'Пульс', title: 'Обзор' },
      { icon: '□', label: 'Товары', title: 'Склад' },
      { icon: '▣', label: 'Сборки' },
      { icon: '↗', label: 'Продажи' },
      { icon: '↓', label: 'Закупки' },
      { icon: '₸', label: 'Деньги' },
    ],
  },
  {
    title: 'Учёт',
    items: [
      { icon: '⊙', label: 'Инвентаризация' },
      { icon: '↩', label: 'Возвраты' },
      { icon: '◎', label: 'Клиенты', title: 'Контакты' },
    ],
  },
  {
    title: 'Инструменты',
    items: [{ icon: '⌕', label: 'Поиск комплектующих' }, { icon: '⇩', label: 'Импорт', title: 'Импорт данных' }],
  },
];
const nav = navGroups.flatMap((group) => group.items);
const mobilePrimarySections = ['Товары', 'Продажи', 'Закупки', 'Деньги'];

const roleLabels: Record<Role, string> = {
  owner: 'Владелец', admin: 'Администратор', manager: 'Менеджер', staff: 'Сотрудник', viewer: 'Наблюдатель',
};
const typeLabels: Record<string, string> = {
  sale: 'Продажа', expense: 'Расход', purchase: 'Закупка', return: 'Возврат', transfer: 'Перевод', adjustment: 'Корректировка',
};
const statusLabels: Record<string, string> = {
  draft: 'Черновик', pending: 'Ожидает', paid: 'Оплачено', partial: 'Частично', overdue: 'Просрочено', cancelled: 'Отменено', closed: 'Закрыто',
};

function statusTone(status: string): Tone {
  if (['paid', 'closed'].includes(status)) return 'green';
  if (status === 'overdue') return 'red';
  if (['pending', 'partial'].includes(status)) return 'amber';
  if (status === 'cancelled') return 'muted';
  return 'blue';
}

function money(value: number | null) {
  return value === null ? 'Скрыто' : `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

const focusableSelector = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableElements(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0);
}

function Status({ children, tone }: { children: React.ReactNode; tone: Tone }) {
  return <span className={`status status-${tone}`}><i />{children}</span>;
}

export function Dashboard({ user, onSignedOut, initialDeepLink }: { user: SessionUser; onSignedOut: () => void; initialDeepLink?: DashboardDeepLink }) {
  const appearance = useAppearance(user.id);
  const [active, setActive] = useState<string>(initialDeepLink?.section || 'Пульс');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [operationOpen, setOperationOpen] = useState(initialDeepLink?.action === 'new-sale' && user.canCreateOperations);
  const [operationTypeOverride, setOperationTypeOverride] = useState<string | null>(null);
  const [operationRevision, setOperationRevision] = useState(0);
  const [savedPcBuild,setSavedPcBuild] = useState<PcBuild|null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen,setSearchOpen] = useState(false);
  const [searchRevision,setSearchRevision]=useState(0);
  const [searchTarget,setSearchTarget] = useState<SearchResult|null>(null);
  const [period,setPeriod] = useState<PeriodChoice>({mode:'all'});
  const [refresh,setRefresh] = useState(0);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLElement>(null);

  async function loadDashboard() { setRefresh(r=>r+1); }

  useEffect(() => {
    let cancelled = false;
    requestJson(`/api/dashboard?${periodQuery(period)}`)
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить данные'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [period, refresh]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (!operationOpen && !mobileMenuOpen && !document.querySelector('dialog[open], [role="dialog"]') && (event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase('ru') === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, [active, mobileMenuOpen, operationOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : mobileMenuTriggerRef.current;
    const menu = mobileMenuRef.current;
    const focusFrame = window.requestAnimationFrame(() => focusableElements(menu || document.body)[0]?.focus());
    function handleMenuKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !menu) return;
      const focusable = focusableElements(menu);
      if (focusable.length === 0) {
        event.preventDefault();
        menu.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', handleMenuKeys);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleMenuKeys);
      previouslyFocused?.focus();
    };
  }, [mobileMenuOpen]);

  function openSection(section: string) {
    setSearchTarget(null);
    setActive(section);
    setQuery('');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (section === 'Пульс') void loadDashboard();
  }

  function openOperation(type?: string) {
    setSavedPcBuild(null);
    setOperationTypeOverride(type || null);
    setOperationOpen(true);
  }

  async function signOut() {
    await requestJson('/api/auth/logout', { method: 'POST', body: '{}' });
    onSignedOut();
  }

  const visibleOperations = useMemo(() => {
    const operations = data?.operations || [];
    const sectionFiltered = active === 'Продажи' ? operations.filter((item) => item.type === 'sale')
      : active === 'Возвраты' ? operations.filter((item) => item.type === 'return')
        : active === 'Деньги' ? operations.filter((item) => ['sale', 'expense', 'purchase', 'return'].includes(item.type)) : operations;
    const normalized = query.trim().toLocaleLowerCase('ru');
    return normalized ? sectionFiltered.filter((item) =>
      [item.number, item.clientName, item.channel, statusLabels[item.status]].some((value) => value?.toLocaleLowerCase('ru').includes(normalized)),
    ) : sectionFiltered;
  }, [active, data, query]);

  const financeHidden = !user.canViewFinance;
  const summary = data?.summary;
  const maximumBar = Math.max(...(data?.dailyRevenue.map((item) => item.value) || [0]), 1);
  const operationPreset = active === 'Закупки' ? 'purchase' : active === 'Возвраты' ? 'return' : 'sale';
  const showGlobalCreate = active === 'Пульс' && user.canCreateOperations;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">F</span><span><strong>Founders Core</strong></span></div>
        <nav aria-label="Основные разделы">
          {navGroups.map((group) => <div className="nav-group" key={group.title}><p className="nav-title">{group.title}</p>{group.items.map((item) => <button key={item.label} className={`nav-item ${active === item.label ? 'active' : ''}`} onClick={() => openSection(item.label)}><span className="nav-icon">{item.icon}</span><span>{item.title || item.label}</span></button>)}</div>)}
          <p className="nav-title nav-title-spaced">Система</p>
          {user.canManageUsers && <button className={`nav-item ${active === 'Команда' ? 'active' : ''}`} onClick={() => openSection('Команда')}><span className="nav-icon">◌</span><span>Команда</span></button>}
          {user.role === 'owner' && <button className={`nav-item ${active === 'Команда ИИ' ? 'active' : ''}`} onClick={() => openSection('Команда ИИ')}><span className="nav-icon" aria-hidden="true">✦</span><span>Команда ИИ</span></button>}
          <button className={`nav-item ${active === 'Настройки' ? 'active' : ''}`} onClick={() => openSection('Настройки')}><span className="nav-icon">⚙</span><span>Настройки</span></button>
        </nav>
        <div className="sidebar-footer"><div className="workspace-avatar">{user.displayName.slice(0, 2).toUpperCase()}</div><span><strong>{user.businessName}</strong><small>{roleLabels[user.role]} · {user.login}</small></span><button onClick={signOut} aria-label="Выйти">↪</button></div>
      </aside>

      <main className="main">
        <header className={`topbar ${active === 'Пульс' ? 'topbar-dashboard' : 'topbar-contextual'}`}>
          <div className="mobile-brand"><span className="brand-mark">F</span><strong>Founders Core</strong></div>
          <button type="button" className="site-search-trigger" onClick={()=>setSearchOpen(true)}><span>⌕ Поиск по сайту</span><kbd>Ctrl K</kbd></button>
          <div className="top-actions"><button type="button" className="appearance-trigger" onClick={appearance.open}><span aria-hidden="true">◐</span> Оформление</button>{error && <div className="system-status offline"><i />Нет связи</div>}{showGlobalCreate && <button className="primary-button" onClick={() => openOperation('sale')}><span>＋</span> Новая продажа</button>}</div>
        </header>

        <div className="page">
          {active === 'Команда ИИ' && user.role === 'owner' ? <AiTeamPanel /> : active === 'Поиск комплектующих' ? <MarketPanel /> : <>
          {active === 'Сборки' ? <PcBuildsPanel key={`builds-${operationRevision}`} user={user} onSell={build=>{setSavedPcBuild(build);setOperationTypeOverride('sale');setOperationOpen(true);}} /> : active === 'Продажи' ? <OperationsWorkspace key={`sale-${operationRevision}`} type="sale" user={user} onCreate={() => openOperation('sale')} /> : active === 'Закупки' ? <OperationsWorkspace key={`purchase-${operationRevision}`} type="purchase" user={user} onCreate={() => openOperation('purchase')} /> : active === 'Возвраты' ? <OperationsWorkspace key={`return-${operationRevision}`} type="return" user={user} onCreate={() => openOperation('return')} /> : active === 'Деньги' ? <FinancePanel user={user} /> : active === 'Товары' ? <CatalogPanel key={`catalog-${searchRevision}`} initialProductId={searchTarget?.kind==='product'?searchTarget.id:searchTarget?.kind==='serial'?searchTarget.productId:undefined} user={user} onCreatePurchase={() => openOperation('purchase')} onOpenPurchases={() => openSection('Закупки')} /> : active === 'Инвентаризация' ? <InventoryPanel user={user} /> : active === 'Импорт' ? <ImportPanel user={user} onOpenInventory={() => openSection('Инвентаризация')} /> : active === 'Клиенты' ? <ContactsPanel key={`contacts-${searchRevision}`} initialQuery={searchTarget?.kind==='contact'?searchTarget.title:undefined} user={user} /> : active === 'Команда' ? <TeamPanel currentUser={user} /> : active === 'Настройки' ? <SettingsPanel user={user} onSignedOut={onSignedOut} onAppearance={appearance.open} /> : (
            <>
              <section className="page-heading"><div><p className="eyebrow">{data?.period?.from && data?.period?.to ? `${data.period.from.split('-').reverse().join('.')} — ${data.period.to.split('-').reverse().join('.')}` : 'Показатели за всё время'}</p><h1>{active === 'Пульс' ? 'Обзор бизнеса' : active}</h1><p className="heading-copy">Продажи, деньги и склад — главное на одном экране.</p></div><button className="secondary-button" onClick={loadDashboard}>↻ Обновить</button></section>
              <DashboardPeriod value={period} onChange={next=>{setData(null);setLoading(true);setPeriod(next);}} />
              {error && <div className="context-banner error-banner"><span>!</span><p><strong>{error}</strong></p></div>}
              {loading && !data ? <div className="panel loading-panel">Загружаем данные…</div> : !data ? (
                <section className="panel access-denied"><span>!</span><div><h2>Данные Пульса не загружены</h2><p>Проверьте соединение с сервером и повторите запрос.</p><button className="secondary-button" onClick={loadDashboard}>Повторить</button></div></section>
              ) : (
                <>
                  <section className="metrics-grid" aria-label="Ключевые показатели">
                    <article className="metric-card metric-primary"><div className="metric-label"><span>Выручка</span><Status tone="green">Продажи</Status></div><strong>{money(summary?.revenue ?? null)}</strong><div className="bar-chart" role="img" aria-label={`Выручка за выбранный период. ${data.dailyRevenue.map(item => `${item.day}: ${money(item.value)}`).join('; ')}`}>{data.dailyRevenue.map((item) => <i key={item.day} className={item.value > 0 ? 'has-revenue' : ''} title={`${new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short', timeZone:'UTC'}).format(new Date(item.day))}: ${money(item.value)}`} style={{ height: `${item.value > 0 ? Math.max(2, item.value / maximumBar * 100) : 0}%` }} />)}</div><div className="chart-caption"><span>{data.dailyRevenue[0]?.day.slice(5).split('-').reverse().join('.')}</span><span>{data.period?.bucket==='month'?'По месяцам':'По дням'}</span><span>{data.dailyRevenue.at(-1)?.day.slice(5).split('-').reverse().join('.')}</span></div></article>
                    <article className="metric-card"><div className="metric-label"><span>Чистая прибыль</span><span className="muted">Себестоимость, комиссии, расходы и налог учтены</span></div><strong className={!financeHidden && (summary?.profit || 0) >= 0 ? 'positive' : ''}>{money(summary?.profit ?? null)}</strong><dl className="stat-list"><div><dt>Себестоимость</dt><dd>{money(summary?.cost ?? null)}</dd></div><div><dt>Комиссии банка</dt><dd>{money(summary?.bankFees ?? null)}</dd></div><div><dt>Расходы</dt><dd>{money(summary?.expenses ?? null)}</dd></div><div><dt>Начисленный налог</dt><dd>{money(summary?.tax ?? null)}</dd></div><div><dt>Freedom бонусы</dt><dd className="positive">{financeHidden ? 'Скрыто' : `+${money(summary?.bonusIncome ?? null)}`}</dd></div></dl></article>
                    <article className="metric-card"><div className="metric-label"><span>Склад</span><span className="muted">Текущие остатки</span></div><strong>{data.inventory.products || 0} <small>позиций</small></strong><dl className="stat-list"><div><dt>Стоимость остатков</dt><dd>{money(data.inventory.stockValue ?? null)}</dd></div><div><dt>Клиентов</dt><dd>{data.inventory.contacts || 0}</dd></div></dl></article>
                  </section>
                  <OperationsPanel operations={visibleOperations.slice(0, 7)} total={visibleOperations.length} user={user} onChanged={loadDashboard} />
                </>
              )}
            </>
          )}
          </>}
        </div>
      </main>

      <AppearanceDialog appearance={appearance} />
      {searchOpen&&<GlobalSearch onClose={()=>setSearchOpen(false)} onSelect={item=>{setSearchOpen(false);setSearchRevision(n=>n+1);if(item.kind==='product'||item.kind==='serial')openSection('Товары');else if(item.kind==='contact')openSection('Клиенты');setSearchTarget(item);}}/>}
      {searchTarget?.kind==='operation'&&<OperationDrawer id={searchTarget.id} user={user} onClose={()=>setSearchTarget(null)} onChanged={loadDashboard}/>}

      <nav className="mobile-nav" aria-label="Мобильная навигация">
        {nav.filter((item) => mobilePrimarySections.includes(item.label)).map((item) => <button key={item.label} className={active === item.label ? 'active' : ''} onClick={() => openSection(item.label)}><span>{item.icon}</span><small>{item.label === 'Инвентаризация' ? 'Пересчёт' : item.title || item.label}</small></button>)}
        <button ref={mobileMenuTriggerRef} className={mobileMenuOpen || !mobilePrimarySections.includes(active) ? 'active' : ''} onClick={() => setMobileMenuOpen((value) => !value)} aria-expanded={mobileMenuOpen} aria-haspopup="dialog" aria-controls="mobile-section-menu"><span>☰</span><small>Ещё</small></button>
      </nav>
      {mobileMenuOpen && <div className="mobile-menu-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileMenuOpen(false); }}>
        <section ref={mobileMenuRef} id="mobile-section-menu" tabIndex={-1} className="mobile-menu" role="dialog" aria-modal="true" aria-labelledby="mobile-section-menu-title">
          <header><div><p className="eyebrow">Навигация</p><h2 id="mobile-section-menu-title">Все разделы</h2></div><button onClick={() => setMobileMenuOpen(false)} aria-label="Закрыть"><CloseIcon /></button></header>
          <div>{nav.filter((item) => !mobilePrimarySections.includes(item.label)).map((item) => <button key={item.label} className={active === item.label ? 'active' : ''} onClick={() => openSection(item.label)}><span>{item.icon}</span><strong>{item.title || item.label}</strong></button>)}
            {user.canManageUsers && <button className={active === 'Команда' ? 'active' : ''} onClick={() => openSection('Команда')}><span>◌</span><strong>Команда</strong></button>}
            {user.role === 'owner' && <button className={active === 'Команда ИИ' ? 'active' : ''} onClick={() => openSection('Команда ИИ')}><span aria-hidden="true">✦</span><strong>Команда ИИ</strong></button>}
            <button className={active === 'Настройки' ? 'active' : ''} onClick={() => openSection('Настройки')}><span>⚙</span><strong>Настройки</strong></button>
          </div>
          <button className="mobile-signout" onClick={signOut}>↪ Выйти из аккаунта</button>
        </section>
      </div>}
      {operationOpen && <OperationModal savedBuild={savedPcBuild} user={user} defaultType={operationTypeOverride || operationPreset} onClose={() => { setOperationOpen(false); setOperationTypeOverride(null); setSavedPcBuild(null); }} onCreated={async () => { setOperationOpen(false); setOperationTypeOverride(null); setSavedPcBuild(null); setOperationRevision((value) => value + 1); await loadDashboard(); }} />}
    </div>
  );
}

function OperationsPanel({ operations, total, user, onChanged }: { operations: Operation[]; total: number; user: SessionUser; onChanged: () => Promise<void> }) {
  const [selected,setSelected]=useState<string|null>(null);
  return <><section className="panel operations-panel"><div className="panel-heading operations-heading"><div><p className="eyebrow">Последние события</p><h2>Операции</h2></div><div className="table-actions"><span>{operations.length} из {total}</span></div></div><div className="table-scroll"><table className="pulse-table"><thead><tr><th>Документ</th><th>Тип</th><th>Клиент</th><th>Сумма</th><th>Статус</th><th>Дата</th></tr></thead><tbody>{operations.map((item) => <tr key={item.id}><td><button type="button" className="document-link" onClick={()=>setSelected(item.id)}>{item.number}</button><OperationNote note={item.note} preview /></td><td>{typeLabels[item.type] || item.type}</td><td>{item.clientName}</td><td className="amount">{money(item.amount)}</td><td><Status tone={statusTone(item.status)}>{statusLabels[item.status] || item.status}</Status></td><td className="muted">{formatDate(item.occurredAt)}</td></tr>)}</tbody></table>{operations.length === 0 && <div className="empty-state"><strong>Пока нет операций</strong><span>Создайте первую продажу, расход или возврат — показатели пересчитаются автоматически.</span></div>}</div></section>{selected&&<OperationDrawer id={selected} user={user} onClose={()=>setSelected(null)} onChanged={onChanged}/>}</>;
}

type DraftLine = {
  key: string; productId: string | null; sku: string; name: string; category: string; quantity: number;
  unitPrice: number; unitCost: number; stock: number;
  serialTracked: boolean; unitIds: string[]; isNew: boolean;
};

type OperationDraft = { status:string;clientName:string;contactId:string;productId:string;purchaseProductMode:'new'|'existing';newProductName:string;newProductCategory:string;newProductSerialTracked:boolean;quantity:string;amount:string;cost:string;channel:string;note:string;dueAt:string;occurredAt:string;taxable:boolean;taxableAmount:string;taxBaseManual:boolean;bonusMode:'none'|'percent'|'fixed';bonusRate:string;bonusAmount:string;receiveStock:boolean;paymentParts:SalePaymentPartDraft[];items:DraftLine[];saleMode:'parts'|'pc';pc:PcConfiguration;requestKey:string;warrantyMonths:string;warrantyMonthsEdited:boolean };
type OperationModalProps = {user:SessionUser;defaultType:string;onClose:()=>void;onCreated:()=>Promise<void>;savedBuild?:PcBuild|null};
function OperationModal(props:OperationModalProps) {
  const [kind,setKind]=useState(props.user.canViewFinance?props.defaultType:'sale');
  if(props.user.canViewFinance&&['sale','purchase'].includes(kind)&&!props.savedBuild)return <PersonalDraft key={kind} user={props.user} scope={kind} onClose={props.onClose}>{(initial,controls)=><OperationForm {...props} onClose={()=>{if(controls.canClose())props.onClose();}} defaultType={kind} onSwitch={next=>{if(controls.canClose())setKind(next);}} initialDraft={initial as Partial<OperationDraft>} draft={controls}/>}</PersonalDraft>;
  return <OperationForm key={kind} {...props} defaultType={kind} onSwitch={setKind}/>;
}
function OperationForm({ user, defaultType, onClose, onCreated, savedBuild = null, initialDraft = {}, draft, onSwitch }: OperationModalProps & {initialDraft?:Partial<OperationDraft>;draft?:DraftControls;onSwitch:(kind:string)=>void}) {
  const initialType = user.canViewFinance ? defaultType : 'sale';
  const type = initialType;
  const [status, setStatus] = useState(initialDraft.status ?? (user.canViewFinance && initialType !== 'sale' ? 'paid' : 'pending'));
  const [clientName, setClientName] = useState(initialDraft.clientName ?? (''));
  const [contactId, setContactId] = useState(initialDraft.contactId ?? (''));
  const [productId, setProductId] = useState(initialDraft.productId ?? (''));
  const [purchaseProductMode, setPurchaseProductMode] = useState<'new' | 'existing'>(initialDraft.purchaseProductMode ?? (initialType === 'purchase' ? 'new' : 'existing'));
  const [newProductName, setNewProductName] = useState(initialDraft.newProductName ?? (''));
  const [newProductCategory, setNewProductCategory] = useState(initialDraft.newProductCategory ?? (''));
  const [newProductSerialTracked, setNewProductSerialTracked] = useState(initialDraft.newProductSerialTracked ?? (false));
  const [quantity, setQuantity] = useState(initialDraft.quantity ?? ('1'));
  const [amount, setAmount] = useState(initialDraft.amount ?? (''));
  const [cost, setCost] = useState(initialDraft.cost ?? (''));
  const [channel, setChannel] = useState(initialDraft.channel ?? ('Магазин'));
  const [note, setNote] = useState(initialDraft.note ?? (''));
  const [dueAt, setDueAt] = useState(initialDraft.dueAt ?? (''));
  const [occurredAt, setOccurredAt] = useState(initialDraft.occurredAt ?? ((() => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,16); })()));
  const [taxable] = useState(initialDraft.taxable ?? (false));
  const [taxableAmount, setTaxableAmount] = useState(initialDraft.taxableAmount ?? (''));
  const [taxBaseManual, setTaxBaseManual] = useState(initialDraft.taxBaseManual ?? (false));
  const [taxSettings, setTaxSettings] = useState<TaxSettings>({ label: 'Налог с оборота', ratePercent: 3, periodType: 'half_year' });
  const [bonusMode, setBonusMode] = useState<'none' | 'percent' | 'fixed'>(initialDraft.bonusMode ?? ('none'));
  const [bonusRate, setBonusRate] = useState(initialDraft.bonusRate ?? (''));
  const [bonusAmount, setBonusAmount] = useState(initialDraft.bonusAmount ?? (''));
  const [receiveStock, setReceiveStock] = useState(initialDraft.receiveStock ?? (true));
  const [paymentParts, setPaymentParts] = useState<SalePaymentPartDraft[]>(initialDraft.paymentParts ?? ([]));
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [items, setItems] = useState<DraftLine[]>(initialDraft.items ?? ([]));
  const [saleMode, setSaleMode] = useState<'parts' | 'pc'>(initialDraft.saleMode ?? (savedBuild?'pc':'parts'));
  const [warrantyMonths, setWarrantyMonths] = useState(initialDraft.warrantyMonths ?? String((initialDraft.saleMode ?? (savedBuild ? 'pc' : 'parts')) === 'pc' ? 12 : 6));
  const [warrantyMonthsEdited, setWarrantyMonthsEdited] = useState(initialDraft.warrantyMonthsEdited ?? false);
  const [pc, setPc] = useState<PcConfiguration>(initialDraft.pc ?? (savedBuild?{name:savedBuild.name,price:savedBuild.plannedPrice===null?'':String(savedBuild.plannedPrice),parts:savedBuild.items.map(i=>({productId:i.productId,quantity:i.quantity,unitIds:i.unitIds}))}:emptyPcConfiguration));
  const [sourceSales, setSourceSales] = useState<OperationDocument[]>([]);
  const [sourceOperationId, setSourceOperationId] = useState('');
  const [sourceDetail, setSourceDetail] = useState<OperationDetailData | null>(null);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({});
  const [returnUnitIds, setReturnUnitIds] = useState<Record<string, string[]>>({});
  const [serialChoices, setSerialChoices] = useState<Record<string, InventoryUnit[]>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [addingLine, setAddingLine] = useState(false);
  const [draftTouched,setDraftTouched]=useState(false);
  const [saleStep, setSaleStep] = useState(0);
  const [openSaleSerials, setOpenSaleSerials] = useState<string[]>([]);
  const [stableRequestKey] = useState(()=>initialDraft.requestKey || crypto.randomUUID());
  const requestKey = useRef(stableRequestKey);
  const addLineBusy = useRef(false);
  const savingRef = useRef(false);
  const formEpoch = useRef(0);
  const sourceRequestRef = useRef(0);
  const modalRef = useRef<HTMLElement>(null);
  const closeRef=useRef(onClose);
  useEffect(()=>{closeRef.current=onClose;},[onClose]);
  const draftSnapshot=JSON.stringify({schemaVersion:1,status,clientName,contactId,productId,purchaseProductMode,newProductName,newProductCategory,newProductSerialTracked,quantity,amount,cost,channel,note,dueAt,occurredAt,taxable,taxableAmount,taxBaseManual,bonusMode,bonusRate,bonusAmount,receiveStock,paymentParts,items,saleMode,pc,requestKey:stableRequestKey,warrantyMonths,warrantyMonthsEdited});
  const changeDraft=draft?.change;
  useEffect(()=>{changeDraft?.(JSON.parse(draftSnapshot),Boolean(draftTouched||clientName||note||amount||newProductName||productId||items.length||pc.parts.length||pc.name));},[draftSnapshot,changeDraft,draftTouched,clientName,note,amount,newProductName,productId,items.length,pc.parts.length,pc.name]);
  const restoredSerialIds=items.filter(i=>i.serialTracked&&i.productId).map(i=>i.productId).sort().join(',');
  useEffect(()=>{const controller=new AbortController();if(!restoredSerialIds||type!=='sale')return;Promise.all(restoredSerialIds.split(',').map(async id=>[id,(await requestJson(`/api/products/${id}/units?status=in_stock&available=1`,{signal:controller.signal})).units] as const)).then(rows=>{if(!controller.signal.aborted)setSerialChoices(Object.fromEntries(rows));}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>controller.abort();},[restoredSerialIds,type]);


  useEffect(() => {
    let cancelled = false;
    Promise.all([requestJson('/api/catalog'), requestJson('/api/contacts'), requestJson('/api/tax/settings')])
      .then(([catalogData, contactsData, taxData]) => {
        if (!cancelled) { setCatalog(catalogData); setContacts(contactsData.contacts); setTaxSettings(taxData); }
      })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить справочники'); });
    requestJson('/api/operations?type=sale').then((result) => {
      if (!cancelled) setSourceSales(result.operations.filter((item: OperationDocument) => ['paid', 'closed'].includes(item.status)));
    }).catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить продажи'); });
    return () => { cancelled = true; };
  }, [user.canViewFinance]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = modalRef.current;
    const focusFrame = window.requestAnimationFrame(() => (focusableElements(modal || document.body)[0] || modal)?.focus());
    function handleModalKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (!savingRef.current && !addLineBusy.current) {
          event.preventDefault();
          closeRef.current();
        }
        return;
      }
      if (event.key !== 'Tab' || !modal) return;
      const focusable = focusableElements(modal);
      if (focusable.length === 0) {
        event.preventDefault();
        modal.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', handleModalKeys);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleModalKeys);
      previouslyFocused?.focus();
    };
  }, []);

  const tracksStock = ['sale', 'purchase', 'return'].includes(type);
  const isPcSale = type === 'sale' && saleMode === 'pc';
  const partDraftItems = items.map(item=>{if(item.isNew)return item;const p=catalog?.products.find(p=>p.id===item.productId);return {...item,stock:p&&!p.archived?availableStock(p):0,name:p?.name||item.name,serialTracked:p?.serialTracked||false};});
  const draftItems: DraftLine[] = isPcSale ? pc.parts.map((part) => {
    const product = catalog?.products.find((item) => item.id === part.productId);
    return { key: part.productId, productId: part.productId, sku: product?.sku || '', name: savedBuild?.items.find(i=>i.productId===part.productId)?.name || product?.name || 'Недоступная комплектующая', category: product?.category || '', quantity: part.quantity, unitPrice: product?.salePrice || 0, unitCost: 0, stock: savedBuild ? part.quantity : product ? availableStock(product) : 0, serialTracked: product?.serialTracked || false, unitIds: part.unitIds, isNew: false };
  }) : partDraftItems;
  const selectedProduct = catalog?.products.find((item) => item.id === productId);

  function selectType(nextType: string) {
    if (nextType !== type) onSwitch(nextType);
  }

  function selectSaleMode(nextMode: 'parts' | 'pc') {
    setSaleMode(nextMode);
    if (!warrantyMonthsEdited) setWarrantyMonths(nextMode === 'pc' ? '12' : '6');
  }

  function selectProduct(nextId: string) {
    setProductId(nextId);
    const product = catalog?.products.find((item) => item.id === nextId);
    if (!product) return;
    setAmount(String((type === 'purchase' ? product.purchasePrice || 0 : product.salePrice) || ''));
    if (user.canViewFinance) setCost(String(product.purchasePrice || ''));
  }

  function changeQuantity(value: string) {
    const cleaned = value.replace(/\D/g, '');
    setQuantity(cleaned);
  }

  async function addLine() {
    if (addLineBusy.current) return;
    addLineBusy.current = true;
    setAddingLine(true);
    const lineEpoch = formEpoch.current;
    try {
      const count = Number(quantity || 0);
      if (!Number.isSafeInteger(count) || count < 1) { setError('Укажите количество'); return; }
      const unitPrice = Number(amount || 0);
      if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) { setError('Укажите цену за единицу'); return; }
      if (type === 'purchase' && purchaseProductMode === 'new') {
        const name = newProductName.trim();
        if (!name) { setError('Укажите название комплектующей'); return; }
        if (!newProductCategory) { setError('Выберите категорию'); return; }
        if ((catalog?.products || []).some((item) => !item.archived && item.name.trim().toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'))
          || items.some((item) => item.name.trim().toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'))) {
          setError('Такая комплектующая уже есть. Выберите «Уже есть на складе».'); return;
        }
        const key = crypto.randomUUID();
        setItems((current) => [...current, {
          key, productId: null, sku: 'создастся автоматически', name, category: newProductCategory,
          quantity: count, unitPrice, unitCost: unitPrice, stock: 0,
          serialTracked: newProductSerialTracked, unitIds: [], isNew: true,
        }]);
        if (newProductSerialTracked) setReceiveStock(false);
        setNewProductName(''); setNewProductSerialTracked(false); setQuantity('1'); setAmount(''); setError('');
        return;
      }
      if (!selectedProduct) { setError('Выберите комплектующую'); return; }
      if (items.some((item) => item.productId === selectedProduct.id)) { setError('Эта комплектующая уже добавлена в документ'); return; }
      const unitCost = type === 'purchase' ? unitPrice : Number(cost || 0);
      if (!Number.isSafeInteger(unitCost) || unitCost < 0) { setError('Проверьте себестоимость за единицу'); return; }
      let availableUnits: InventoryUnit[] = [];
      if (type === 'sale' && selectedProduct.serialTracked) {
        const result = await requestJson(`/api/products/${selectedProduct.id}/units?status=in_stock&available=1`);
        if (lineEpoch !== formEpoch.current) return;
        availableUnits = result.units;
        if (availableUnits.length < count) { setError(`В наличии только ${availableUnits.length} серийных единиц`); return; }
        setSerialChoices((current) => ({ ...current, [selectedProduct.id]: availableUnits }));
      }
      if (lineEpoch !== formEpoch.current) return;
      setItems((current) => [...current, {
        key: selectedProduct.id, productId: selectedProduct.id, sku: selectedProduct.sku, name: selectedProduct.name,
        category: selectedProduct.category,
        quantity: count, unitPrice, unitCost, stock: availableStock(selectedProduct),
        serialTracked: selectedProduct.serialTracked, unitIds: [], isNew: false,
      }]);
      if (type === 'purchase' && selectedProduct.serialTracked) setReceiveStock(false);
      setProductId(''); setQuantity('1'); setAmount(''); setCost(''); setError('');
    } catch (caught) {
      if (lineEpoch === formEpoch.current) setError(caught instanceof Error ? caught.message : 'Не удалось добавить позицию');
    } finally {
      addLineBusy.current = false;
      setAddingLine(false);
    }
  }

  function toggleSaleUnit(productId: string, unitId: string) {
    setItems((current) => current.map((line) => {
      if (line.productId !== productId) return line;
      const selected = line.unitIds.includes(unitId);
      if (!selected && line.unitIds.length >= line.quantity) return line;
      return { ...line, unitIds: selected ? line.unitIds.filter((id) => id !== unitId) : [...line.unitIds, unitId] };
    }));
  }

  async function addSaleProduct(id: string) {
    if (savingRef.current || addLineBusy.current) return;
    const product = catalog?.products.find(item => item.id === id && !item.archived);
    if (!product || availableStock(product) < 1) { setError('Этого товара сейчас нет в свободном остатке.'); return; }
    if (items.some(item => item.productId === id)) { setError('Товар уже добавлен. Измените количество в его строке.'); return; }
    addLineBusy.current = true; setAddingLine(true); setError('');
    try {
      if (product.serialTracked) {
        const result = await requestJson(`/api/products/${id}/units?status=in_stock&available=1`, { signal: AbortSignal.timeout(15000) });
        if (!result.units.length) throw new Error('Нет доступных серийных экземпляров этого товара.');
        setSerialChoices(current => ({ ...current, [id]: result.units }));
        setOpenSaleSerials(current => [...new Set([...current, id])]);
      }
      setItems(current => [...current, { key: id, productId: id, sku: product.sku, name: product.name, category: product.category,
        quantity: 1, unitPrice: product.salePrice || 0, unitCost: product.purchasePrice ?? 0, stock: availableStock(product),
        serialTracked: product.serialTracked, unitIds: [], isNew: false }]);
      setProductId(''); setQuantity('1'); setAmount(''); setCost(''); setDraftTouched(true);
      requestAnimationFrame(() => modalRef.current?.querySelector<HTMLInputElement>(`[data-sale-product-id="${CSS.escape(id)}"] input`)?.focus());
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось добавить товар'); }
    finally { addLineBusy.current = false; setAddingLine(false); }
  }

  function changeSaleLine(key: string, change: Partial<Pick<DraftLine, 'quantity' | 'unitPrice'>>) {
    setItems(current => current.map(line => line.key === key ? { ...line, ...change,
      unitIds: change.quantity === undefined ? line.unitIds : line.unitIds.slice(0, Math.max(0, change.quantity)) } : line));
    setDraftTouched(true);
  }

  function toggleReturnUnit(itemId: string, unitId: string) {
    setReturnUnitIds((current) => {
      const selected = current[itemId] || [];
      return { ...current, [itemId]: selected.includes(unitId) ? selected.filter((id) => id !== unitId) : [...selected, unitId] };
    });
  }

  async function selectSourceSale(id: string) {
    const requestId = ++sourceRequestRef.current;
    setSourceOperationId(id); setSourceDetail(null); setReturnQuantities({}); setReturnUnitIds({});
    if (!id) return;
    try {
      const detail = await requestJson(`/api/operations/${id}`);
      if (sourceRequestRef.current !== requestId) return;
      setSourceDetail(detail);
      setClientName(detail.operation.clientName || '');
    }
    catch (caught) { if (sourceRequestRef.current === requestId) setError(caught instanceof Error ? caught.message : 'Не удалось открыть исходную продажу'); }
  }

  const returnItems = (sourceDetail?.items || []).flatMap((item) => {
    const unitIds = returnUnitIds[item.id] || [];
    const count = item.serialTracked ? unitIds.length : Number(returnQuantities[item.id] || 0);
    return count > 0 ? [{ sourceItemId: item.id, quantity: count, unitIds: item.serialTracked ? unitIds : undefined }] : [];
  });
  const returnCount = (item: OperationDetailData['items'][number]) => item.serialTracked
    ? (returnUnitIds[item.id] || []).length : Number(returnQuantities[item.id] || 0);
  const documentTotal = type === 'return'
    ? (sourceDetail?.items || []).reduce((sum, item) => sum + returnLineAmount(item, returnCount(item)), 0)
    : isPcSale ? Number(pc.price || 0) : items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const pcCost = isPcSale ? savedBuild ? savedBuild.costAmount : pcEstimatedCost(pc.parts, catalog?.products || []) : null;
  const documentCost = type === 'return'
    ? (sourceDetail?.items || []).reduce((sum, item) => sum + returnCount(item) * Number(item.unitCost || 0), 0)
    : isPcSale ? pcCost || 0 : items.reduce((sum, item) => sum + item.unitCost * item.quantity, 0);
  const salePaymentQuotes = paymentParts.map(paymentDraftQuote);
  const saleAssignedAmount = salePaymentQuotes.reduce((sum, quote) => sum + quote.gross, 0);
  const effectiveTaxable = type === 'sale' ? Number(taxBaseManual ? taxableAmount : documentTotal) > 0 : taxable;
  const effectiveTaxableAmount = taxBaseManual
    ? taxableAmount
    : String(documentTotal || '');
  const taxEstimate = effectiveTaxable
    ? Math.round(Number(effectiveTaxableAmount || 0) * taxSettings.ratePercent / 100) : 0;
  const salePaymentFees = salePaymentQuotes.reduce((sum, quote) => sum + quote.actualFee, 0);
  const salePaidAmount = paymentParts.reduce((sum, part, index) => (
    sum + (part.mode === 'received' ? salePaymentQuotes[index].gross : 0)
  ), 0);
  const documentProfit = documentTotal - documentCost - taxEstimate - salePaymentFees;
  const bonusEstimate = type !== 'purchase' || bonusMode === 'none' ? 0
    : bonusMode === 'percent'
      ? Math.round(documentTotal * Number(bonusRate.replace(',', '.') || 0) / 100 * 100) / 100
      : Number(bonusAmount.replace(',', '.') || 0);
  const hasSerialPurchase = type === 'purchase' && items.some((item) => item.serialTracked);

  function saleGoodsError() {
    if (!catalog) return 'Дождитесь загрузки склада.';
    if (productId && !isPcSale && !items.some(item => item.productId === productId)) return 'Добавьте выбранный товар или отмените его выбор.';
    if (!draftItems.length) return isPcSale ? 'Выберите комплектующие для ПК.' : 'Добавьте товар со склада.';
    if (isPcSale && !pc.name.trim()) return 'Укажите название готового ПК.';
    if (!Number.isSafeInteger(documentTotal) || documentTotal <= 0) return 'Укажите цену продажи больше нуля.';
    for (const item of draftItems) {
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > item.stock) return `Проверьте количество «${item.name}»: доступно ${item.stock}.`;
      if (!isPcSale && (!Number.isSafeInteger(item.unitPrice) || item.unitPrice <= 0)) return `Укажите цену «${item.name}».`;
      if (item.serialTracked && (item.unitIds.length !== item.quantity || new Set(item.unitIds).size !== item.quantity)) return `Выберите ${item.quantity} серийных единиц для «${item.name}».`;
    }
    return '';
  }

  function salePaymentError() {
    if (!user.canViewFinance) return 'Для оформления продажи нужен доступ к финансам.';
    if (!paymentParts.length || saleAssignedAmount !== documentTotal || salePaidAmount !== documentTotal || paymentParts.some(part => part.mode !== 'received')) return 'Распределите полную сумму продажи между полученными оплатами.';
    for (const part of paymentParts) {
      const gross = Number(part.customerAmount), net = Number(part.actualReceivedAmount.replace(',', '.'));
      if (!Number.isSafeInteger(gross) || gross <= 0) return 'Укажите положительную сумму для каждого способа оплаты.';
      if (!part.actualReceivedAmount.trim() || !Number.isFinite(net) || net <= 0 || net > gross) return 'Проверьте фактическое поступление: больше нуля и не больше оплаты покупателя.';
      if (['kaspi_installment', 'kaspi_credit', 'freedom_installment', 'freedom_credit'].includes(part.methodCode)) {
        const rate = Number(part.installmentRatePercent.replace(',', '.'));
        if (part.installmentRatePercent.trim() && (!Number.isFinite(rate) || rate < 0 || rate > 100)) return 'Проверьте процент комиссии банка.';
      }
    }
    const base = Number(effectiveTaxableAmount);
    if (!Number.isSafeInteger(base) || base < 0 || base > documentTotal) return 'Налоговая база должна быть от нуля до суммы продажи.';
    return '';
  }

  function showSaleStep(step: number, message = '') {
    setSaleStep(step); setError(message);
    if (message && step === 0) setOpenSaleSerials(draftItems.filter(item => item.serialTracked).map(item => item.key));
    requestAnimationFrame(() => {
      const panel = modalRef.current?.querySelector<HTMLElement>(`[data-sale-step="${step}"]`);
      if (message) {
        panel?.querySelectorAll<HTMLDetailsElement>('details').forEach(details => { details.open = true; });
        panel?.querySelector<HTMLButtonElement>('.pc-composition-toggle[aria-expanded="false"]')?.click();
        const invalidPart = draftItems.find(item => !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > item.stock || (item.serialTracked && (item.unitIds.length !== item.quantity || new Set(item.unitIds).size !== item.quantity)));
        const part = invalidPart && panel?.querySelector<HTMLElement>(`[data-pc-product-id="${CSS.escape(invalidPart.productId || '')}"]`);
        part?.closest('.pc-config-slot')?.querySelector<HTMLButtonElement>('.pc-slot-toggle[aria-expanded="false"]')?.click();
        part?.querySelector<HTMLButtonElement>('.pc-serial-toggle[aria-expanded="false"]')?.click();
      }
      (modalRef.current?.querySelector<HTMLElement>(message ? '.sale-wizard-error' : '.sale-step-heading'))?.focus();
      modalRef.current?.querySelector('.sale-wizard-body')?.scrollTo({ top: 0 });
    });
  }

  function validatePaymentFields() {
    const invalid = modalRef.current?.querySelector<HTMLInputElement>('[data-sale-step="1"] input:invalid');
    if (!invalid) return true;
    showSaleStep(1, 'Проверьте выделенное поле оплаты.');
    requestAnimationFrame(() => { invalid.closest('details')?.setAttribute('open', ''); invalid.reportValidity(); });
    return false;
  }

  function advanceSale(next: number) {
    if (savingRef.current || addLineBusy.current) return;
    const goodsError = next > 0 ? saleGoodsError() : '';
    if (goodsError) { showSaleStep(0, goodsError); return; }
    const paymentError = next > 1 ? salePaymentError() : '';
    if (paymentError) { showSaleStep(1, paymentError); return; }
    // Open the offending disclosure before reporting native field constraints.
    if (next > 1 && !validatePaymentFields()) return;
    showSaleStep(next);
  }

  async function submitSale(event: FormEvent) {
    event.preventDefault();
    if (saleStep < 2) { advanceSale(saleStep + 1); return; }
    const goodsError = saleGoodsError();
    if (goodsError) { showSaleStep(0, goodsError); return; }
    const paymentError = salePaymentError();
    if (paymentError) { showSaleStep(1, paymentError); return; }
    if (!validatePaymentFields()) return;
    if (!occurredAt || !Number.isFinite(new Date(occurredAt).getTime())) { showSaleStep(2, 'Укажите дату и время продажи.'); return; }
    try { warrantyMonthValue(warrantyMonths); } catch (caught) { showSaleStep(2, (caught as Error).message); return; }
    await submit(event);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current || addLineBusy.current) return;
    savingRef.current = true; setSaving(true); draft?.setBusy(true); setError('');
    try {
      if (tracksStock && type !== 'return' && draftItems.length === 0) throw new Error(isPcSale ? 'Выберите комплектующие для ПК' : 'Добавьте хотя бы одну товарную позицию');
      if (isPcSale) {
        if (!pc.name.trim()) throw new Error('Укажите название готового ПК');
        if (!Number.isSafeInteger(documentTotal) || documentTotal <= 0) throw new Error('Укажите общую цену ПК');
        for (const part of draftItems) {
          if (!Number.isSafeInteger(part.quantity) || part.quantity < 1 || part.quantity > part.stock) throw new Error(`Проверьте количество «${part.name}»: доступно ${part.stock}`);
        }
      }
      if (type === 'return' && (!sourceOperationId || returnItems.length === 0)) throw new Error('Выберите исходную продажу и количество возврата');
      if (type === 'sale' && (!user.canViewFinance || !paymentParts.length || salePaidAmount !== documentTotal || saleAssignedAmount !== documentTotal || paymentParts.some(p => p.mode !== 'received'))) throw new Error('Укажите полную оплату продажи: одним способом или несколькими. Для оформления нужен доступ к финансам.');
      const incompleteSerialSale = type === 'sale' && draftItems.find((item) => item.serialTracked && item.unitIds.length !== item.quantity);
      if (incompleteSerialSale) throw new Error(`Выберите ${incompleteSerialSale.quantity} серийных единиц для «${incompleteSerialSale.name}»`);
      await requestJson('/api/operations', { method: 'POST', body: JSON.stringify({
        type, clientName, contactId: contactId || null, productId: productId || null,
        pcBuild: isPcSale ? { name: pc.name.trim() } : undefined,
        savedPcBuildId: savedBuild?.id, buildVersion: savedBuild?.version,
        items: type === 'return' ? returnItems : draftItems.map((item) => ({
          productId: item.productId || undefined,
          newProduct: item.isNew ? { name: item.name, category: item.category, trackingMode: item.serialTracked ? 'serial' : 'quantity' } : undefined,
          quantity: item.quantity, unitPrice: item.unitPrice, unitCost: item.unitCost,
          unitIds: type === 'sale' && item.serialTracked ? item.unitIds : undefined,
        })),
        sourceOperationId: type === 'return' ? sourceOperationId : null,
        requestKey: requestKey.current,
        amount: documentTotal || Number(amount), cost: isPcSale ? 0 : Number(cost || 0), channel, note,
        taxable: type === 'sale' && effectiveTaxable,
        taxableAmount: type === 'sale' ? Number(effectiveTaxableAmount || 0) : 0,
        taxFromPaymentParts: false,
        saleWorkflow: type === 'sale' ? 'completed' : undefined,
        warrantyMonths: type === 'sale' ? warrantyMonthValue(warrantyMonths) : undefined,
        occurredAt: new Date(occurredAt).toISOString(),
        bonusMode: type === 'purchase' ? bonusMode : 'none',
        bonusRatePercent: type === 'purchase' && bonusMode === 'percent' ? Number(bonusRate.replace(',', '.') || 0) : 0,
        bonusAmount: type === 'purchase' && bonusMode === 'fixed' ? Number(bonusAmount.replace(',', '.') || 0) : 0,
        receiveStock: type === 'purchase' ? receiveStock && !items.some((item) => item.serialTracked) : true,
        paymentParts: type === 'sale' ? paymentParts.map((part) => ({
          methodCode: part.methodCode, productCode: part.productCode || null, mode: part.mode,
          customerAmount: Number(part.customerAmount || 0),
          actualReceivedAmount: part.mode === 'received'
            ? Number(part.actualReceivedAmount.replace(',', '.') || 0) : null,
          installmentMonths: Number(part.installmentMonths || 0) || null,
          installmentRatePercent: Number(part.installmentRatePercent.replace(',', '.') || 0),
          invoiceRatePercent: 0.95, serviceVatPercent: 16,
          cashbackRatePercent: Number(part.cashbackRatePercent.replace(',', '.') || 0),
          taxable: part.taxable,
          note: part.note || null,
        })) : undefined,
        status: type === 'sale' ? 'paid' : status,
        dueAt: dueAt ? new Date(`${dueAt}T23:59:00`).toISOString() : null,
      }) });
      await draft?.complete();
      await onCreated();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось создать операцию');
    } finally { savingRef.current = false; setSaving(false); draft?.setBusy(false); }
  }

  const availableTypes = user.canViewFinance ? ['sale', 'expense', 'purchase', 'return'] : ['sale'];
  const operationTitles: Record<string, string> = {
    sale: 'Новая продажа',
    expense: 'Новый расход',
    purchase: 'Новая закупка',
    return: 'Новый возврат',
  };
  const purchaseCategories = [...new Set([...PRODUCT_CATEGORIES, ...(catalog?.products || []).map((item) => item.category)])]
    .sort((left, right) => left.localeCompare(right, 'ru'));

  if (type === 'sale') {
    const locked = saving || addingLine;
    const estimatedCost = isPcSale ? pcCost : catalog ? pcEstimatedCost(items.filter(item => item.productId).map(item => ({ productId: item.productId!, quantity: item.quantity, unitIds: item.unitIds })), catalog.products) : null;
    const buyerName = contactId ? contacts.find(contact => contact.id === contactId)?.name || clientName : clientName;
    return <div className="modal-backdrop operation-backdrop sale-wizard-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !locked) onClose(); }}>
      <section ref={modalRef} tabIndex={-1} className="modal operation-modal sale-wizard" role="dialog" aria-modal="true" aria-labelledby="operation-title" aria-busy={locked}>
        <header className="sale-wizard-header"><div><p className="eyebrow">Продажи</p><h2 id="operation-title">Новая продажа</h2></div><button type="button" className="workspace-close" onClick={onClose} disabled={locked} aria-label="Закрыть новую продажу"><CloseIcon /></button></header>
        <nav className="sale-wizard-steps" aria-label="Шаги новой продажи">{['Товары', 'Оплата', 'Проверка'].map((name, index) => <button key={name} type="button" disabled={locked} aria-current={saleStep === index ? 'step' : undefined} onClick={() => advanceSale(index)}><span>{index < saleStep ? '✓' : index + 1}</span>{name}</button>)}</nav>
        <form noValidate onSubmit={submitSale} onChangeCapture={event => { if (!(event.target as HTMLElement).closest('[data-dialog-filter]')) setDraftTouched(true); }}>
          <div className="sale-wizard-body">
            <h3 className="sale-step-heading sr-only" tabIndex={-1}>{['Выберите товары', 'Укажите оплату', 'Проверьте продажу'][saleStep]}</h3>
            {error && <div className="form-error sale-wizard-error" role="alert" tabIndex={-1}>{error}</div>}
            <section data-sale-step="0" className="sale-wizard-step" hidden={saleStep !== 0} aria-label="Товары">
              <div className="pc-sale-mode" role="group" aria-label="Что продаём"><button type="button" aria-pressed={saleMode === 'parts'} disabled={Boolean(savedBuild) || locked} onClick={() => selectSaleMode('parts')}>Комплектующие</button><button type="button" aria-pressed={saleMode === 'pc'} disabled={Boolean(savedBuild) || locked} onClick={() => selectSaleMode('pc')}>Готовый ПК</button></div>
              {savedBuild ? <section className="sale-saved-build"><h3>{savedBuild.number} · {savedBuild.name}</h3><label><span>Цена всего ПК для покупателя</span><div className="input-suffix"><input inputMode="numeric" value={pc.price} disabled={locked} onChange={event => setPc({ ...pc, price: event.target.value.replace(/\D/g, '') })} /><b>₸</b></div></label><details><summary>Состав · {savedBuild.items.reduce((sum, item) => sum + item.quantity, 0)} комплектующих</summary><ul>{savedBuild.items.map(item => <li key={item.productId}>{item.name} <b>× {item.quantity}</b></li>)}</ul><p className="sale-muted">Состав закреплён в сборке. Продажа спишет именно эти комплектующие.</p></details></section>
                : <div hidden={!isPcSale}><PcConfigurator compact catalog={catalog} value={pc} onChange={setPc} canViewCost={user.canViewFinance} disabled={!isPcSale || locked} onBusy={busy => { addLineBusy.current = busy; setAddingLine(busy); }} /></div>}
              <div className="sale-parts-step" hidden={isPcSale}>
                {catalog ? <StockPicker compact products={catalog.products.filter(product => !items.some(item => item.productId === product.id))} value={productId} onChange={id => void addSaleProduct(id)} disabled={locked} /> : <p role="status">Загружаем склад…</p>}
                {productId && !items.some(item => item.productId === productId) && <div className="sale-pending-line"><p>В черновике остался выбранный товар: {selectedProduct?.name || 'Загрузка…'}</p><div className="sale-field-pair"><label><span>Количество</span><input value={quantity} inputMode="numeric" onChange={event => changeQuantity(event.target.value)} disabled={locked}/></label><label><span>Цена за штуку</span><input value={amount} inputMode="numeric" onChange={event => setAmount(event.target.value.replace(/\D/g, ''))} disabled={locked}/></label></div><button type="button" className="secondary-button" onClick={addLine} disabled={locked}>Добавить выбранное</button><button type="button" className="row-action" onClick={() => { setProductId(''); setAmount(''); setCost(''); }} disabled={locked}>Отменить выбор</button></div>}
                {!items.length && <p className="sale-empty">Найдите товар на складе — он появится здесь.</p>}
                {partDraftItems.map(item => <article key={item.key} data-sale-product-id={item.productId} className="sale-cart-line"><div className="sale-cart-title"><div><strong>{item.name}</strong><small>{item.category} · доступно {item.stock} шт.</small></div><button type="button" className="sale-remove-line" aria-label={`Удалить ${item.name}`} disabled={locked} onClick={() => { setItems(current => current.filter(line => line.key !== item.key)); setDraftTouched(true); }}><CloseIcon /></button></div><div className="sale-cart-fields"><label><span>Количество</span><input type="number" inputMode="numeric" min="1" max={item.stock} step="1" value={item.quantity || ''} aria-label={`Количество ${item.name}`} disabled={locked} onChange={event => changeSaleLine(item.key, { quantity: Number(event.target.value) })}/></label><label><span>Цена за штуку</span><div className="input-suffix"><input inputMode="numeric" value={item.unitPrice || ''} aria-label={`Цена ${item.name}`} disabled={locked} onChange={event => changeSaleLine(item.key, { unitPrice: Number(event.target.value.replace(/\D/g, '')) })}/><b>₸</b></div></label><strong>{money(item.quantity * item.unitPrice)}</strong></div>
                  {item.serialTracked && item.productId && <div className="sale-serials"><button type="button" className="sale-disclosure-link" aria-expanded={openSaleSerials.includes(item.key)} disabled={locked} onClick={() => setOpenSaleSerials(current => current.includes(item.key) ? current.filter(key => key !== item.key) : [...current, item.key])}>{item.unitIds.length === item.quantity ? '✓ ' : ''}Серийные номера · {item.unitIds.length} из {item.quantity}<span aria-hidden="true">⌄</span></button><div className="serial-unit-picker sale-serial-choices" hidden={!openSaleSerials.includes(item.key)}><div>{(serialChoices[item.productId] || []).map(unit => <label key={unit.id} className={item.unitIds.includes(unit.id) ? 'selected' : ''}><input type="checkbox" checked={item.unitIds.includes(unit.id)} disabled={locked || (!item.unitIds.includes(unit.id) && item.unitIds.length >= item.quantity)} onChange={() => toggleSaleUnit(item.productId!, unit.id)}/><b>{unit.serialNumber}</b><small>{unit.sourceNumber}</small></label>)}</div>{!serialChoices[item.productId]?.length && <p className="sale-muted">Доступные серийники пока не загружены.</p>}</div></div>}
                </article>)}
              </div>
            </section>
            <section data-sale-step="1" className="sale-wizard-step" hidden={saleStep !== 1} aria-label="Оплата">
              {user.canViewFinance ? <SalePaymentBuilder compact total={documentTotal} parts={paymentParts} onChange={setPaymentParts} disabled={locked}/> : <p className="form-error">Оформить продажу может сотрудник с доступом к финансам.</p>}
              <div className="sale-tax-summary"><span>Налоговая база <strong>{money(Number(effectiveTaxableAmount || 0))}</strong></span><span>Налог {money(taxEstimate)}</span></div>
              <details className="sale-details"><summary>Изменить налоговую базу<span aria-hidden="true">⌄</span></summary><label><span>Сумма для расчёта налога</span><div className="input-suffix"><input inputMode="numeric" value={effectiveTaxableAmount} disabled={locked} onChange={event => { setTaxableAmount(event.target.value.replace(/\D/g, '')); setTaxBaseManual(true); }}/><b>₸</b></div></label><div className="sale-row"><p className="sale-muted">Способ оплаты не меняет налоговую базу. Ставка {taxSettings.ratePercent}%.</p>{taxBaseManual && <button type="button" className="row-action" disabled={locked} onClick={() => setTaxBaseManual(false)}>Вся сумма продажи</button>}</div></details>
            </section>
            <section data-sale-step="2" className="sale-wizard-step" hidden={saleStep !== 2} aria-label="Проверка">
              <label className="sale-buyer"><span>Покупатель · необязательно</span><input list="sale-client-options" value={buyerName} placeholder="Найти клиента или ввести имя" disabled={locked} onChange={event => { const value = event.target.value; const matches = contacts.filter(contact => !contact.archived && contact.name === value); setClientName(value); setContactId(matches.length === 1 ? matches[0].id : ''); }}/><datalist id="sale-client-options">{contacts.filter(contact => !contact.archived).map(contact => <option key={contact.id} value={contact.name}/>)}</datalist></label>
              <div className="sale-review"><div className="sale-review-heading"><strong>Состав продажи</strong><button type="button" className="row-action" disabled={locked} onClick={() => advanceSale(0)}>Изменить</button></div>{isPcSale ? <><div className="sale-review-row"><span>{pc.name}</span><strong>{money(documentTotal)}</strong></div><small className="sale-muted">{draftItems.reduce((sum, item) => sum + item.quantity, 0)} комплектующих в составе</small></> : draftItems.map(item => <div key={item.key} className="sale-review-row"><span>{item.name} <small>× {item.quantity}</small></span><strong>{money(item.unitPrice * item.quantity)}</strong></div>)}<div className="sale-review-payments"><div className="sale-review-heading"><span>Оплачено</span><button type="button" className="row-action" disabled={locked} onClick={() => advanceSale(1)}>Изменить</button></div>{paymentParts.map(part => <div key={part.key} className="sale-review-row"><span>{PAYMENT_METHOD_LABELS[part.methodCode]}</span><span>{money(Number(part.customerAmount || 0))}</span></div>)}</div><div className="sale-review-row sale-review-total"><span>Итого</span><strong>{money(documentTotal)}</strong></div></div>
              <details className="sale-details"><summary><span>Дата и гарантия<small>{occurredAt && Number.isFinite(new Date(occurredAt).getTime()) ? formatDate(occurredAt) : 'Дата не указана'} · {warrantyMonths === '0' ? 'Без гарантии' : `${warrantyMonths} мес.`}</small></span><span aria-hidden="true">⌄</span></summary><div className="sale-field-pair"><label><span>Дата и время продажи</span><input type="datetime-local" value={occurredAt} disabled={locked} onChange={event => setOccurredAt(event.target.value)} required/></label><label className="sale-warranty-term"><span>Гарантия, месяцев</span><input type="number" min="0" max="120" step="1" inputMode="numeric" required value={warrantyMonths} disabled={locked} onChange={event => { setWarrantyMonths(event.target.value); setWarrantyMonthsEdited(true); }}/><small>0 — без гарантии. Талон появится в карточке продажи.</small></label></div></details>
              <details className="sale-details"><summary>Комментарий и канал продажи<span aria-hidden="true">⌄</span></summary><label><span>Канал</span><input value={channel} disabled={locked} onChange={event => setChannel(event.target.value)}/></label><label><span>Комментарий</span><textarea rows={2} value={note} disabled={locked} onChange={event => setNote(event.target.value)}/></label></details>
              {user.canViewFinance && <details className="sale-details"><summary>Расчёт прибыли<span aria-hidden="true">⌄</span></summary><dl className="sale-profit"><div><dt>Себестоимость, оценка</dt><dd>{estimatedCost === null ? 'Уточняется по партиям' : money(estimatedCost)}</dd></div><div><dt>Налог</dt><dd>{money(taxEstimate)}</dd></div><div><dt>Комиссии банка</dt><dd>{money(salePaymentFees)}</dd></div><div><dt>Прибыль, оценка</dt><dd>{estimatedCost === null ? 'Не рассчитана' : money(documentTotal - estimatedCost - taxEstimate - salePaymentFees)}</dd></div></dl><p className="sale-muted">Точная себестоимость определяется по списанным партиям.</p></details>}
            </section>
          </div>
          {draft?.indicator && <div className="sale-draft-status">{draft.indicator}</div>}
          <footer className="sale-wizard-footer"><div className="sale-footer-total"><span>{saleStep === 2 ? 'К оформлению' : 'Итого'}</span><strong>{money(documentTotal)}</strong></div><div className="sale-footer-actions">{saleStep > 0 && <button type="button" className="sale-back" disabled={locked} onClick={() => advanceSale(saleStep - 1)}>Назад</button>}{saleStep < 2 ? <button key="next-step" type="button" className="primary-button" disabled={locked || !user.canViewFinance} onClick={event => { event.preventDefault(); advanceSale(saleStep + 1); }}>{addingLine ? 'Загружаем…' : saleStep === 0 ? 'К оплате →' : 'Проверить →'}</button> : <button key="submit-sale" type="submit" className="primary-button" disabled={locked || !user.canViewFinance}>{saving ? 'Оформляем…' : 'Оформить продажу'}</button>}</div></footer>
        </form>
      </section>
    </div>;
  }
  return (
    <div className="modal-backdrop operation-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving && !addingLine) onClose(); }}>
      <section ref={modalRef} tabIndex={-1} className="modal operation-modal" role="dialog" aria-modal="true" aria-labelledby="operation-title" aria-busy={saving || addingLine}>
        <button className="modal-close" onClick={onClose} disabled={saving || addingLine} aria-label="Закрыть"><CloseIcon /></button>
        <p className="eyebrow">{type === 'purchase' ? 'Поступление товара' : 'Новая операция'}</p>
        <h2 id="operation-title">{operationTitles[type] || 'Новая операция'}</h2>
        <p className="modal-copy">{type === 'purchase' ? 'Добавьте новую комплектующую или выберите уже знакомую — после приёмки она появится на складе.' : 'После сохранения связанные деньги и остатки обновятся автоматически.'}</p>
        {draft?.indicator}
        <form onSubmit={submit} onChangeCapture={e=>{if(!(e.target as HTMLElement).closest('[data-dialog-filter]'))setDraftTouched(true);}}>
          <div className="operation-types">
            {availableTypes.map((item) => <button type="button" key={item} disabled={Boolean(savedBuild) || saving || addingLine} onClick={() => selectType(item)} className={type === item ? 'active' : ''}>{typeLabels[item]}</button>)}
          </div>
          {type === 'sale' && <div className="pc-sale-mode" role="group" aria-label="Что продаём"><button type="button" aria-pressed={saleMode === 'parts'} disabled={Boolean(savedBuild) || saving || addingLine} onClick={() => selectSaleMode('parts')}>Комплектующие</button><button type="button" aria-pressed={saleMode === 'pc'} disabled={Boolean(savedBuild) || saving || addingLine} onClick={() => selectSaleMode('pc')}>Готовый ПК</button></div>}

          <div className="form-grid">
            <label className="full operation-date"><span>{type === 'sale' ? 'Дата и время продажи' : 'Дата и время операции'}</span><input type="datetime-local" value={occurredAt} onChange={e => setOccurredAt(e.target.value)} required disabled={saving}/></label>
            {type === 'sale' && <label className="full sale-warranty-term"><span>Гарантия, месяцев</span><input type="number" min="0" max="120" step="1" inputMode="numeric" required value={warrantyMonths} disabled={saving} onChange={event => { setWarrantyMonths(event.target.value); setWarrantyMonthsEdited(true); }} /><small>{warrantyMonths === '0' ? 'Без гарантийного талона.' : 'Талон по шаблону Founders появится в карточке продажи автоматически.'} 0 — без гарантии.</small></label>}
            {savedBuild&&<section className="full pc-build-sale-summary"><h3>{savedBuild.number} · {savedBuild.name}</h3><ul>{savedBuild.items.map(i=><li key={i.productId}>{i.name} <b>×{i.quantity}</b></li>)}</ul><label><span>Цена всего ПК для покупателя</span><input inputMode="numeric" value={pc.price} onChange={e=>setPc({...pc,price:e.target.value.replace(/\D/g,'')})} disabled={saving} required/></label><p className="pc-config-hint">Состав закреплён в сборке. Продажа спишет именно эти комплектующие.</p></section>}
            {type === 'sale' && !savedBuild && <div className="full" hidden={!isPcSale}><PcConfigurator catalog={catalog} value={pc} onChange={setPc} canViewCost={user.canViewFinance} disabled={!isPcSale || saving || addingLine} onBusy={(busy) => { addLineBusy.current = busy; setAddingLine(busy); }} /></div>}
            {type === 'return' && (
              <label className="full return-source">
                <span>Исходная продажа</span>
                <select value={sourceOperationId} onChange={(event) => selectSourceSale(event.target.value)} required>
                  <option value="">Выберите документ продажи</option>
                  {sourceSales.map((sale) => <option key={sale.id} value={sale.id}>{sale.number} · {sale.clientName} · {money(sale.totalAmount)}</option>)}
                </select>
              </label>
            )}
            <label>
              <span>Клиент из базы</span>
              <select value={contactId} onChange={(event) => setContactId(event.target.value)} disabled={type === 'return'}>
                <option value="">Не выбран</option>
                {contacts.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>
              <span>Или укажите вручную</span>
              <input value={clientName} onChange={(event) => setClientName(event.target.value)} placeholder="Клиент или поставщик" disabled={Boolean(contactId) || type === 'return'} />
            </label>

            {tracksStock && type !== 'return' && !isPcSale && (
              <div className="full document-line-builder">
                {type === 'purchase' && <div className="purchase-product-mode" role="group" aria-label="Тип комплектующей"><button type="button" className={purchaseProductMode === 'new' ? 'active' : ''} onClick={() => { setPurchaseProductMode('new'); setProductId(''); setAmount(''); setCost(''); }}>Новая комплектующая</button><button type="button" className={purchaseProductMode === 'existing' ? 'active' : ''} onClick={() => { setPurchaseProductMode('existing'); setAmount(''); setCost(''); }}>Уже есть на складе</button></div>}
                {type === 'purchase' && purchaseProductMode === 'new' ? <>
                  <label className="line-product"><span>Что покупаем</span><input value={newProductName} onChange={(event) => setNewProductName(event.target.value)} placeholder="Например, Ryzen 7 7800X3D" /></label>
                  <label className="line-category"><span>Категория</span><select value={newProductCategory} onChange={(event) => setNewProductCategory(event.target.value)}><option value="">Выберите категорию</option>{purchaseCategories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
                </> : <div className="line-product line-stock-picker"><span>{type === 'purchase' ? 'Комплектующая' : 'Что продаём'}</span><StockPicker products={catalog?.products || []} value={productId} onChange={selectProduct} disabled={saving || addingLine} includeEmpty={type === 'purchase'}/></div>}
                <label>
                  <span>Количество</span>
                  <input inputMode="numeric" value={quantity} onChange={(event) => changeQuantity(event.target.value)} min="1" />
                </label>
                <label>
                  <span>{type === 'purchase' ? 'Закупка за шт.' : 'Продажа за шт.'}</span>
                  <div className="input-suffix"><input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))} placeholder="0" /><b>₸</b></div>
                </label>
                {user.canViewFinance && type !== 'purchase' && (
                  <label>
                    <span>Себестоимость за шт.</span>
                    <div className="input-suffix"><input inputMode="numeric" value={cost} onChange={(event) => setCost(event.target.value.replace(/\D/g, ''))} placeholder="0" /><b>₸</b></div>
                  </label>
                )}
                {type === 'purchase' && purchaseProductMode === 'new' && <label className="new-product-serial"><input type="checkbox" checked={newProductSerialTracked} onChange={(event) => setNewProductSerialTracked(event.target.checked)} /><span><strong>Серийные номера</strong><small>Отсканируем перед приёмкой</small></span></label>}
                <button type="button" className="secondary-button line-add-button" onClick={addLine} disabled={addingLine}>{addingLine ? 'Загружаем…' : '＋ Добавить'}</button>
                {(selectedProduct || (type === 'purchase' && purchaseProductMode === 'new')) && <div className="stock-preview">
                  <span>{status === 'draft' || (type === 'purchase' && !receiveStock) ? 'Остаток после приёмки' : 'Остаток после документа'}</span>
                  <strong className={type === 'sale' && selectedProduct && availableStock(selectedProduct) - Number(quantity || 0) < 0 ? 'negative' : ''}>{selectedProduct ? availableStock(selectedProduct) + (type === 'sale' ? -Number(quantity || 0) : Number(quantity || 0)) : Number(quantity || 0)}</strong>
                </div>}
              </div>
            )}

            {tracksStock && type !== 'return' && !isPcSale && items.length > 0 && (
              <div className="full document-draft-lines">
                {items.map((item, index) => (
                  <div className="draft-line" key={item.key}>
                    <span className="line-position">{String(index + 1).padStart(2, '0')}</span>
                    <div className="draft-line-body"><strong>{item.name} {item.serialTracked && <em className="serial-badge">S/N</em>}</strong><small>{item.isNew ? `Новая позиция · ${item.category}` : `${item.category} · сейчас ${item.stock} шт.`} · {type === 'purchase' ? 'покупаем' : 'продаём'} {item.quantity} шт.</small>{type === 'sale' && item.serialTracked && item.productId && <div className="serial-unit-picker"><span>Выбрано {item.unitIds.length} из {item.quantity}</span>{item.unitIds.length>0&&<button type="button" disabled={saving||addingLine} onClick={()=>setItems(current=>current.map(row=>row.key===item.key?{...row,unitIds:[]}:row))}>Сбросить выбор серийников</button>}<div>{(serialChoices[item.productId] || []).map((unit) => <label key={unit.id} className={item.unitIds.includes(unit.id) ? 'selected' : ''}><input type="checkbox" checked={item.unitIds.includes(unit.id)} onChange={() => toggleSaleUnit(item.productId!, unit.id)} /><b>{unit.serialNumber}</b><small>{unit.sourceNumber}</small></label>)}</div></div>}{type === 'purchase' && item.serialTracked && <small className="serial-hint">После создания закупки откройте её и отсканируйте {item.quantity} серийников перед приёмкой.</small>}</div>
                    <span>{money(item.unitPrice * item.quantity)}</span>
                    <button type="button" onClick={() => setItems((current) => current.filter((line) => line.key !== item.key))} aria-label={`Удалить ${item.name}`}><CloseIcon /></button>
                  </div>
                ))}
              </div>
            )}

            {type === 'return' && sourceDetail && (
              <div className="full document-draft-lines return-lines">
                {sourceDetail.items.map((item, index) => (
                  <div className={`draft-line return-line ${item.availableToReturn <= 0 ? 'unavailable' : ''} ${item.serialTracked ? 'serial-return-line' : ''}`} key={item.id}>
                    <span className="line-position">{String(index + 1).padStart(2, '0')}</span>
                    <div className="draft-line-body"><strong>{item.productName} {item.serialTracked && <em className="serial-badge">S/N</em>}</strong><small>{item.sku} · доступно к возврату {item.availableToReturn} {item.unit}</small>{item.serialTracked && <div className="serial-unit-picker"><span>Отметьте возвращаемые единицы</span><div>{item.serialUnits.filter((unit) => unit.availableToReturn).map((unit) => <label key={unit.id} className={(returnUnitIds[item.id] || []).includes(unit.id) ? 'selected' : ''}><input type="checkbox" checked={(returnUnitIds[item.id] || []).includes(unit.id)} onChange={() => toggleReturnUnit(item.id, unit.id)} /><b>{unit.serialNumber}</b></label>)}</div></div>}</div>
                    <span>{money(returnLineAmount(item, returnCount(item)))}</span>
                    {!item.serialTracked && <input
                      inputMode="numeric"
                      value={returnQuantities[item.id] || ''}
                      onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.id]: event.target.value.replace(/\D/g, '') }))}
                      min="0"
                      max={item.availableToReturn}
                      placeholder="0"
                      disabled={item.availableToReturn <= 0}
                    />}
                  </div>
                ))}
              </div>
            )}

            {tracksStock && (
              <div className="full document-total"><span>Итого по документу</span><strong>{money(documentTotal)}</strong></div>
            )}

            {type === 'sale' && user.canViewFinance && <div className="full"><SalePaymentBuilder total={documentTotal} parts={paymentParts} onChange={setPaymentParts} disabled={saving || addingLine} /></div>}
            {type === 'sale' && !user.canViewFinance && <p className="full form-error">Оформить полностью оплаченную продажу может сотрудник с доступом к финансам. Состав ПК можно сохранить в разделе «Сборки».</p>}

            {type === 'sale' && (
              <div className={`full tax-control ${effectiveTaxable ? 'active' : ''}`}>
                <div className="tax-toggle"><span><strong>Расчёт налога</strong><small>Начисление не списывает деньги со счёта. Способ оплаты сам по себе не меняет налоговую базу.</small></span><b>{taxSettings.ratePercent}%</b></div>
                {user.canViewFinance && (
                  <div className="tax-preview-grid">
                    <label><span>Сумма для расчёта налога</span><div className="input-suffix"><input inputMode="numeric" value={effectiveTaxableAmount} onChange={(event) => { setTaxableAmount(event.target.value.replace(/\D/g, '')); setTaxBaseManual(true); }} required /><b>₸</b></div>{taxBaseManual && <button type="button" className="row-action" onClick={() => setTaxBaseManual(false)}>Вернуть сумму продажи</button>}</label>
                    <div><span>Будет начислено</span><strong>{money(taxEstimate)}</strong><small>{money(Number(effectiveTaxableAmount || 0))} × {taxSettings.ratePercent}%</small></div>
                    {user.canViewFinance && <div><span>{isPcSale ? 'Оценка прибыли после налога' : 'Прибыль после налога'}</span><strong className={documentProfit < 0 ? 'negative' : 'positive'}>{isPcSale && pcCost === null ? 'Не все цены заполнены' : money(documentProfit)}</strong><small>Продажа − себестоимость − комиссии − налог</small></div>}
                  </div>
                )}
              </div>
            )}

            {type === 'purchase' && (
              <div className={`full tax-control bonus-control ${bonusMode !== 'none' ? 'active' : ''}`}>
                <div className="bonus-control-head"><span><strong>Ожидаемый Freedom-бонус</strong><small>Обычно поступает в течение 48 часов после полной оплаты закупки</small></span><select value={bonusMode} onChange={(event) => setBonusMode(event.target.value as 'none' | 'percent' | 'fixed')}><option value="none">Без бонусов</option><option value="percent">Рассчитать процентом</option><option value="fixed">Указать ожидаемую сумму</option></select></div>
                {bonusMode !== 'none' && <div className="tax-preview-grid bonus-preview-grid">
                  {bonusMode === 'percent' ? <label><span>Процент Freedom</span><div className="input-suffix"><input inputMode="decimal" value={bonusRate} onChange={(event) => setBonusRate(event.target.value.replace(/[^\d.,]/g, ''))} required placeholder="Например, 6" /><b>%</b></div><small>Процент можно менять для каждой отдельной закупки.</small></label> : <label><span>Ожидаемая сумма</span><div className="input-suffix"><input inputMode="decimal" value={bonusAmount} onChange={(event) => setBonusAmount(event.target.value.replace(/[^\d.,]/g, ''))} required placeholder="0,00" /><b>₸</b></div><small>Можно указать сумму с точностью до тиына.</small></label>}
                  <div><span>Ожидается</span><strong className="positive">+{money(bonusEstimate)}</strong><small>Фактом станет только после банковского уведомления</small></div>
                  <div><span>Прогноз чистого расхода</span><strong>{money(Math.max(0, documentTotal - bonusEstimate))}</strong><small>Закупка минус ожидаемый бонус</small></div>
                </div>}
              </div>
            )}

            {type === 'purchase' && (
              <label className={`full tax-control purchase-transit-control ${receiveStock ? 'active' : ''}`}>
                <span className="tax-toggle">
                  <input type="checkbox" checked={receiveStock} disabled={hasSerialPurchase} onChange={(event) => setReceiveStock(event.target.checked)} />
                  <span><strong>{hasSerialPurchase ? 'Сначала отсканируйте серийники' : 'Товар уже приехал'}</strong><small>{hasSerialPurchase ? 'Серийная закупка сохранится «В пути». В её карточке добавьте серийники и фото, затем примите на склад.' : receiveStock ? 'После создания количество сразу появится на складе.' : 'Закупка будет отмечена «В пути». Доставку можно добавить позже, а склад не изменится до приёмки.'}</small></span>
                  <b>{hasSerialPurchase ? 'Сканирование' : receiveStock ? 'Принять сейчас' : 'В пути'}</b>
                </span>
              </label>
            )}

            <label><span>Канал</span><input value={channel} onChange={(event) => setChannel(event.target.value)} /></label>
            {!tracksStock && (
              <label><span>Сумма</span><div className="input-suffix"><input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))} required placeholder="0" /><b>₸</b></div></label>
            )}
            {user.canViewFinance && type !== 'sale' && (
              <label>
                <span>Состояние документа</span>
                <select value={status} onChange={(event) => setStatus(event.target.value)}>
                  <option value="paid">{type === 'purchase' ? 'Оплачено' : 'Оплачено и проведено'}</option>
                  <option value="pending">Провести, оплата позже</option>
                  <option value="draft">Сохранить черновик</option>
                </select>
              </label>
            )}
            {user.canViewFinance && type !== 'sale' && status !== 'paid' && <label><span>Оплатить до</span><input type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>}
            {user.canViewFinance && !tracksStock && <label><span>Себестоимость</span><div className="input-suffix"><input inputMode="numeric" value={cost} onChange={(event) => setCost(event.target.value.replace(/\D/g, ''))} placeholder="0" /><b>₸</b></div></label>}
            <label className="full"><span>Комментарий</span><textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} /></label>
          </div>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={onClose} disabled={saving || addingLine}>Отмена</button>
            <button className="primary-button" disabled={saving || addingLine || (type === 'sale' && (!user.canViewFinance || saleAssignedAmount !== documentTotal || !documentTotal))}>{saving ? 'Сохраняем…' : type === 'sale' ? 'Сохранить продажу' : status === 'draft' ? 'Сохранить черновик' : 'Создать документ'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function TeamPanel({ currentUser }: { currentUser: SessionUser }) {
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busyUserId, setBusyUserId] = useState('');
  const [copied, setCopied] = useState<'code' | 'invite' | ''>('');
  const [linkCode, setLinkCode] = useState<{
    memberName: string;
    code: string;
    expiresAt: string | null;
    deepLink: string | null;
  } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const result = await requestJson('/api/users');
      setUsers(result.users);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Ошибка');
    } finally { setLoading(false); }
  }
  useEffect(() => {
    let cancelled = false;
    requestJson('/api/users')
      .then((result) => { if (!cancelled) { setUsers(result.users); setError(''); } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Ошибка'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function toggle(member: TeamUser) {
    setBusyUserId(member.id);
    try {
      await requestJson(`/api/users/${member.id}/toggle`, { method: 'POST', body: '{}' });
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Ошибка'); }
    finally { setBusyUserId(''); }
  }

  async function createTelegramCode(member: TeamUser) {
    setBusyUserId(member.id); setError(''); setCopied('');
    try {
      const result = await requestJson<{
        code?: string;
        linkCode?: string;
        expiresAt?: string;
        deepLink?: string;
        startLink?: string;
        botUsername?: string;
      }>(`/api/users/${member.id}/telegram-link-code`, { method: 'POST', body: '{}' });
      const code = result.code || result.linkCode;
      if (!code) throw new Error('Сервер не вернул код привязки');
      const botLink = result.deepLink || result.startLink
        || (result.botUsername ? `https://t.me/${result.botUsername.replace(/^@/, '')}?start=${encodeURIComponent(code)}` : null);
      setLinkCode({ memberName: member.displayName, code, expiresAt: result.expiresAt || null, deepLink: botLink });
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось создать код Telegram'); }
    finally { setBusyUserId(''); }
  }

  async function revokeTelegram(member: TeamUser) {
    if (!window.confirm(`Отключить Telegram-доступ для ${member.displayName}? Обычный логин останется активным.`)) return;
    setBusyUserId(member.id); setError('');
    try {
      await requestJson(`/api/users/${member.id}/telegram-link`, { method: 'DELETE' });
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось отключить Telegram'); }
    finally { setBusyUserId(''); }
  }

  async function copyLinkCode() {
    if (!linkCode) return;
    try {
      await navigator.clipboard.writeText(linkCode.code);
      setCopied('code');
    } catch { setError('Не удалось скопировать автоматически — выделите код вручную.'); }
  }

  async function copyTelegramInvite() {
    if (!linkCode?.deepLink) return;
    try {
      await navigator.clipboard.writeText(`Доступ к Founders Core: ${linkCode.deepLink}`);
      setCopied('invite');
    } catch { setError('Не удалось скопировать приглашение.'); }
  }

  return <>
    <section className="page-heading">
      <div><p className="eyebrow">Управление доступом</p><h1>Команда</h1><p className="heading-copy">Логины, роли и привязка Telegram для каждого сотрудника.</p></div>
      <button className="primary-button" onClick={() => setShowForm(!showForm)}>＋ Добавить сотрудника</button>
    </section>
    {showForm && <CreateUserForm onCancel={() => setShowForm(false)} currentUser={currentUser} onCreated={async () => { setShowForm(false); await load(); }} />}
    {error && <div className="context-banner error-banner"><span>!</span><p>{error}</p></div>}
    <section className="panel telegram-team-note">
      <span className="telegram-note-icon">TG</span>
      <div><p className="eyebrow">Telegram Mini App</p><strong>Доступ выдаётся конкретному сотруднику</strong><small>Создайте одноразовый код. Сотрудник отправит его боту, после чего Telegram будет входить с его ролью и правами. На телефоне должен быть включён Tailscale в той же сети.</small></div>
    </section>
    <section className="panel team-panel">
      <div className="panel-heading"><div><p className="eyebrow">Активные и отключённые</p><h2>{users.length} пользователей</h2></div></div>
      {loading ? <div className="empty-state">Загружаем команду…</div> : <div className="team-list">{users.map((member) => {
        const protectedMember = member.id === currentUser.id || member.role === 'owner';
        const telegramIdentity = member.telegramUsername ? `@${member.telegramUsername}` : member.telegramFirstName || 'Аккаунт подтверждён';
        return <div className="team-row" key={member.id}>
          <div className="workspace-avatar">{member.displayName.slice(0, 2).toUpperCase()}</div>
          <span className="team-person"><strong>{member.displayName}</strong><small>@{member.login} · {member.lastLoginAt ? `вход ${formatDate(member.lastLoginAt)}` : 'ещё не входил'}</small></span>
          <span className="role-badge">{roleLabels[member.role]}</span>
          <Status tone={member.active ? 'green' : 'muted'}>{member.active ? 'Активен' : 'Отключён'}</Status>
          <span className="team-telegram"><Status tone={member.telegramLinked ? 'green' : 'muted'}>{member.telegramLinked ? 'Telegram подключён' : 'Telegram не подключён'}</Status>{member.telegramLinked && <small>{telegramIdentity}</small>}</span>
          <span className="team-actions">
            {member.telegramLinked
              ? <button className="secondary-button danger-button" disabled={busyUserId === member.id} onClick={() => revokeTelegram(member)}>Отвязать TG</button>
              : <button className="secondary-button" disabled={!member.active || busyUserId === member.id} onClick={() => createTelegramCode(member)}>Код Telegram</button>}
            {!protectedMember ? <button className="secondary-button" disabled={busyUserId === member.id} onClick={() => toggle(member)}>{member.active ? 'Отключить' : 'Включить'}</button> : <span className="team-lock">Защищён</span>}
          </span>
        </div>;
      })}</div>}
    </section>
    {linkCode && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setLinkCode(null); }}>
      <section className="modal telegram-link-modal" role="dialog" aria-modal="true" aria-labelledby="telegram-link-title">
        <button className="modal-close" onClick={() => setLinkCode(null)} aria-label="Закрыть"><CloseIcon /></button>
        <p className="eyebrow">Одноразовая привязка // Telegram</p>
        <h2 id="telegram-link-title">Код для {linkCode.memberName}</h2>
        <p className="modal-copy">Передайте этот код только выбранному сотруднику. Другой Telegram-аккаунт использовать его не должен.</p>
        <button className="telegram-link-code" type="button" onClick={copyLinkCode} aria-label="Скопировать код">{linkCode.code}</button>
        <div className="telegram-link-steps">
          <span><b>01</b> Включить Tailscale на телефоне и войти в ту же tailnet.</span>
          <span><b>02</b> Открыть служебного бота Founders Core.</span>
          <span><b>03</b> Отправить боту сообщение <code>/start {linkCode.code}</code>.</span>
          <span><b>04</b> Нажать «Открыть Founders Core» — логин и пароль больше не нужны.</span>
        </div>
        {linkCode.expiresAt && <p className="telegram-link-expiry">Код действует до {formatDate(linkCode.expiresAt)}.</p>}
        <div className="modal-actions">
          <button className="secondary-button" type="button" onClick={copyLinkCode}>{copied === 'code' ? 'Код скопирован ✓' : 'Копировать код'}</button>
          {linkCode.deepLink && <button className="primary-button telegram-bot-link" type="button" onClick={copyTelegramInvite}>{copied === 'invite' ? 'Приглашение скопировано ✓' : 'Копировать приглашение'}</button>}
        </div>
      </section>
    </div>}
  </>;
}

function CreateUserForm({ currentUser, onCreated, onCancel }: { currentUser: SessionUser; onCreated: () => Promise<void>; onCancel: () => void }) {
  const [login, setLogin] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('staff');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const availableRoles: Role[] = currentUser.role === 'owner' ? ['admin', 'manager', 'staff', 'viewer'] : ['manager', 'staff', 'viewer'];

  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      await requestJson('/api/users', { method: 'POST', body: JSON.stringify({ login, displayName, password, role }) });
      await onCreated();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось создать пользователя'); }
    finally { setSaving(false); }
  }

  return <WorkspaceDialog title="Добавить сотрудника" context="Команда" busy={saving} onClose={onCancel}><form onSubmit={submit} className="inline-form"><label><span>Имя</span><input value={displayName} onChange={(event) => setDisplayName(event.target.value)} required placeholder="Алексей" /></label><label><span>Логин</span><input value={login} onChange={(event) => setLogin(event.target.value.toLowerCase())} required placeholder="alexey" /></label><label><span>Первичный пароль</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} required /></label><label><span>Роль</span><select value={role} onChange={(event) => setRole(event.target.value as Role)}>{availableRoles.map((item) => <option value={item} key={item}>{roleLabels[item]}</option>)}</select></label><button className="primary-button" disabled={saving}>{saving ? 'Создаём…' : 'Создать доступ'}</button></form>{error && <div className="form-error">{error}</div>}<p className="helper-text">Передайте логин и первичный пароль сотруднику по отдельному безопасному каналу.</p></WorkspaceDialog>;
}

function SettingsPanel({ user, onSignedOut, onAppearance }: { user: SessionUser; onSignedOut: () => void; onAppearance: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      await requestJson('/api/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
      setCurrentPassword(''); setNewPassword(''); setMessage('Пароль изменён. Остальные сеансы завершены.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось изменить пароль'); }
    finally { setSaving(false); }
  }
  async function signOut() { await requestJson('/api/auth/logout', { method: 'POST', body: '{}' }); onSignedOut(); }

  return <><section className="page-heading"><div><p className="eyebrow">Профиль и безопасность</p><h1>Настройки</h1><p className="heading-copy">Вы вошли как {user.displayName} · @{user.login}</p></div><button className="secondary-button" onClick={signOut}>Выйти из системы</button></section><section className="panel settings-card studio-appearance-settings"><div><h2>Оформление</h2><p className="heading-copy">Ваша тема и акцент — независимо от других сотрудников.</p></div><button type="button" className="secondary-button" onClick={onAppearance}>Настроить оформление</button></section><section className="panel settings-card"><div><p className="eyebrow">Безопасность</p><h2>Изменить пароль</h2><p className="heading-copy">После смены пароля все остальные устройства потеряют доступ к аккаунту.</p></div><form onSubmit={submit} className="settings-form"><label><span>Текущий пароль</span><input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label><label><span>Новый пароль · минимум 12 символов</span><input type="password" autoComplete="new-password" minLength={12} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></label>{error && <div className="form-error">{error}</div>}{message && <div className="form-success">{message}</div>}<button className="primary-button" disabled={saving}>{saving ? 'Сохраняем…' : 'Сменить пароль'}</button></form></section></>;
}
