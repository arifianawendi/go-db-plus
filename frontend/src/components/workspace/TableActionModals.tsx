import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import {
  AlertTriangle,
  X,
  Play,
  Check,
  AlertCircle,
  Edit2,
  Trash2,
  Database
} from 'lucide-react';

interface RenameProps {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  schema: string;
  currentTableName: string;
  onSuccess: (newName: string) => void;
}

export const RenameTableModal: React.FC<RenameProps> = ({
  isOpen,
  onClose,
  session,
  schema,
  currentTableName,
  onSuccess,
}) => {
  const isPG = session.driver === 'postgres';
  const [newName, setNewName] = useState(currentTableName);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setNewName(currentTableName);
      setErrorMsg(null);
    }
  }, [isOpen, currentTableName]);

  if (!isOpen) return null;

  const q = (s: string) => (isPG ? `"${s}"` : `\`${s}\``);
  const targetSchema = schema || session.database;

  const generateSQL = () => {
    const trimmed = newName.trim();
    if (!trimmed) return '-- Enter new table name';
    if (isPG) {
      return `ALTER TABLE ${q(targetSchema)}.${q(currentTableName)} RENAME TO ${q(trimmed)};`;
    }
    return `RENAME TABLE ${q(targetSchema)}.${q(currentTableName)} TO ${q(targetSchema)}.${q(trimmed)};`;
  };

  const handleRename = async () => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === currentTableName) {
      onClose();
      return;
    }

    setIsExecuting(true);
    setErrorMsg(null);

    try {
      const sql = generateSQL();
      const results = await QueryHandler.ExecuteQuery(session.sessionId, sql);
      for (const res of results) {
        if (res.error) throw new Error(res.error);
      }
      onSuccess(trimmed);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div 
        className="w-full max-w-md bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center">
              <Edit2 className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Rename Table</h3>
              <p className="text-[11px] text-gray-400 font-mono">Current: {currentTableName}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block text-gray-400 font-semibold mb-1.5">New Table Name</label>
            <input
              type="text"
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleRename();
                if (e.key === 'Escape') onClose();
              }}
              placeholder="new_table_name"
              className="w-full bg-[#121417] border border-[#2c313a] rounded-lg px-3 py-2 text-white font-mono focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-gray-500 font-mono text-[11px] mb-1">Generated SQL</label>
            <div className="p-2.5 rounded-lg bg-[#0f1114] border border-[#2c313a] font-mono text-[11px] text-blue-300 break-all">
              {generateSQL()}
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-950/80 border border-rose-800 text-rose-200 text-xs font-mono flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#2c313a] bg-[#141619] flex justify-end space-x-2">
          <button
            onClick={onClose}
            disabled={isExecuting}
            className="px-3.5 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-300 text-xs font-medium transition"
          >
            Cancel
          </button>
          <button
            onClick={handleRename}
            disabled={isExecuting || !newName.trim() || newName.trim() === currentTableName}
            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition flex items-center space-x-1.5 shadow-sm disabled:opacity-50"
          >
            <span>{isExecuting ? 'Renaming...' : 'Rename'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface DropProps {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  schema: string;
  tableName: string;
  onSuccess: () => void;
}

export const DropTableModal: React.FC<DropProps> = ({
  isOpen,
  onClose,
  session,
  schema,
  tableName,
  onSuccess,
}) => {
  const isPG = session.driver === 'postgres';
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) setErrorMsg(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const q = (s: string) => (isPG ? `"${s}"` : `\`${s}\``);
  const targetSchema = schema || session.database;

  const generateSQL = () => {
    if (isPG) {
      return `DROP TABLE IF EXISTS ${q(targetSchema)}.${q(tableName)} CASCADE;`;
    }
    return `DROP TABLE IF EXISTS ${q(targetSchema)}.${q(tableName)};`;
  };

  const handleDrop = async () => {
    setIsExecuting(true);
    setErrorMsg(null);

    try {
      const sql = generateSQL();
      const results = await QueryHandler.ExecuteQuery(session.sessionId, sql);
      for (const res of results) {
        if (res.error) throw new Error(res.error);
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div 
        className="w-full max-w-md bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded-lg bg-rose-600/20 text-rose-400 border border-rose-500/30 flex items-center justify-center">
              <Trash2 className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Drop Table</h3>
              <p className="text-[11px] text-gray-400 font-mono">{tableName}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/20 dark:border-rose-900/40 dark:text-rose-200 leading-relaxed flex items-start space-x-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-rose-900 dark:text-rose-300">Danger: Permanent Action</div>
              <div className="text-[11px] text-rose-800/90 dark:text-rose-200/80 mt-1">
                Are you sure you want to drop table <span className="font-mono font-bold text-rose-950 dark:text-white">"{tableName}"</span>? All records, schema definitions, and associated constraints will be permanently deleted.
              </div>
            </div>
          </div>

          <div>
            <label className="block text-gray-500 font-mono text-[11px] mb-1">SQL Statement</label>
            <div className="p-2.5 rounded-lg bg-rose-50/50 border border-rose-200 text-rose-700 dark:bg-[#0f1114] dark:border-[#2c313a] dark:text-rose-300 font-mono text-[11px] break-all">
              {generateSQL()}
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-950/80 border border-rose-800 text-rose-200 text-xs font-mono flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#2c313a] bg-[#141619] flex justify-end space-x-2">
          <button
            onClick={onClose}
            disabled={isExecuting}
            className="px-3.5 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-300 text-xs font-medium transition"
          >
            Cancel
          </button>
          <button
            onClick={handleDrop}
            disabled={isExecuting}
            className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition flex items-center space-x-1.5 shadow-sm"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isExecuting ? 'Dropping...' : 'Drop Table'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
