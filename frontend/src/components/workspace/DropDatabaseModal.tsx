import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { AlertTriangle, X, Trash2, AlertCircle, Loader2 } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  databaseName: string;
  currentDatabase: string;
  availableDatabases: string[];
  onSuccess: (droppedDb: string, fallbackDb?: string) => void;
}

const PG_SYSTEM_DBS = new Set(['postgres', 'template0', 'template1']);
const MYSQL_SYSTEM_DBS = new Set(['mysql', 'information_schema', 'performance_schema', 'sys']);

export const isSystemDatabase = (driver: string, dbName: string): boolean => {
  const lower = dbName.toLowerCase();
  if (driver === 'postgres') return PG_SYSTEM_DBS.has(lower);
  return MYSQL_SYSTEM_DBS.has(lower);
};

export const DropDatabaseModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  databaseName,
  currentDatabase,
  availableDatabases,
  onSuccess,
}) => {
  const isPG = session.driver === 'postgres';
  const [confirmInput, setConfirmInput] = useState('');
  const [forceTerminate, setForceTerminate] = useState(true);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setConfirmInput('');
      setForceTerminate(true);
      setErrorMsg(null);
    }
  }, [isOpen, databaseName]);

  if (!isOpen || !databaseName) return null;

  const isActive = databaseName === currentDatabase;
  const escapedPgIdent = databaseName.replace(/"/g, '""');
  const escapedPgLiteral = databaseName.replace(/'/g, "''");
  const escapedMysqlIdent = databaseName.replace(/`/g, '``');

  const generateSQL = (): string => {
    if (isPG) {
      const terminateLine = forceTerminate
        ? `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${escapedPgLiteral}' AND pid <> pg_backend_pid();\n`
        : '';
      return `${terminateLine}DROP DATABASE IF EXISTS "${escapedPgIdent}";`;
    }
    return `DROP DATABASE IF EXISTS \`${escapedMysqlIdent}\`;`;
  };

  const resolveFallbackDb = (): string | undefined => {
    const others = availableDatabases.filter(d => d !== databaseName);
    if (isPG) {
      return others.find(d => d === 'postgres') || others.find(d => !isSystemDatabase('postgres', d)) || 'postgres';
    }
    return others.find(d => !isSystemDatabase('mysql', d)) || others[0];
  };

  const handleDrop = async () => {
    if (confirmInput.trim() !== databaseName) return;
    setIsExecuting(true);
    setErrorMsg(null);

    try {
      let fallbackDb: string | undefined;

      if (isPG) {
        if (isActive) {
          fallbackDb = resolveFallbackDb();
          if (fallbackDb) {
            await ConnectionHandler.SelectDatabase(session.sessionId, fallbackDb);
          }
        }
        if (forceTerminate) {
          const termRes = await QueryHandler.ExecuteQuery(
            session.sessionId,
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${escapedPgLiteral}' AND pid <> pg_backend_pid();`
          );
          for (const res of termRes || []) {
            if (res.error) throw new Error(res.error);
          }
        }
        const dropRes = await QueryHandler.ExecuteQuery(
          session.sessionId,
          `DROP DATABASE IF EXISTS "${escapedPgIdent}";`
        );
        for (const res of dropRes || []) {
          if (res.error) throw new Error(res.error);
        }
      } else {
        const dropRes = await QueryHandler.ExecuteQuery(
          session.sessionId,
          `DROP DATABASE IF EXISTS \`${escapedMysqlIdent}\`;`
        );
        for (const res of dropRes || []) {
          if (res.error) throw new Error(res.error);
        }
        if (isActive) {
          fallbackDb = resolveFallbackDb();
          if (fallbackDb) {
            await ConnectionHandler.SelectDatabase(session.sessionId, fallbackDb);
          }
        }
      }

      onSuccess(databaseName, isActive ? fallbackDb : undefined);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded-lg bg-rose-600/20 text-rose-400 border border-rose-500/30 flex items-center justify-center">
              <Trash2 className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Drop Database</h3>
              <p className="text-[11px] text-gray-400 font-mono">{databaseName}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isExecuting}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-900/50 text-rose-200 leading-relaxed flex items-start space-x-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-rose-300">Permanent Action</div>
              <div className="text-[11px] text-rose-200/80 mt-1">
                Dropping <span className="font-mono font-bold text-white">"{databaseName}"</span> permanently deletes all tables, views, data, and schemas inside it.
                {isActive && ' Active connection will switch to another database.'}
              </div>
            </div>
          </div>

          {isPG && (
            <label className="flex items-center space-x-2 cursor-pointer text-xs text-gray-300">
              <input
                type="checkbox"
                checked={forceTerminate}
                onChange={e => setForceTerminate(e.target.checked)}
                className="rounded border-[#2c313a] bg-[#121417] text-rose-500 focus:ring-0"
              />
              <span>Force close active connections before drop</span>
            </label>
          )}

          <div>
            <label className="block text-gray-400 mb-1.5">
              Type <span className="font-mono font-bold text-white">{databaseName}</span> to confirm
            </label>
            <input
              type="text"
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              value={confirmInput}
              onChange={e => setConfirmInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && confirmInput.trim() === databaseName) handleDrop();
                if (e.key === 'Escape') onClose();
              }}
              placeholder={databaseName}
              className="w-full bg-[#121417] border border-[#2c313a] rounded-lg px-3 py-2 text-white font-mono focus:border-rose-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-gray-500 font-mono text-[11px] mb-1">Generated SQL</label>
            <pre className="p-2.5 rounded-lg bg-[#0f1114] border border-[#2c313a] font-mono text-[11px] text-rose-300 whitespace-pre-wrap break-all">
              {generateSQL()}
            </pre>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-950/80 border border-rose-800 text-rose-200 text-xs font-mono flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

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
            disabled={isExecuting || confirmInput.trim() !== databaseName}
            className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition flex items-center space-x-1.5 shadow-sm disabled:opacity-40"
          >
            {isExecuting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>{isExecuting ? 'Dropping...' : 'Drop Database'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
