export type Role = 'owner' | 'admin' | 'manager' | 'staff' | 'viewer';
export type BonusStatus = 'none' | 'waiting_payment' | 'pending' | 'partial' | 'received' | 'missing' | 'shortfall' | 'excess' | 'cancelled' | 'reversal_pending' | 'reversed';
export type PaymentMethodCode = 'cash' | 'bank_transfer' | 'kaspi_invoice' | 'kaspi_credit' | 'kaspi_installment' | 'freedom_qr' | 'freedom_installment' | 'freedom_credit' | 'other' | 'legacy';
export type DashboardSection = 'Пульс' | 'Продажи' | 'Деньги' | 'Товары' | 'Инвентаризация';
export type DashboardDeepLink = { section?: DashboardSection; action?: 'new-sale' };

export type SessionUser = {
  id: string;
  login: string;
  displayName: string;
  role: Role;
  businessId: string;
  businessName: string;
  canManageUsers: boolean;
  canCreateOperations: boolean;
  canViewFinance: boolean;
};

export type Operation = {
  note?: string | null;
  id: string;
  number: string;
  type: string;
  status: string;
  clientName: string;
  channel: string;
  amount: number | null;
  profit: number | null;
  occurredAt: string;
};

export type OperationDocument = {
  category?: string | null;
  paymentMethod?: string | null;
  date?: string;
  historicalSettlementAmount?: number | null;
  bookedReceivedAmount?: number | null;
  version?: string;
  archived?: boolean;
  contactId?: string | null;
  saleExpenseAmount?: number | null;
  pcName?: string | null;
  warrantyMonths?: number | null;
  id: string;
  number: string;
  type: string;
  status: string;
  clientName: string;
  channel: string;
  totalAmount: number | null;
  costAmount: number | null;
  additionalCostAmount: number | null;
  paidAmount: number | null;
  receivedAmount?: number | null;
  paymentFeeAmount?: number | null;
  outstanding: number | null;
  taxableAmount: number | null;
  taxRatePercent: number | null;
  taxAmount: number | null;
  bonusRatePercent: number | null;
  bonusAmount: number | null;
  bonusReceivedAmount: number | null;
  bonusDifference: number | null;
  bonusEligibleAt: string | null;
  bonusDueAt: string | null;
  bonusStatus: BonusStatus | null;
  bonusApplied: boolean | null;
  profit: number | null;
  productName: string | null;
  sku: string | null;
  quantity: number | null;
  itemCount: number;
  sourceOperationNumber: string | null;
  stockApplied: boolean;
  note: string | null;
  occurredAt: string;
  dueAt: string | null;
};

export type OperationsData = {
  operations: OperationDocument[];
  pagination?: { limit: number; offset: number; total: number; hasMore: boolean };
  summary: {
    count: number;
    total: number | null;
    paid: number | null;
    outstanding: number | null;
    pending: number;
    cancelled: number;
  };
};

export type OperationPaymentPart = {
  id: string;
  position: number;
  methodCode: PaymentMethodCode;
  productCode: string | null;
  status: 'expected' | 'partial' | 'received';
  customerAmount: number;
  paidCustomerAmount: number;
  receivedAmount: number;
  expectedFeeAmount: number;
  actualFeeAmount: number;
  accountId: string | null;
  accountName: string | null;
  installmentMonths: number | null;
  expectedCashbackAmount: number;
  receivedCashbackAmount: number;
  reversedCashbackAmount: number;
  cashbackEligibleAt: string | null;
  cashbackDueAt: string | null;
  cashbackStatus: BonusStatus;
  calculation: Record<string, number | string | boolean>;
  note: string | null;
  allocations: Array<{
    id: string;
    movementId: string;
    movementNumber: string;
    amount: number;
    documentAmount: number;
    feeAmount: number;
    occurredAt: string;
  }>;
  cashbackAllocations: Array<{
    id: string;
    kind: 'receipt' | 'reversal';
    movementId: string;
    movementNumber: string;
    amount: number;
    occurredAt: string;
    note: string | null;
  }>;
};

export type OperationDetailData = {
  historicalSettlements?: Array<{id:string;kind:'bank_transfer'|'installment'|'trade_in'|'direct_salary';grossAmount:number;netAmount:number;feeAmount:number;label:string;productId:string|null;expenseOperationId:string|null;expenseNumber:string|null;sourceNote:string}>;
  saleExpenses?: SaleExpense[];
  operation: OperationDocument & {
    contactPhone: string | null;
    unit: string | null;
    warehouseName: string | null;
    createdByName: string | null;
  };
  items: Array<{
    id: string;
    position: number;
    productId: string;
    sourceItemId: string | null;
    productName: string;
    sku: string;
    unit: string;
    warehouseName: string;
    quantity: number;
    returnedQuantity: number;
    availableToReturn: number;
    availableReturnAmount?: number | null;
    unitPrice: number | null;
    unitCost: number | null;
    lineTotal: number | null;
    lineCost: number | null;
    additionalCostAmount: number | null;
    landedLineCost: number | null;
    landedUnitCost: number | null;
    serialTracked: boolean;
    serialUnits: Array<{
      id: string;
      serialNumber: string;
      status: 'in_transit' | 'in_stock' | 'sold' | 'missing' | 'cancelled';
      availableToReturn: boolean;
      warehouseName: string | null;
      sourceNumber: string | null;
      currentOperationNumber: string | null;
      createdAt: string;
    }>;
  }>;
  photos: Array<{
    id: string;
    operationId: string;
    operationItemId: string | null;
    inventoryUnitId: string | null;
    kind: 'purchase' | 'receipt' | 'label' | 'serial' | 'other';
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    note: string | null;
    createdAt: string;
    createdByName: string;
    url: string;
  }>;
  moneyMovements: Array<{
    id: string; number: string; type: string; category: string; amount: number;
    note: string | null; occurredAt: string; fromAccountName: string | null; toAccountName: string | null;
    paymentAllocationId: string | null; paymentAllocatedAmount: number | null;
    paymentDocumentAmount: number | null; paymentFeeAmount: number | null;
    paymentMethod: PaymentMethodCode | null;
    bonusAllocationId: string | null; bonusAllocatedAmount: number | null;
    costAdjustmentId: string | null;
  }>;
  inventoryMovements: Array<{
    id: string; type: string; quantityDelta: number; unitCost: number | null; note: string | null;
    occurredAt: string; productName: string; sku: string; warehouseName: string;
  }>;
  history: Array<{
    id: string; action: string; payload: Record<string, unknown> | null; occurredAt: string; actorName: string;
  }>;
  costAdjustments: Array<{
    id: string; operationItemId: string; category: 'delivery' | 'cargo' | 'customs' | 'commission' | 'other';
    amount: number; note: string | null; occurredAt: string; createdAt: string; voidedAt: string | null;
    moneyMovementId: string | null; movementNumber: string | null; reversalMovementId: string | null; reversalNumber: string | null;
    accountId: string | null; accountName: string | null; createdByName: string;
  }>;
  financialAccounts: Array<{ id: string; name: string; type: string; isDefault: boolean }>;
  paymentParts: OperationPaymentPart[];
};

export type SaleExpense = { id: string; category: string; amount: number; accountId: string | null; accountName: string | null; note: string | null; occurredAt: string; voidedAt: string | null; movementId: string | null };

export type DashboardData = {
  period?: {mode:string;from:string;to:string;bucket:'day'|'month';timezone:string};
  summary: {
    revenue: number | null;
    cost: number | null;
    profit: number | null;
    expenses: number | null;
    returns: number | null;
    tax: number | null;
    bankFees?: number | null;
    bonusIncome: number | null;
    count: number;
    pending: number;
  };
  inventory: {
    products: number;
    lowStock: number;
    stockValue: number | null;
    contacts: number;
  };
  operations: Operation[];
  dailyRevenue: Array<{ day: string; value: number }>;
};

export type InventoryRecordStatus = 'in_stock' | 'in_transit' | 'reserved' | 'defective' | 'repair' | 'in_build';

export type InventoryRecord = {
  id: string;
  productId: string;
  status: InventoryRecordStatus;
  quantity: number;
  originalQuantity: number;
  warehouseName: string | null;
  serialNumbers: string[];
  barcode: string | null;
  basePurchasePriceKnown: boolean;
  basePurchasePrice: number | null;
  deliveryCostKnown: boolean;
  deliveryCostTotal: number | null;
  supplierName: string | null;
  purchasedAt: string | null;
  plannedSalePrice: number | null;
  comment: string | null;
  photoFilename: string | null;
  missingFields: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type Product = {
  id: string;
  version?: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  purchasePrice: number | null;
  stockValue: number | null;
  salePrice: number;
  minimumQuantity: number;
  quantity: number;
  availableQuantity?: number;
  reservedQuantity?: number;
  incomingQuantity: number;
  archived: boolean;
  lowStock: boolean;
  trackingMode: 'quantity' | 'serial';
  serialTracked: boolean;
  trackedUnits: number;
  photoId: string | null;
  photoCount: number;
  statusCounts: Partial<Record<InventoryRecordStatus, number>>;
  inventoryRecords: InventoryRecord[];
  missingFields: string[];
  missingCount: number;
};

export type PcBuild = {
  id: string; number: string; name: string; status: 'building' | 'ready' | 'sold' | 'dismantled';
  plannedPrice: number | null; note: string; version: number;
  saleOperationId: string | null; saleNumber: string | null; costKnown: boolean; costAmount: number | null;
  createdAt: string; updatedAt: string;
  items: Array<{ productId: string; name: string; category: string; sku: string; quantity: number;
    serialTracked: boolean; unitIds: string[]; units: Array<{ id: string; serialNumber: string }>; salePrice: number }>;
};

export type Warehouse = {
  id: string;
  name: string;
  isDefault: boolean;
  productCount: number;
  units: number;
};

export type InventoryMovement = {
  id: string;
  type: string;
  quantityDelta: number;
  occurredAt: string;
  productName: string;
  sku: string;
  warehouseName: string;
  operationNumber: string | null;
};

export type CatalogInboundPurchase = {
  id: string;
  number: string;
  status: string;
  supplierName: string;
  occurredAt: string;
  dueAt: string | null;
  totalAmount: number | null;
  additionalCostAmount: number | null;
  deliveryCostAdded: boolean | null;
  quantity: number;
  itemCount: number;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    unit: string;
  }>;
};

export type CatalogData = {
  products: Product[];
  warehouses: Warehouse[];
  movements: InventoryMovement[];
  inboundPurchases: CatalogInboundPurchase[];
  summary: {
    activeProducts: number;
    lowStock: number;
    totalUnits: number;
    incomingUnits: number;
    repairUnits: number;
    defectiveUnits: number;
    inBuildUnits: number;
    reservedUnits: number;
    incompleteProducts: number;
    stockValue: number | null;
  };
};

export type InventorySession = {
  id: string;
  number: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  note: string | null;
  warehouseName: string;
  startedByName: string | null;
  completedByName: string | null;
  startedAt: string;
  completedAt: string | null;
  totalItems: number;
  countedItems: number;
  discrepancyItems: number;
  varianceUnits: number;
};

export type InventoryCountItem = {
  id: string;
  position: number;
  productId: string;
  sku: string;
  productName: string;
  category: string;
  unit: string;
  expectedQuantity: number;
  actualQuantity: number | null;
  variance: number | null;
  note: string | null;
  countedByName: string | null;
  countedAt: string | null;
  serialTracked: boolean;
  serialUnits: Array<{
    id: string;
    serialNumber: string;
    status: string;
    scanned: boolean;
    scannedAt: string | null;
    scannedByName: string | null;
  }>;
};

export type InventoryUnit = {
  id: string;
  serialNumber: string;
  status: 'in_transit' | 'in_stock' | 'sold' | 'missing' | 'cancelled';
  sourceItemId: string;
  currentOperationItemId: string | null;
  warehouseName: string | null;
  sourceNumber: string;
  currentOperationNumber: string | null;
  createdAt: string;
};

export type ScannerTarget = {
  id: string;
  type: 'purchase' | 'inventory';
  operationItemId: string | null;
  inventorySessionId: string | null;
  inventorySessionItemId: string | null;
  documentNumber: string | null;
  productName: string;
  sku: string;
  quantity: number;
  captured: number;
  expiresAt: string;
};

export type ScannerOverview = {
  devices: Array<{
    id: string; name: string; platform: 'android'; active: boolean;
    lastSeenAt: string | null; createdAt: string; userName: string;
  }>;
  events: Array<{
    id: string; serialNumber: string; source: string; status: 'pending' | 'conflict';
    error: string | null; createdAt: string; deviceName: string;
    productName: string | null; sku: string | null;
  }>;
  activeTarget: ScannerTarget | null;
};

export type InventorySessionDetail = {
  session: InventorySession;
  items: InventoryCountItem[];
};

export type Contact = {
  id: string;
  type: 'customer' | 'supplier' | 'both';
  name: string;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  note: string | null;
  archived: boolean;
  operationCount: number;
  turnover: number | null;
};

export type FinancialAccount = {
  id: string;
  name: string;
  type: 'cash' | 'bank' | 'kaspi' | 'reserve';
  currency: string;
  openingBalance: number;
  balance: number;
  isDefault: boolean;
  active: boolean;
  protected: boolean;
  hasMovements: boolean;
};

export type MoneyMovement = {
  id: string;
  number: string;
  type: 'income' | 'expense' | 'transfer';
  category: string;
  amount: number;
  note: string | null;
  occurredAt: string;
  fromAccountName: string | null;
  toAccountName: string | null;
  operationNumber: string | null;
  contactName: string | null;
  createdByName: string | null;
};

export type OutstandingOperation = {
  id: string;
  number: string;
  type: string;
  status: string;
  clientName: string;
  totalAmount: number;
  paidAmount: number;
  outstanding: number;
  dueAt: string | null;
  occurredAt: string;
};

export type UnallocatedPayment = {
  id: string;
  number: string;
  amount: number;
  allocatedAmount: number;
  availableAmount: number;
  category: string;
  note: string | null;
  occurredAt: string;
  toAccountName: string;
  accountId?: string;
  bankCode?: string | null;
  contactName: string | null;
};

export type BonusExpectation = {
  id: string;
  sourceKind: 'purchase' | 'freedom_qr_sale';
  operationId: string;
  paymentPartId: string | null;
  methodCode: PaymentMethodCode | null;
  number: string;
  clientName: string;
  expectedAmount: number;
  receivedAmount: number;
  remainingAmount: number;
  difference: number;
  eligibleAt: string | null;
  dueAt: string | null;
  status: BonusStatus;
  occurredAt: string;
};

export type FinanceData = {
  accounts: FinancialAccount[];
  movements: MoneyMovement[];
  outstanding: OutstandingOperation[];
  unallocatedPayments: UnallocatedPayment[];
  bonusExpectations: BonusExpectation[];
  summary: {
    balance: number;
    income: number;
    expense: number;
    netCashflow: number;
    movementCount: number;
    receivable: number;
    payable: number;
    bonusIncome: number;
  };
  cashflow: Array<{ day: string; income: number; expense: number }>;
  tax: {
    settings: TaxSettings;
    current: TaxPeriod;
    periods: TaxPeriod[];
  };
};

export type BankIngestDevice = {
  id: string;
  name: string;
  platform: 'android';
  active: boolean;
  lastSeenAt: string | null;
  createdAt: string;
};

export type BankInboxEvent = {
  id: string;
  externalKey: string;
  sourceApp: string;
  bankCode: string;
  direction: 'income' | 'expense';
  amount: number;
  currency: string;
  merchant: string | null;
  title: string | null;
  text: string | null;
  suggestedAccountName: string | null;
  occurredAt: string;
  status: 'pending' | 'confirmed' | 'ignored';
  financialAccountId: string | null;
  moneyMovementId: string | null;
  deviceName: string;
  accountName: string | null;
  movementNumber: string | null;
  operationNumber: string | null;
};

export type BankInboxOperation = {
  id: string;
  number: string;
  type: 'sale' | 'purchase' | 'expense' | 'return';
  status: string;
  clientName: string;
  totalAmount: number;
  paidAmount: number;
  outstanding: number;
  occurredAt: string;
};

export type BankInboxData = {
  devices: BankIngestDevice[];
  events: BankInboxEvent[];
  operations: BankInboxOperation[];
  bonusExpectations: BonusExpectation[];
};

export type TaxSettings = {
  label: string;
  ratePercent: number;
  periodType: 'half_year';
};

export type TaxPeriod = {
  periodStart: string;
  periodEnd: string;
  taxableBase: number;
  accrued: number;
  paid: number;
  payable: number;
};

export type TeamUser = {
  id: string;
  login: string;
  displayName: string;
  role: Role;
  active: boolean;
  lastLoginAt: string | null;
  telegramLinked?: boolean;
  telegramUserId?: string | null;
  telegramUsername?: string | null;
  telegramFirstName?: string | null;
  telegramLinkedAt?: string | null;
};
