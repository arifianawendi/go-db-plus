/**
 * Utility for formatting database cell values based on column metadata.
 * Designed to mirror TablePlus presentation standards (clean dates, readable timestamps).
 */
export function formatCellDisplay(val: any, dataType?: string): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' || typeof val === 'boolean') return String(val);

  const str = String(val);
  const dt = dataType ? dataType.trim().toLowerCase() : '';

  // Pure DATE columns: only display YYYY-MM-DD
  if (dt === 'date' || (dt.includes('date') && !dt.includes('time'))) {
    const match = str.match(/^(\d{4}-\d{2}-\d{2})([T\s].*)?$/);
    if (match) {
      return match[1];
    }
  }

  // Pure TIME columns: only display HH:mm:ss[.ffffff]
  if (dt === 'time' || dt === 'time without time zone') {
    const match = str.match(/^(\d{4}-\d{2}-\d{2}[T\s])?(\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:[+-]\d{2}(?::?\d{2})?|Z)?$/);
    if (match && match[2]) {
      return match[2];
    }
  }

  // Fallback for midnight UTC ISO strings (common when Go time.Time dates are marshaled)
  if (!dataType) {
    const zeroTimeMatch = str.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?(?:Z|[+-]00:?00)?$/);
    if (zeroTimeMatch) {
      return zeroTimeMatch[1];
    }
  }

  return str;
}
