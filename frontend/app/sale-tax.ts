// This is the owner's input shortcut, not a tax-rate policy or a server-side
// recalculation. Stored amounts change only after an explicit edit and save.
function amountMinor(value: string): number | null {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(minor) && minor <= 1_000_000_000_000 ? minor : null;
}

export function saleTaxFromBase(base: string): string | null {
  const minor = amountMinor(base);
  if (minor === null) return null;
  // Integer minor units avoid floating-point errors at half-cent boundaries.
  const taxMinor = Math.floor((minor * 3 + 50) / 100);
  return String(taxMinor / 100);
}

export function saleTaxIsManual(base: string, tax: string): boolean {
  if (!tax.trim()) return false;
  const calculated = saleTaxFromBase(base);
  return calculated === null || amountMinor(tax) !== amountMinor(calculated);
}
