import * as XLSX from 'xlsx';
import * as SchemaHandler from '../../wailsjs/go/handlers/SchemaHandler';

function stringToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export const exportToCSV = async (filename: string, columns: string[], rows: Record<string, any>[]): Promise<string | null> => {
  const header = columns.map(c => `"${c.replace(/"/g, '""')}"`).join(',');
  const lines = rows.map(r => 
    columns.map(c => {
      const v = r[c];
      if (v === null || v === undefined) return '';
      const s = String(v);
      return `"${s.replace(/"/g, '""')}"`;
    }).join(',')
  );
  const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
  const base64 = stringToBase64(csvContent);
  const targetName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  return await SchemaHandler.SaveFile(targetName, base64);
};

export const exportToXLSX = async (filename: string, sheetName: string, columns: string[], rows: Record<string, any>[]): Promise<string | null> => {
  const formattedData = rows.map(r => {
    const obj: Record<string, any> = {};
    columns.forEach(c => {
      obj[c] = r[c] ?? '';
    });
    return obj;
  });

  const worksheet = XLSX.utils.json_to_sheet(formattedData, { header: columns });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName || 'Data');
  
  const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
  const targetName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  return await SchemaHandler.SaveFile(targetName, base64);
};

export const exportToJSON = async (filename: string, rows: Record<string, any>[]): Promise<string | null> => {
  const jsonContent = JSON.stringify(rows, null, 2);
  const base64 = stringToBase64(jsonContent);
  const targetName = filename.endsWith('.json') ? filename : `${filename}.json`;
  return await SchemaHandler.SaveFile(targetName, base64);
};

export const exportToSQL = async (filename: string, tableName: string, columns: string[], rows: Record<string, any>[]): Promise<string | null> => {
  const lines: string[] = [
    `-- GoDBPlus Export: ${tableName}`,
    `-- Date: ${new Date().toISOString()}`,
    `-- Rows: ${rows.length}`,
    '',
  ];

  const colNames = columns.map(c => `\`${c}\``).join(', ');

  rows.forEach(r => {
    const valStrs = columns.map(c => {
      const v = r[c];
      if (v === null || v === undefined) return 'NULL';
      if (typeof v === 'number') return String(v);
      if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
      return `'${String(v).replace(/'/g, "''")}'`;
    });
    lines.push(`INSERT INTO \`${tableName}\` (${colNames}) VALUES (${valStrs.join(', ')});`);
  });

  const sqlContent = lines.join('\n');
  const base64 = stringToBase64(sqlContent);
  const targetName = filename.endsWith('.sql') ? filename : `${filename}.sql`;
  return await SchemaHandler.SaveFile(targetName, base64);
};
