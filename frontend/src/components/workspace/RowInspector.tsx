import React from 'react';
import { X, Copy, Check, Eye } from 'lucide-react';
import { formatCellDisplay } from '../../utils/format';

interface Props {
  row: Record<string, any> | null;
  columns: string[];
  onClose: () => void;
}

export const RowInspector: React.FC<Props> = ({ row, columns, onClose }) => {
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const handleCopy = (key: string, val: any) => {
    const text = typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val ?? '');
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const isJSON = (val: any): boolean => {
    if (typeof val === 'object' && val !== null) return true;
    if (typeof val === 'string' && (val.startsWith('{') || val.startsWith('['))) {
      try {
        JSON.parse(val);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  };

  return (
    <div className="w-80 border-l border-slate-200 dark:border-[#2c313a] bg-white dark:bg-[#181b1f] flex flex-col h-full text-xs select-none shadow-lg flex-shrink-0 z-10">
      
      {/* Inspector Header */}
      <div className="p-3 border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] flex items-center justify-between">
        <div className="flex items-center space-x-1.5">
          <Eye className="w-4 h-4 text-blue-500" />
          <span className="font-semibold text-slate-800 dark:text-white">Row Inspector</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200 dark:text-gray-400 dark:hover:text-white dark:hover:bg-[#282c34] transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!row ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 dark:text-gray-500 space-y-2">
          <Eye className="w-8 h-8 opacity-40 text-blue-500 mb-1" />
          <p className="font-medium text-slate-700 dark:text-gray-300">No Row Selected</p>
          <p className="text-[11px] leading-relaxed">
            Click any row in the table to inspect column values and raw JSON.
          </p>
        </div>
      ) : (
        /* Row Fields */
        <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
          {columns.map(col => {
            const val = row[col];
            const jsonDetected = isJSON(val);
            let formattedJSON = '';
            if (jsonDetected) {
              try {
                formattedJSON = JSON.stringify(typeof val === 'string' ? JSON.parse(val) : val, null, 2);
              } catch {
                formattedJSON = String(val);
              }
            }

            return (
              <div key={col} className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 dark:text-gray-300 font-mono text-[11px]">{col}</span>
                  <button
                    onClick={() => handleCopy(col, val)}
                    className="text-slate-400 hover:text-slate-700 dark:text-gray-500 dark:hover:text-white p-0.5 rounded transition"
                    title="Copy Value"
                  >
                    {copiedKey === col ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>

                {jsonDetected ? (
                  <pre className="p-2 bg-slate-50 dark:bg-[#131518] border border-slate-200 dark:border-[#2c313a] rounded text-[11px] font-mono text-emerald-700 dark:text-emerald-300 overflow-x-auto whitespace-pre-wrap select-text">
                    {formattedJSON}
                  </pre>
                ) : (
                  <div className="p-2 bg-slate-50 dark:bg-[#131518] border border-slate-200 dark:border-[#2c313a] rounded text-[11px] font-mono text-slate-800 dark:text-gray-200 break-words select-text">
                    {val === null || val === undefined ? (
                      <span className="text-slate-400 dark:text-gray-500 italic">NULL</span>
                    ) : (
                      formatCellDisplay(val)
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
};
