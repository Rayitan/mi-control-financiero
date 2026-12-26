export const DB_NAME = 'mis_finanzas_db';
export const SCHEMA_VERSION = 1;
export const APP_NAME = 'Mis Finanzas';
export const TRANSFER_CATEGORY_ID = 'transferencia';
export const MAX_AMOUNT_COP = 999_999_999_999;
export const MAX_NOTE_LENGTH = 200;

export const TRANSACTION_TYPES = Object.freeze({
  EXPENSE: 'expense',
  INCOME: 'income',
  TRANSFER: 'transfer',
});

export const DEFAULT_ACCOUNTS = Object.freeze([
  {
    id: 'efectivo',
    name: 'Efectivo',
    color: '#0F8A5F',
    icon: 'wallet',
    initialBalance: 0,
    order: 1,
  },
  {
    id: 'nequi',
    name: 'Nequi',
    color: '#C02673',
    icon: 'smartphone',
    initialBalance: 0,
    order: 2,
  },
  {
    id: 'banco',
    name: 'Banco',
    color: '#2563EB',
    icon: 'landmark',
    initialBalance: 0,
    order: 3,
  },
]);

export const DEFAULT_CATEGORIES = Object.freeze([
  // Gastos
  { id: 'alimentacion', name: 'Alimentación', type: 'expense', color: '#E15A34', icon: 'utensils', order: 1 },
  { id: 'mercado', name: 'Mercado', type: 'expense', color: '#0F8A5F', icon: 'shopping-cart', order: 2 },
  { id: 'transporte', name: 'Transporte', type: 'expense', color: '#2563EB', icon: 'bus', order: 3 },
  { id: 'vivienda', name: 'Vivienda', type: 'expense', color: '#7C5A3B', icon: 'home', order: 4 },
  { id: 'servicios', name: 'Servicios', type: 'expense', color: '#0891B2', icon: 'zap', order: 5 },
  { id: 'salud', name: 'Salud', type: 'expense', color: '#DC2626', icon: 'heart', order: 6 },
  { id: 'entretenimiento', name: 'Entretenimiento', type: 'expense', color: '#D97706', icon: 'film', order: 7 },
  { id: 'educacion', name: 'Educación', type: 'expense', color: '#4F46E5', icon: 'book', order: 8 },
  { id: 'ropa', name: 'Ropa y cuidado', type: 'expense', color: '#C02673', icon: 'shopping-bag', order: 9 },
  { id: 'otros_gastos', name: 'Otros gastos', type: 'expense', color: '#64748B', icon: 'tag', order: 10 },
  // Ingresos
  { id: 'salario', name: 'Salario', type: 'income', color: '#0D7C5F', icon: 'briefcase', order: 1 },
  { id: 'freelance', name: 'Freelance', type: 'income', color: '#0E7490', icon: 'laptop', order: 2 },
  { id: 'negocio', name: 'Negocio', type: 'income', color: '#B45309', icon: 'store', order: 3 },
  { id: 'otros_ingresos', name: 'Otros ingresos', type: 'income', color: '#475569', icon: 'coins', order: 4 },
]);

export const QUICK_AMOUNTS = Object.freeze([5000, 10000, 15000, 20000, 50000]);

export const DEFAULT_SETTINGS = Object.freeze({
  id: 'app_settings',
  theme: 'system', // 'system' | 'light' | 'dark'
  privacyMode: false,
  defaultAccountId: 'efectivo',
  lastUsedAccountId: 'efectivo',
  lastUsedExpenseCategoryId: 'alimentacion',
  lastUsedIncomeCategoryId: 'salario',
  backupReminderDays: 14, // 0 = disabled
  lastBackupAt: null,
  backupReminderSnoozedUntil: null,
  firstUsedAt: null,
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
