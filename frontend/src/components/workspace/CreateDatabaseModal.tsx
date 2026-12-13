import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { Database, Plus, X, Play, AlertCircle, Check, Code2 } from 'lucide-react';
import { Select } from '../common/Select';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  onSuccess: (newDbName: string) => void;
}

const MYSQL_CHARSETS = [
  { charset: 'utf8mb4', defaultCollation: 'utf8mb4_unicode_ci' },
  { charset: 'utf8mb4', defaultCollation: 'utf8mb4_0900_ai_ci' },
  { charset: 'utf8mb4', defaultCollation: 'utf8mb4_general_ci' },
  { charset: 'utf8', defaultCollation: 'utf8_general_ci' },
  { charset: 'latin1', defaultCollation: 'latin1_swedish_ci' },
];

const PG_ENCODINGS = ['UTF8', 'LATIN1', 'SQL_ASCII'];

export const CreateDatabaseModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  onSuccess,
}) => {
  const isPG = session.driver === 'postgres';
  const [dbName, setDbName] = useState('');
  const [charset, setCharset] = useState(isPG ? 'UTF8' : 'utf8mb4');
  const [collation, setCollation] = useState('utf8mb4_unicode_ci');
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDbName('');
      setCharset(isPG ? 'UTF8' : 'utf8mb4');
      setCollation('utf8mb4_unicode_ci');
      setErrorMsg(null);
    }
  }, [isOpen, isPG]);

  if (!isOpen) return null;

  const generateSQL = () => {
    const trimmed = dbName.trim();
    if (!trimmed) return '-- Enter database name';
    if (isPG) {
      return `CREATE DATABASE "${trimmed}" ENCODING '${charset}';`;
    }
    return `CREATE DATABASE \`${trimmed}\` CHARACTER SET ${charset} COLLATE ${collation};`;
  };

  const handleCreate = async () => {
    const trimmed = dbName.trim();
    if (!trimmed) {
      setErrorMsg('Database name cannot be empty.');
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

      // If MySQL, auto-select newly created database
      if (!isPG) {
        try {
          await ConnectionHandler.SelectDatabase(session.sessionId, trimmed);
        } catch (e) {
          console.warn('Could not auto-select new MySQL database:', e);
        }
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
            <div className="w-8 h-8 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center space-x-1.5">
                <span>Create New Database</span>
                <span className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border font-semibold ${
                  session.driver === 'postgres'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300'
                    : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                }`}>
                  {session.driver}
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">Create database on current server</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block text-slate-700 dark:text-gray-300 font-semibold mb-1.5">Database Name</label>
            <input
              type="text"
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              value={dbName}
              onChange={e => setDbName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') onClose();
              }}
              placeholder="my_database"
              className="w-full h-9 bg-white dark:bg-[#121417] border border-slate-300 dark:border-[#2c313a] rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white font-mono focus:border-blue-500 focus:outline-none transition shadow-sm"
            />
          </div>

          {isPG ? (
            <Select
              label="Encoding"
              value={charset}
              onChange={e => setCharset(e.target.value)}
              options={PG_ENCODINGS.map(enc => ({ value: enc, label: enc }))}
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 items-end">
              <Select
                label="Character Set"
                value={charset}
                onChange={e => {
                  const nextCharset = e.target.value;
                  setCharset(nextCharset);
                  const matched = MYSQL_CHARSETS.find(c => c.charset === nextCharset);
                  if (matched) setCollation(matched.defaultCollation);
                }}
                options={MYSQL_CHARSETS.map(c => ({ value: c.charset, label: c.charset }))}
              />

              <div>
                <label className="block text-slate-700 dark:text-gray-300 font-semibold mb-1.5">Collation</label>
                <input
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={collation}
                  onChange={e => setCollation(e.target.value)}
                  className="w-full h-9 bg-white dark:bg-[#121417] border border-slate-300 dark:border-[#2c313a] rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white font-mono focus:border-blue-500 focus:outline-none transition shadow-sm"
                />
              </div>
            </div>
          )}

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
            onClick={handleCreate}
            disabled={isExecuting || !dbName.trim()}
            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition flex items-center space-x-1.5 shadow-sm disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{isExecuting ? 'Creating...' : 'Create Database'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
