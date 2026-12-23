/**
 * Local UI fixtures, not a business/accounting backend.
 * Every person, operation, stock quantity and serial below is invented.
 * API requests never leave this page. Reload resets this module's memory.
 */
import type { Contact, OperationDetailData, OperationDocument, PcBuild, Product, SessionUser } from '../app/types';

const now = new Date().toISOString();
const today = now.slice(0, 10);
const demoUser: SessionUser = {
  id: 'demo-user', login: 'demo', displayName: 'Demo', role: 'owner',
  businessId: 'demo-business', businessName: 'Founders Core · DEMO',
  canManageUsers: true, canCreateOperations: true, canViewFinance: true,
};
const contact: Contact = {
  id: 'demo-contact', name: 'Демо-покупатель', type: 'customer', phone: null,
  email: 'demo@example.invalid', taxId: null, note: 'Вымышленный контакт для макета',
  archived: false, operationCount: 1, turnover: 18000,
};
function product(id: string, name: string, category: string, cost: number, price: number, quantity: number, reserved: number, serial = false): Product {
  const available = quantity - reserved;
  return {
    id, name, category, sku: `DEMO-${id.toUpperCase()}`, unit: 'шт', version: '1',
    purchasePrice: cost, salePrice: price, stockValue: cost * quantity,
    minimumQuantity: 1, quantity, availableQuantity: available, reservedQuantity: reserved,
    incomingQuantity: 0, archived: false, lowStock: false, trackingMode: serial ? 'serial' : 'quantity',
    serialTracked: serial, trackedUnits: serial ? quantity : 0, photoId: null, photoCount: 0,
    statusCounts: { in_stock: available, in_build: reserved }, missingFields: [], missingCount: 0,
    inventoryRecords: [
      { id: `demo-record-${id}`, productId: id, status: 'in_stock', quantity: available, originalQuantity: available,
        warehouseName: 'Демо-склад', serialNumbers: serial ? ['DEMO-GPU-0001'] : [], barcode: null,
        basePurchasePriceKnown: true, basePurchasePrice: cost, deliveryCostKnown: true, deliveryCostTotal: 0,
        supplierName: 'Демо-поставщик', purchasedAt: now, plannedSalePrice: price,
        comment: 'Вымышленные данные', photoFilename: null, missingFields: [], version: 1, createdAt: now, updatedAt: now },
    ],
  };
}
const products = [
  product('cpu', 'Intel Core i5-12400F · демо', 'Процессоры', 40000, 55000, 6, 1),
  product('ram', 'Kingston Fury 16 GB · демо', 'ОЗУ DDR4', 12000, 18000, 10, 2),
  product('gpu', 'GeForce RTX 3060 · демо', 'Видеокарты', 90000, 125000, 2, 1, true),
];
const build: PcBuild = {
  id: 'demo-pc', number: 'ПК-DEMO-01', name: 'Игровой ПК · демонстрация', status: 'ready',
  plannedPrice: 220000, note: 'Вымышленная готовая сборка. Для просмотра и редизайна интерфейса.',
  version: 1, saleOperationId: null, saleNumber: null, costKnown: true, costAmount: 154000,
  createdAt: now, updatedAt: now,
  items: products.map(p => ({ productId: p.id, name: p.name, category: p.category, sku: p.sku,
    quantity: p.id === 'ram' ? 2 : 1, serialTracked: p.serialTracked, salePrice: p.salePrice,
    unitIds: p.serialTracked ? ['demo-unit-reserved'] : [],
    units: p.serialTracked ? [{ id: 'demo-unit-reserved', serialNumber: 'DEMO-GPU-0002' }] : [] })),
};
const sale: OperationDocument = {
  id: 'demo-sale', number: 'ПР-DEMO-01', type: 'sale', status: 'paid', clientName: contact.name,
  contactId: contact.id, channel: 'Демо', totalAmount: 18000, costAmount: 12000,
  additionalCostAmount: 0, paidAmount: 18000, receivedAmount: 18000, paymentFeeAmount: 0,
  outstanding: 0, taxableAmount: 18000, taxRatePercent: 3, taxAmount: 540,
  bonusRatePercent: 0, bonusAmount: 0, bonusReceivedAmount: 0, bonusDifference: 0,
  bonusEligibleAt: null, bonusDueAt: null, bonusStatus: 'none', bonusApplied: false,
  profit: 5460, productName: products[1].name, sku: products[1].sku, quantity: 1, itemCount: 1,
  sourceOperationNumber: null, stockApplied: true, note: 'Вымышленная продажа для демонстрации',
  occurredAt: now, dueAt: null, archived: false, version: '1', category: 'ОЗУ DDR4',
  paymentMethod: 'Наличные', warrantyMonths: 6, saleExpenseAmount: 0,
};
const detail: OperationDetailData = {
  operation: { ...sale, contactPhone: null, unit: 'шт', warehouseName: 'Демо-склад', createdByName: 'Demo' },
  items: [{ id: 'demo-sale-item', position: 1, productId: 'ram', sourceItemId: null,
    productName: products[1].name, sku: products[1].sku, unit: 'шт', warehouseName: 'Демо-склад',
    quantity: 1, returnedQuantity: 0, availableToReturn: 1, availableReturnAmount: 18000,
    unitPrice: 18000, unitCost: 12000, lineTotal: 18000, lineCost: 12000, additionalCostAmount: 0,
    landedLineCost: 12000, landedUnitCost: 12000, serialTracked: false, serialUnits: [] }],
  photos: [], moneyMovements: [], inventoryMovements: [], costAdjustments: [], saleExpenses: [], financialAccounts: [],
  history: [{ id: 'demo-history', action: 'Документ создан · демо', payload: null, occurredAt: now, actorName: 'Demo' }],
  paymentParts: [{ id: 'demo-payment', position: 1, methodCode: 'cash', productCode: null, status: 'received',
    customerAmount: 18000, paidCustomerAmount: 18000, receivedAmount: 18000, expectedFeeAmount: 0,
    actualFeeAmount: 0, accountId: null, accountName: null, installmentMonths: null,
    expectedCashbackAmount: 0, receivedCashbackAmount: 0, reversedCashbackAmount: 0,
    cashbackEligibleAt: null, cashbackDueAt: null, cashbackStatus: 'none', calculation: {},
    note: null, allocations: [], cashbackAllocations: [] }],
};

const taxSettings = { label: 'Демонстрационный налог', ratePercent: 3, periodType: 'half_year' };
const taxPeriod = { periodStart: `${today.slice(0, 4)}-07-01`, periodEnd: `${today.slice(0, 4)}-12-31`, taxableBase: 18000, accrued: 540, paid: 0, payable: 540 };
const stockValue = products.reduce((sum, p) => sum + (p.stockValue || 0), 0);
const dashboard = {
  period: { mode: 'all', from: today, to: today, bucket: 'day', timezone: 'Asia/Almaty' },
  summary: { revenue: 18000, cost: 12000, profit: 5460, expenses: 0, returns: 0, tax: 540, bankFees: 0, bonusIncome: 0, count: 1, pending: 0 },
  inventory: { products: products.length, lowStock: 0, stockValue, contacts: 1 },
  operations: [{ ...sale, amount: sale.totalAmount }], dailyRevenue: [{ day: today, value: 18000 }],
};
const catalog = {
  products, warehouses: [{ id: 'demo-warehouse', name: 'Демо-склад', isDefault: true, productCount: 3, units: 18 }],
  movements: [], inboundPurchases: [],
  summary: { activeProducts: 3, lowStock: 0, totalUnits: 18, incomingUnits: 0, repairUnits: 0,
    defectiveUnits: 0, inBuildUnits: 4, reservedUnits: 0, incompleteProducts: 0, stockValue },
};
const finance = {
  accountingMode: 'simple',
  summary: { revenue: 18000, returns: 0, netRevenue: 18000, cost: 12000, grossProfit: 6000,
    bankFees: 0, expenses: 0, taxAccrued: 540, taxPaid: 0, bonusIncome: 0, netProfit: 5460,
    receivable: 0, payable: 0, combinedNetProfit: 5460, historicalTaxPaymentsUnknown: false },
  performance: [{ day: today, revenue: 18000, returns: 0, cost: 12000, expenses: 0, bankFees: 0, tax: 540, profit: 5460 }],
  outstanding: [], bonusExpectations: [], tax: { settings: taxSettings, current: taxPeriod, periods: [taxPeriod] },
  legacyHistory: { report: null, sources: [] },
};

type Draft = { payload: Record<string, unknown> | null; version: number };
const drafts = new Map<string, Draft>();
let appearance = { theme: 'auto', accent: 'lime' };
let authenticated = true;
let installed = false;

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'X-Founders-Demo': 'true' } });
}
function unsupported(method: string, path: string) {
  return json({ error: `Демо без базы: ${method} ${path} не выполняется. Изменения не сохранены, продажа не создана. Этот архив предназначен для просмотра и разработки интерфейса.` }, 501);
}

/** Install once, before rendering Home. All /api requests are local fixtures. */
export function installDemoApi() {
  if (installed) return;
  installed = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    // Never forward API calls, even if a developer accidentally supplies a production URL.
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return originalFetch(input, init);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const signal = init?.signal || (input instanceof Request ? input.signal : undefined);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (url.origin !== window.location.origin) return json({ error: 'Внешний API отключён в демо.' }, 403);
    const path = url.pathname;
    let body: Record<string, unknown> = {};
    try {
      const raw = typeof init?.body === 'string' ? init.body : input instanceof Request && !['GET', 'HEAD'].includes(method) ? await input.clone().text() : '';
      if (raw) body = JSON.parse(raw);
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Ожидался объект JSON.' }, 400);
    } catch { return json({ error: 'Некорректный JSON в демо-запросе.' }, 400); }

    if (path === '/api/session' && method === 'GET') return json({ authenticated, ...(authenticated ? { user: demoUser } : {}) });
    if (path === '/api/auth/login' && method === 'POST') { authenticated = true; return json({ authenticated, user: demoUser }); }
    if (path === '/api/auth/logout' && method === 'POST') { authenticated = false; return json({ ok: true }); }
    if (path === '/api/health' && method === 'GET') return json({ ok: true, demo: true });
    if (path === '/api/preferences' && ['GET', 'PATCH'].includes(method)) {
      if (method === 'PATCH') appearance = { theme: typeof body.theme === 'string' ? body.theme : appearance.theme, accent: typeof body.accent === 'string' ? body.accent : appearance.accent };
      return json(appearance);
    }
    if (/^\/api\/drafts\/(sale|purchase|pc)$/.test(path)) {
      const current = drafts.get(path) || { payload: null, version: 0 };
      if (method === 'GET') return json(current);
      if (method === 'PUT' || method === 'DELETE') {
        if (body.version !== current.version) return json({ error: 'Демо-черновик изменён. Закройте и откройте форму.' }, 409);
        const next = { payload: method === 'DELETE' ? null : body.payload as Record<string, unknown>, version: current.version + 1 };
        drafts.set(path, next); return json(next);
      }
    }
    if (method !== 'GET') return unsupported(method, path);
    if (path === '/api/dashboard') return json(dashboard);
    if (path === '/api/catalog') return json(catalog);
    if (path === '/api/contacts') return json({ contacts: [contact] });
    if (path === '/api/tax/settings') return json(taxSettings);
    if (path === '/api/finance') return json(finance);
    if (path === '/api/pc-builds') return json({ builds: [build] });
    if (path === '/api/users') return json({ users: [{ ...demoUser, active: true, lastLoginAt: now, telegramLinked: false }] });
    if (path === '/api/inventory-sessions') return json({ sessions: [] });
    if (path === '/api/scanner') return json({ devices: [], events: [], activeTarget: null });
    if (path === '/api/import-batches') return json({ batches: [] });
    if (path === '/api/market') return json({ watches: [], listings: [], sourceStates: [], collector: { online: false, lastSeenAt: null }, canManage: true, limits: { activeWatches: 10, refreshCooldownMinutes: 5 } });
    if (path === '/api/manual-sales') return json({ entries: [], incompleteCount: 0 });
    if (path === '/api/ai-team') return json({ agents: [{ slug: 'chief', name: 'Демо-координатор', role: 'Демонстрация интерфейса', description: 'ИИ и внешние сервисы в этом архиве не подключены.', status: 'offline' }], tasks: [], messages: [], selectedTask: null });
    if (path === '/api/sales/history') return json({ sources: [], selectedSourceId: null, report: null, warranties: [] });
    if (path.startsWith('/api/olx/drafts/')) return json({ draft: null });
    if (path === '/api/operations') {
      const type = url.searchParams.get('type');
      const view = url.searchParams.get('saleView');
      const all = (!type || type === 'sale') && url.searchParams.get('archive') !== '1' && !['cancelled', 'open'].includes(view || '') ? [sale] : [];
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const limit = Math.max(1, Number(url.searchParams.get('limit')) || 200);
      return json({ operations: all.slice(offset, offset + limit),
        pagination: { offset, limit, total: all.length, hasMore: offset + limit < all.length },
        summary: { count: all.length, total: all.length * 18000, paid: all.length * 18000, outstanding: 0, pending: 0, cancelled: 0 } });
    }
    if (path === '/api/operations/demo-sale') return json(detail);
    if (path === '/api/operations/demo-sale/warranty') return json({ certificate: null, warrantyMonths: 6, canIssue: false });
    const unitsMatch = path.match(/^\/api\/products\/([^/]+)\/units$/);
    if (unitsMatch) return json({ units: unitsMatch[1] === 'gpu' ? [{ id: 'demo-unit-free', productId: 'gpu', serialNumber: 'DEMO-GPU-0001', status: 'in_stock', warehouseName: 'Демо-склад', sourceNumber: 'ЗК-DEMO-01', createdAt: now }] : [] });
    if (path === '/api/search') {
      const query = (url.searchParams.get('q') || '').toLocaleLowerCase('ru');
      return json({ results: [
        ...products.map(p => ({ kind: 'product', id: p.id, title: p.name, detail: p.sku })),
        { kind: 'contact', id: contact.id, title: contact.name, detail: 'Вымышленный контакт' },
        { kind: 'operation', id: sale.id, title: sale.number, detail: sale.productName || '' },
      ].filter(item => `${item.title} ${item.detail}`.toLocaleLowerCase('ru').includes(query)) });
    }
    return unsupported(method, path);
  };
}
