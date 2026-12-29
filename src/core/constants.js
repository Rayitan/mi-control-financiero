export const DB_NAME = 'mis_finanzas_db';
export const SCHEMA_VERSION = 3;
export const APP_VERSION = '1.3.0';
export const APP_NAME = 'Mis Finanzas';
export const TRANSFER_CATEGORY_ID = 'transferencia';
export const MAX_AMOUNT_COP = 999_999_999_999;
export const MAX_NOTE_LENGTH = 200;

export const TRANSACTION_TYPES = Object.freeze({
  EXPENSE: 'expense',
  INCOME: 'income',
  TRANSFER: 'transfer',
});

export const ACCOUNT_KINDS = Object.freeze({
  ASSET: 'asset',
  CREDIT: 'credit',
});

export const DEFAULT_ACCOUNTS = Object.freeze([
  {
    id: 'efectivo',
    name: 'Efectivo',
    kind: ACCOUNT_KINDS.ASSET,
    color: '#0F8A5F',
    icon: 'wallet',
    initialBalance: 0,
    order: 1,
    hidden: false,
  },
  {
    id: 'nequi',
    name: 'Nequi',
    kind: ACCOUNT_KINDS.ASSET,
    color: '#C02673',
    icon: 'smartphone',
    initialBalance: 0,
    order: 2,
    hidden: false,
  },
  {
    id: 'banco',
    name: 'Bancolombia (ahorros)',
    kind: ACCOUNT_KINDS.ASSET,
    color: '#2563EB',
    icon: 'landmark',
    initialBalance: 0,
    order: 3,
    hidden: false,
  },
  {
    id: 'nu_cuenta',
    name: 'Nu cuenta',
    kind: ACCOUNT_KINDS.ASSET,
    color: '#7C3AED',
    icon: 'landmark',
    initialBalance: 0,
    order: 4,
    hidden: false,
  },
  {
    id: 'tc_bancolombia',
    name: 'Tarjeta de crédito Bancolombia',
    kind: ACCOUNT_KINDS.CREDIT,
    color: '#D97706',
    icon: 'credit-card',
    initialBalance: 0,
    creditLimit: null,
    cutoffDay: null,
    paymentDueDay: null,
    order: 5,
    hidden: false,
  },
  {
    id: 'tc_nu',
    name: 'Tarjeta Nu',
    kind: ACCOUNT_KINDS.CREDIT,
    color: '#9333EA',
    icon: 'credit-card',
    initialBalance: 0,
    creditLimit: null,
    cutoffDay: null,
    paymentDueDay: null,
    order: 6,
    hidden: false,
  },
]);

export const DEFAULT_CATEGORIES = Object.freeze([
  // Gastos
  { id: 'alimentacion', name: 'Alimentación', type: 'expense', color: '#E15A34', icon: 'utensils', order: 1, hidden: false },
  { id: 'mercado', name: 'Mercado', type: 'expense', color: '#0F8A5F', icon: 'shopping-cart', order: 2, hidden: false },
  { id: 'transporte', name: 'Transporte', type: 'expense', color: '#2563EB', icon: 'bus', order: 3, hidden: false },
  { id: 'vivienda', name: 'Vivienda', type: 'expense', color: '#7C5A3B', icon: 'home', order: 4, hidden: false },
  { id: 'servicios', name: 'Servicios', type: 'expense', color: '#0891B2', icon: 'zap', order: 5, hidden: false },
  { id: 'salud', name: 'Salud', type: 'expense', color: '#DC2626', icon: 'heart', order: 6, hidden: false },
  { id: 'entretenimiento', name: 'Entretenimiento', type: 'expense', color: '#D97706', icon: 'film', order: 7, hidden: false },
  { id: 'educacion', name: 'Educación', type: 'expense', color: '#4F46E5', icon: 'book', order: 8, hidden: false },
  { id: 'ropa', name: 'Ropa y cuidado', type: 'expense', color: '#C02673', icon: 'shopping-bag', order: 9, hidden: false },
  { id: 'otros_gastos', name: 'Otros gastos', type: 'expense', color: '#64748B', icon: 'tag', order: 10, hidden: false },
  // Ingresos
  { id: 'salario', name: 'Salario', type: 'income', color: '#0D7C5F', icon: 'briefcase', order: 1, hidden: false },
  { id: 'freelance', name: 'Freelance', type: 'income', color: '#0E7490', icon: 'laptop', order: 2, hidden: false },
  { id: 'negocio', name: 'Negocio', type: 'income', color: '#B45309', icon: 'store', order: 3, hidden: false },
  { id: 'otros_ingresos', name: 'Otros ingresos', type: 'income', color: '#475569', icon: 'coins', order: 4, hidden: false },
]);

export const ACCOUNT_COLORS = Object.freeze([
  '#0F8A5F', '#C02673', '#DC2626', '#2563EB',
  '#7C3AED', '#9333EA', '#0891B2', '#D97706',
  '#4F46E5', '#64748B',
]);

export const ACCOUNT_ICONS = Object.freeze([
  { id: 'wallet', label: 'Billetera' },
  { id: 'smartphone', label: 'Celular' },
  { id: 'landmark', label: 'Banco' },
  { id: 'credit-card', label: 'Tarjeta' },
  { id: 'coins', label: 'Ahorros' },
  { id: 'briefcase', label: 'Trabajo' },
  { id: 'shield', label: 'Reserva' },
]);

export const CATEGORY_COLORS = Object.freeze([
  '#E15A34', '#0F8A5F', '#2563EB', '#7C5A3B',
  '#0891B2', '#DC2626', '#D97706', '#4F46E5',
  '#C02673', '#64748B',
]);

export const CATEGORY_ICONS = Object.freeze([
  { id: 'utensils', label: 'Comida' },
  { id: 'shopping-cart', label: 'Mercado' },
  { id: 'bus', label: 'Transporte' },
  { id: 'home', label: 'Hogar' },
  { id: 'zap', label: 'Servicios' },
  { id: 'heart', label: 'Salud' },
  { id: 'film', label: 'Ocio' },
  { id: 'book', label: 'Estudio' },
  { id: 'shopping-bag', label: 'Compras' },
  { id: 'tag', label: 'Otro' },
  { id: 'briefcase', label: 'Salario' },
  { id: 'laptop', label: 'Freelance' },
  { id: 'store', label: 'Negocio' },
  { id: 'coins', label: 'Ingreso' },
]);

export const QUICK_AMOUNTS = Object.freeze([5000, 10000, 15000, 20000, 50000]);

export const DEFAULT_SETTINGS = Object.freeze({
  id: 'app_settings',
  theme: 'system', // 'system' | 'light' | 'dark'
  privacyMode: false,
  autoPrivacyOnHide: false,
  pinEnabled: false,
  pinHash: null,
  pinSalt: null,
  defaultAccountId: 'efectivo',
  lastUsedAccountId: 'efectivo',
  lastUsedExpenseCategoryId: 'alimentacion',
  lastUsedIncomeCategoryId: 'salario',
  backupReminderDays: 14, // 0 = disabled
  lastBackupAt: null,
  backupReminderSnoozedUntil: null,
  firstUsedAt: null,
  daviplataMigrated: true,
  schemaMigratedVersion: 3,
});

export const BACKUP_REMINDER_MIN_TX = 5;

export const RECURRING_FREQUENCIES = Object.freeze([
  { id: 'mensual', label: 'Mensual' },
  { id: 'quincenal', label: 'Quincenal' },
  { id: 'semanal', label: 'Semanal' },
  { id: 'anual', label: 'Anual' },
]);

export const DEFAULT_ACCOUNT_MAP = Object.freeze(
  Object.fromEntries(DEFAULT_ACCOUNTS.map((a) => [a.id, a]))
);

export const DEFAULT_CATEGORY_MAP = Object.freeze(
  Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c]))
);
