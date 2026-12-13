import React, { useState, useRef, useEffect } from 'react';
import { Download, ChevronDown, FileSpreadsheet, FileText, Code2, Database } from 'lucide-react';
import { exportToCSV, exportToXLSX, exportToJSON, exportToSQL } from '../../utils/export';

interface Props {
  tableName: string;
  columns: string[];
  rows: Record<string, any>[];
  disabled?: boolean;
}

export const ExportDropdown: React.FC<Props> = ({ tableName, columns, rows, disabled }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleExport = (format: 'csv' | 'xlsx' | 'json' | 'sql') => {
    setIsOpen(false);
    const dateStr = new Date().toISOString().slice(0, 10);
    const baseName = `${tableName || 'query_result'}_${dateStr}`;

    switch (format) {
      case 'csv':
        exportToCSV(baseName, columns, rows);
        break;
      case 'xlsx':
        exportToXLSX(baseName, tableName || 'Sheet1', columns, rows);
        break;
      case 'json':
        exportToJSON(baseName, rows);
        break;
      case 'sql':
        exportToSQL(baseName, tableName || 'table_data', columns, rows);
        break;
    }
  };

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        onClick={() => !disabled && setIsOpen(!isOpen)}
        disabled={disabled || rows.length === 0}
        className="px-2.5 py-1 bg-[#1e2227] hover:bg-[#282c34] text-gray-300 hover:text-white border border-[#2c313a] rounded flex items-center space-x-1.5 text-xs transition disabled:opacity-40"
        title="Export data to CSV, XLSX, JSON or SQL"
      >
        <Download className="w-3.5 h-3.5 text-gray-400" />
        <span>Export</span>
        <ChevronDown className="w-3 h-3 text-gray-400" />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-1 w-48 bg-[#181b1f] border border-[#2c313a] rounded-lg shadow-xl z-50 py-1 text-xs">
          <button
            onClick={() => handleExport('xlsx')}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-[#20242b] flex items-center space-x-2 transition"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>Excel (.xlsx)</span>
          </button>
          <button
            onClick={() => handleExport('csv')}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-[#20242b] flex items-center space-x-2 transition"
          >
            <FileText className="w-4 h-4 text-blue-400" />
            <span>CSV (.csv)</span>
          </button>
          <button
            onClick={() => handleExport('json')}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-[#20242b] flex items-center space-x-2 transition"
          >
            <Code2 className="w-4 h-4 text-amber-400" />
            <span>JSON (.json)</span>
          </button>
          <button
            onClick={() => handleExport('sql')}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-[#20242b] flex items-center space-x-2 transition"
          >
            <Database className="w-4 h-4 text-purple-400" />
            <span>SQL Insert (.sql)</span>
          </button>
        </div>
      )}
    </div>
  );
};
