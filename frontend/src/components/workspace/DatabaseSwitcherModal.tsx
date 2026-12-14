import React, { useState, useEffect, useRef } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { Database, Search, Check, X, Loader2, Plus, ExternalLink, Trash2 } from 'lucide-react';
import { CreateDatabaseModal } from './CreateDatabaseModal';
import { DropDatabaseModal, isSystemDatabase } from './DropDatabaseModal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  currentDatabase: string;
  onSelectDatabase: (dbName: string) => void;
  onOpenInNewTab?: (dbName: string) => void;
  onDatabaseDropped?: (droppedDb: string, fallbackDb?: string) => void;
}

export const DatabaseSwitcherModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  currentDatabase,
  onSelectDatabase,
  onOpenInNewTab,
  onDatabaseDropped,
}) => {
  const [databases, setDatabases] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadDatabases = () => {
    setIsLoading(true);
    SchemaHandler.GetDatabases(session.sessionId)
      .then(dbs => {
        setDatabases(dbs || []);
        const currentIdx = dbs?.findIndex(d => d === currentDatabase);
        if (currentIdx !== undefined && currentIdx >= 0) {
          setSelectedIndex(currentIdx);
        }
      })
      .catch(console.error)
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
      loadDatabases();
    }
  }, [isOpen, session.sessionId, currentDatabase]);

  if (!isOpen) return null;

  const filtered = databases.filter(d => d.toLowerCase().includes(search.toLowerCase()));

  const handleSelect = async (dbName: string) => {
    if (dbName === currentDatabase) {
      onClose();
      return;
    }
    setIsSwitching(true);
    try {
      await ConnectionHandler.SelectDatabase(session.sessionId, dbName);
      onSelectDatabase(dbName);
      onClose();
    } catch (err: any) {
      alert('Failed to switch database: ' + (err?.message || String(err)));
    } finally {
      setIsSwitching(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev < filtered.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : filtered.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        if (e.shiftKey && onOpenInNewTab) {
          onOpenInNewTab(filtered[selectedIndex]);
          onClose();
        } else {
          handleSelect(filtered[selectedIndex]);
        }
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/60 backdrop-blur-sm p-4 select-none">
        <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
          
          {/* Header Search Bar */}
          <div className="p-3 border-b border-[#2c313a] bg-[#141619] flex items-center space-x-2">
            <Database className="w-4 h-4 text-blue-500 flex-shrink-0" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Switch database... (Cmd + K)"
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handleKeyDown}
              className="flex-1 bg-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 text-xs focus:outline-none"
            />
            <button
              onClick={() => setIsCreateOpen(true)}
              className="px-2 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 !text-white rounded flex items-center space-x-1 flex-shrink-0 transition shadow-sm"
              title="Create New Database"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New DB</span>
            </button>
            {isSwitching ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-400 flex-shrink-0" />
            ) : (
              <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-white flex-shrink-0">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Database List */}
          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5 text-xs">
            {isLoading ? (
              <div className="flex items-center justify-center py-8 text-gray-500 space-x-2">
                <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                <span>Loading databases...</span>
              </div>
            ) : filtered.length === 0 ? (
              <div className="text-gray-500 text-center py-6">No databases found matching "{search}"</div>
            ) : (
              filtered.map((db, idx) => {
                const isSelected = idx === selectedIndex;
                const isCurrent = db === currentDatabase;

                return (
                  <div
                    key={db}
                    onClick={() => handleSelect(db)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`group px-3 py-2 rounded-lg flex items-center justify-between cursor-pointer transition ${
                      isSelected
                        ? 'bg-blue-600 !text-white'
                        : 'text-gray-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-[#20242b]'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5 truncate">
                      <Database className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? '!text-white' : 'text-blue-500'}`} />
                      <span className="font-medium truncate">{db}</span>
                    </div>

                    <div className="flex items-center space-x-2 flex-shrink-0">
                      {isCurrent && (
                        <span className={`flex items-center space-x-1 text-[11px] font-semibold ${isSelected ? '!text-white' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          <Check className="w-3.5 h-3.5" />
                          <span>Active</span>
                        </span>
                      )}
                      {onOpenInNewTab && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenInNewTab(db);
                            onClose();
                          }}
                          className={`p-1 rounded opacity-0 group-hover:opacity-100 transition ${
                            isSelected
                              ? 'hover:bg-blue-700 text-white'
                              : 'hover:bg-slate-200 dark:hover:bg-[#2c313a] text-gray-400 hover:text-white'
                          }`}
                          title="Open in New Workspace Tab"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!isSystemDatabase(session.driver, db) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDropTarget(db);
                          }}
                          className={`p-1 rounded opacity-0 group-hover:opacity-100 transition ${
                            isSelected
                              ? 'hover:bg-rose-600 text-white'
                              : 'hover:bg-rose-950/60 text-gray-400 hover:text-rose-400'
                          }`}
                          title={`Drop Database "${db}"`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Keyboard hints footer */}
          <div className="px-3 py-2 border-t border-[#2c313a] bg-[#141619] flex items-center justify-between text-[10px] text-gray-500">
            <span>Navigate: <kbd className="px-1 bg-slate-200 dark:bg-[#20242b] border border-slate-300 dark:border-[#2c313a] rounded text-slate-700 dark:text-gray-300">↑</kbd> <kbd className="px-1 bg-slate-200 dark:bg-[#20242b] border border-slate-300 dark:border-[#2c313a] rounded text-slate-700 dark:text-gray-300">↓</kbd></span>
            <span>Switch: <kbd className="px-1 bg-slate-200 dark:bg-[#20242b] border border-slate-300 dark:border-[#2c313a] rounded text-slate-700 dark:text-gray-300">Enter</kbd> · New Tab: <kbd className="px-1 bg-slate-200 dark:bg-[#20242b] border border-slate-300 dark:border-[#2c313a] rounded text-slate-700 dark:text-gray-300">Shift+Enter</kbd></span>
          </div>

        </div>
      </div>

      <CreateDatabaseModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        session={session}
        onSuccess={(newDb) => {
          onSelectDatabase(newDb);
          onClose();
        }}
      />

      <DropDatabaseModal
        isOpen={!!dropTarget}
        onClose={() => setDropTarget(null)}
        session={session}
        databaseName={dropTarget || ''}
        currentDatabase={currentDatabase}
        availableDatabases={databases}
        onSuccess={(droppedDb, fallbackDb) => {
          setDatabases(prev => prev.filter(d => d !== droppedDb));
          onDatabaseDropped?.(droppedDb, fallbackDb);
        }}
      />
    </>
  );
};
