import * as XLSX from 'xlsx';

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function exportToExcel(
  rows: Record<string, unknown>[],
  filename: string,
  sheetName = 'Sheet1',
): void {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Message: 'No records' }]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportToCSV(
  rows: Record<string, unknown>[],
  filename: string,
): void {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Message: 'No records' }]);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportToDoc(
  title: string,
  headers: string[],
  rows: (string | number)[][],
  filename: string,
  subtitle?: string,
): void {
  const escapeHtml = (v: string | number) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const tableHeader = headers
    .map(
      (h) =>
        `<th style="border:1px solid #cbd5e1;padding:6px 10px;background:#0b4a8f;color:#f8e4a0;text-align:left;font-size:12px;">${escapeHtml(h)}</th>`,
    )
    .join('');
  const tableRows = rows
    .map(
      (r) =>
        `<tr>${r
          .map(
            (cell) =>
              `<td style="border:1px solid #cbd5e1;padding:6px 10px;font-size:12px;">${escapeHtml(cell)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body style="font-family:Arial,sans-serif;color:#0f172a;">
    <div style="background:#0b4a8f;color:#e5c158;padding:12px 16px;border-bottom:4px solid #e5c158;margin-bottom:12px;">
      <h1 style="color:#e5c158;margin:0;font-size:20px;">${escapeHtml(title)}</h1>
      ${subtitle ? `<p style="color:#e0f2fe;margin:4px 0 0 0;font-size:12px;">${escapeHtml(subtitle)}</p>` : ''}
    </div>
    <table style="border-collapse:collapse;width:100%;margin-top:12px;">
      <thead><tr>${tableHeader}</tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </body></html>`;

  const blob = new Blob([html], { type: 'application/msword' });
  downloadBlob(blob, filename.endsWith('.doc') ? filename : `${filename}.doc`);
}

export function downloadTextFile(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([content], { type: mime }), filename);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseSpreadsheetFile(file: File): Promise<Record<string, unknown>[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
}
