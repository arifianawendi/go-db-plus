import React from 'react';
import { Code, Check, X, AlertTriangle } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCommit: () => void;
  statements: string[];
  isCommitting: boolean;
}

export const PreviewSQLModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onCommit,
  statements,
  isCommitting,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 select-none">
      <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400">
              <Code className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Preview SQL Changes</h2>
              <p className="text-[11px] text-gray-400">
                {statements.length} statement{statements.length > 1 ? 's' : ''} to be executed in a single atomic transaction
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* SQL Statements Container */}
        <div className="p-6 overflow-y-auto flex-1 font-mono text-xs bg-[#131518] space-y-3">
          {statements.length === 0 ? (
            <div className="text-gray-500 text-center py-8">No changes staged.</div>
          ) : (
            statements.map((sql, idx) => (
              <div
                key={idx}
                className="p-3 rounded bg-[#181b1f] border border-[#2c313a] text-emerald-300 whitespace-pre-wrap select-text selection:bg-blue-600 selection:text-white"
              >
                {sql}
              </div>
            ))
          )}
        </div>

        {/* Warning Note */}
        <div className="px-6 py-2.5 bg-amber-500/5 border-t border-b border-amber-500/20 flex items-center space-x-2 text-[11px] text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          <span>If any statement fails, all changes will be rolled back automatically.</span>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end space-x-3 px-6 py-3.5 border-t border-[#2c313a] bg-[#141619]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 hover:bg-[#282c34] text-gray-400 hover:text-white rounded-lg transition text-xs font-medium"
          >
            Discard & Close
          </button>
          <button
            type="button"
            onClick={onCommit}
            disabled={isCommitting || statements.length === 0}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition text-xs font-semibold flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isCommitting ? 'Committing...' : 'Commit to Database'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
