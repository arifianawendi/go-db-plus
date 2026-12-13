import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import { Upload, X, FileText, Check, AlertCircle, Loader2, Table } from 'lucide-react';
import { Select } from '../common/Select';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  currentSchema: string;
  defaultTable?: string;
  onImportComplete?: () => void;
}

export const ImportModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  currentSchema,
  defaultTable,
  onImportComplete,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [fileType, setFileType] = useState<'csv' | 'xlsx' | 'json' | 'sql' | null>(null);
  const [targetTable, setTargetTable] = useState(defaultTable || '');
  const [tables, setTables] = useState<domain.TableInfo[]>([]);
  const [parsedData, setParsedData] = useState<{ columns: string[]; rows: any[] } | null>(null);
  const [sqlContent, setSqlContent] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (isOpen) {
      setFile(null);
      setFileType(null);
      setParsedData(null);
      setSqlContent('');
      setStatusMsg(null);
      setTargetTable(defaultTable || '');

      SchemaHandler.GetTables(session.sessionId, currentSchema || 'public')
        .then(res => setTables(res || []))
        .catch(console.error);
    }
  }, [isOpen, session.sessionId, currentSchema, defaultTable]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    setFile(selected);
    setStatusMsg(null);
    setIsLoading(true);

    const ext = selected.name.split('.').pop()?.toLowerCase();

    try {
      if (ext === 'sql') {
        setFileType('sql');
        const text = await selected.text();
        setSqlContent(text);
      } else if (ext === 'json') {
        setFileType('json');
        const text = await selected.text();
        const json = JSON.parse(text);
        if (Array.isArray(json) && json.length > 0) {
          const cols = Object.keys(json[0]);
          setParsedData({ columns: cols, rows: json });
        } else {
          throw new Error('JSON file must contain an array of objects');
        }
      } else if (ext === 'csv' || ext === 'xlsx' || ext === 'xls') {
        setFileType(ext === 'csv' ? 'csv' : 'xlsx');
        const buffer = await selected.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[firstSheetName];
        const rows: any[] = XLSX.utils.sheet_to_json(sheet);
        if (rows.length > 0) {
          const cols = Object.keys(rows[0]);
          setParsedData({ columns: cols, rows });
        } else {
          throw new Error('Sheet is empty or has no data rows');
        }
      } else {
        throw new Error('Unsupported file format. Please upload CSV, XLSX, JSON, or SQL.');
      }
    } catch (err: any) {
      setStatusMsg({ text: err?.message || String(err), isError: true });
    } finally {
      setIsLoading(false);
    }
  };

  const handleExecuteImport = async () => {
    setIsImporting(true);
    setStatusMsg(null);

    try {
      if (fileType === 'sql') {
        if (!sqlContent.trim()) throw new Error('SQL content is empty');
        const results = await QueryHandler.ExecuteQuery(session.sessionId, sqlContent);
        const hasErr = results?.some(r => r.error);
        if (hasErr) {
          const firstErr = results.find(r => r.error)?.error;
          throw new Error(firstErr || 'Failed executing SQL script');
        }
        setStatusMsg({ text: 'SQL script executed successfully!', isError: false });
      } else {
        if (!targetTable) throw new Error('Please select a target table');
        if (!parsedData || parsedData.rows.length === 0) throw new Error('No rows to import');

        // Batch insert rows
        const cols = parsedData.columns;
        const colNamesStr = cols.map(c => session.driver === 'postgres' ? `"${c}"` : `\`${c}\``).join(', ');
        const isPG = session.driver === 'postgres';
        const tblIdentifier = isPG 
          ? `"${currentSchema || 'public'}"."${targetTable}"` 
          : `\`${currentSchema || session.database}\`.\`${targetTable}\``;

        const batchSize = 100;
        let totalInserted = 0;

        for (let i = 0; i < parsedData.rows.length; i += batchSize) {
          const batch = parsedData.rows.slice(i, i + batchSize);
          const valueClauses = batch.map(row => {
            const vals = cols.map(c => {
              const v = row[c];
              if (v === null || v === undefined) return 'NULL';
              if (typeof v === 'number') return String(v);
              if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
              const s = String(v).replace(/'/g, "''");
              return `'${s}'`;
            });
            return `(${vals.join(', ')})`;
          });

          const sql = `INSERT INTO ${tblIdentifier} (${colNamesStr}) VALUES ${valueClauses.join(', ')};`;
          const res = await QueryHandler.ExecuteQuery(session.sessionId, sql);
          if (res?.length && res[0].error) {
            throw new Error(res[0].error);
          }
          totalInserted += batch.length;
        }

        setStatusMsg({ text: `Successfully imported ${totalInserted} rows into ${targetTable}!`, isError: false });
      }

      onImportComplete?.();
    } catch (err: any) {
      setStatusMsg({ text: 'Import failed: ' + (err?.message || String(err)), isError: true });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none">
      <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[85vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Import Data</h2>
              <p className="text-[11px] text-gray-400">Import from CSV, Excel (XLSX), JSON or SQL file</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white hover:bg-[#282c34] transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
          
          {/* File Picker */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-[#2c313a] hover:border-blue-500/50 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition bg-[#141619]/50 hover:bg-[#1a1d22]"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.json,.sql"
              onChange={handleFileChange}
              className="hidden"
            />
            <Upload className="w-8 h-8 text-blue-400 mb-2" />
            <p className="text-gray-300 font-medium">
              {file ? file.name : 'Click to select CSV, Excel, JSON or SQL file'}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {file ? `${(file.size / 1024).toFixed(1)} KB` : 'Supports .csv, .xlsx, .json, and .sql files'}
            </p>
          </div>

          {/* Target Table Selector (if data file) */}
          {fileType && fileType !== 'sql' && (
            <Select
              label="Target Table"
              value={targetTable}
              onChange={e => setTargetTable(e.target.value)}
              options={[
                { value: '', label: '-- Choose target table --' },
                ...tables.map(t => ({ value: t.name, label: t.name })),
              ]}
            />
          )}

          {/* Parsed Preview */}
          {isLoading ? (
            <div className="flex items-center justify-center py-4 text-gray-400 space-x-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
              <span>Parsing file...</span>
            </div>
          ) : parsedData ? (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400 text-[11px]">
                <span>Preview ({parsedData.rows.length} total rows, showing top 3)</span>
                <span>{parsedData.columns.length} columns</span>
              </div>
              <div className="overflow-x-auto border border-[#2c313a] rounded-lg bg-[#141619]">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="bg-[#181b1f] border-b border-[#2c313a] text-gray-400">
                    <tr>
                      {parsedData.columns.slice(0, 5).map(c => (
                        <th key={c} className="px-2.5 py-1.5 border-r border-[#2c313a]">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsedData.rows.slice(0, 3).map((r, idx) => (
                      <tr key={idx} className="border-b border-[#24272e]">
                        {parsedData.columns.slice(0, 5).map(c => (
                          <td key={c} className="px-2.5 py-1 text-gray-300 border-r border-[#24272e] truncate max-w-[120px]">
                            {String(r[c] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : fileType === 'sql' && sqlContent ? (
            <div className="space-y-1">
              <span className="text-gray-400 text-[11px]">SQL Script Preview (first 300 chars):</span>
              <pre className="p-3 bg-[#141619] border border-[#2c313a] rounded-lg font-mono text-[11px] text-emerald-300 max-h-32 overflow-auto whitespace-pre-wrap">
                {sqlContent.slice(0, 300)}...
              </pre>
            </div>
          ) : null}

          {/* Status Message */}
          {statusMsg && (
            <div className={`p-3 rounded-lg border flex items-center space-x-2 text-xs font-mono ${
              statusMsg.isError 
                ? 'bg-rose-950/30 border-rose-800/60 text-rose-300' 
                : 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
            }`}>
              {statusMsg.isError ? (
                <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              ) : (
                <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-3 px-6 py-3.5 border-t border-[#2c313a] bg-[#141619]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 hover:bg-[#282c34] text-gray-400 hover:text-white rounded-lg transition text-xs font-medium"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleExecuteImport}
            disabled={isImporting || !file || (fileType !== 'sql' && (!targetTable || !parsedData))}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition text-xs font-semibold flex items-center space-x-1.5 shadow-md shadow-blue-600/20 disabled:opacity-40"
          >
            {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{isImporting ? 'Importing...' : 'Start Import'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
