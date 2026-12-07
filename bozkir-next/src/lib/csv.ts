/** CSV dışa aktarımlarında tek istekte üretilecek en fazla satır sayısı. */
export const MAX_EXPORT_ROWS = 20000;

/** Basit CSV ayrıştırıcı (tırnaklı alan destekli, CRLF/LF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Tek bir CSV hücresini güvenli biçimde kaçırır. */
export function csvCell(value: unknown): string {
  let s = String(value ?? '');
  // CSV formula injection: baştaki boşlukları atlayıp = + - @ ya da tab/CR
  // ile başlayan değerleri metne sabitle (Excel/Sheets yine formül sanmasın).
  if (/^\s*[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
