import React, { useState, useEffect } from 'react';
import { Bookmark, X, Search, Play, Trash2, Copy, Check, Clock, Database } from 'lucide-react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelectQuery: (sql: string) => void;
  currentDriver?: string;
  currentDatabase?: string;
  onQueriesCountChange?: (count: number) => void;
}

export const SavedQueriesModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSelectQuery,
  currentDriver,
  currentDatabase,
  onQueriesCountChange,
}) => {
  const [queries, setQueries] = useState<domain.SavedQuery[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [filterCurrentDb, setFilterCurrentDb] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadQueries = async () => {
    setIsLoading(true);
    try {
      const res = await QueryHandler.GetSavedQueries();
      const list = res || [];
      setQueries(list);
      onQueriesCountChange?.(list.length);
    } catch (err) {
      console.error('Failed to load saved queries:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadQueries();
      setSearch('');
      setDeletingId(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await QueryHandler.DeleteSavedQuery(id);
      const updated = queries.filter(q => q.id !== id);
      setQueries(updated);
      onQueriesCountChange?.(updated.length);
      setDeletingId(null);
    } catch (err) {
      console.error('Failed to delete query:', err);
    }
  };

  const handleCopy = (sql: string, id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(sql);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const filteredQueries = queries.filter(q => {
    if (filterCurrentDb && currentDatabase && q.databaseName && q.databaseName !== currentDatabase) {
      return false;
    }
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (
      q.title.toLowerCase().includes(s) ||
      q.queryText.toLowerCase().includes(s) ||
      (q.databaseName && q.databaseName.toLowerCase().includes(s))
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#181b1f] border border-slate-200 dark:border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-gray-200 flex flex-col max-h-[85vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Bookmark className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Saved Queries</div>
              <div className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">
                {queries.length} query snippet(s)
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:text-gray-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-[#2c313a]/60 bg-white dark:bg-[#181b1f] flex items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 dark:text-gray-500" />
            <input
              autoFocus
              type="text"
              placeholder="Filter queries by title or SQL..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#131518] border border-slate-200 dark:border-[#2c313a] rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          {currentDatabase && (
            <label className="flex items-center space-x-1.5 text-xs text-slate-600 dark:text-gray-400 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={filterCurrentDb}
                onChange={e => setFilterCurrentDb(e.target.checked)}
                className="rounded border-slate-300 dark:border-[#3e4451] text-blue-600 focus:ring-0 focus:outline-none"
              />
              <span>This DB only ({currentDatabase})</span>
            </label>
          )}
        </div>

        {/* List Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {isLoading ? (
            <div className="text-center py-12 text-xs text-slate-400 dark:text-gray-500">
              Loading saved queries...
            </div>
          ) : filteredQueries.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400 dark:text-gray-500 space-y-1">
              <p className="font-semibold text-slate-600 dark:text-gray-300">
                {search ? 'No queries match your search' : 'No saved queries yet'}
              </p>
              <p className="text-[11px]">
                In Query Editor, type a query and click "Save Query" or press ⌘+S to save.
              </p>
            </div>
          ) : (
            filteredQueries.map(q => (
              <div
                key={q.id}
                onClick={() => {
                  onSelectQuery(q.queryText);
                  onClose();
                }}
                className="group border border-slate-200 dark:border-[#2c313a] hover:border-blue-500 dark:hover:border-blue-400 rounded-xl p-3.5 bg-slate-50/50 dark:bg-[#141619] hover:bg-slate-50 dark:hover:bg-[#1a1d22] transition cursor-pointer space-y-2 shadow-sm"
              >
                {/* Query Header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <span className="font-semibold text-slate-900 dark:text-white text-xs">
                      {q.title}
                    </span>
                    {q.databaseName && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-[#282c34] text-slate-700 dark:text-gray-300">
                        {q.driver ? `${q.driver.toUpperCase()} • ` : ''}{q.databaseName}
                      </span>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="flex items-center space-x-1 opacity-80 group-hover:opacity-100 transition">
                    <button
                      type="button"
                      onClick={e => handleCopy(q.queryText, q.id, e)}
                      title="Copy SQL to clipboard"
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-[#2c313a] transition"
                    >
                      {copiedId === q.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {deletingId === q.id ? (
                      <div className="flex items-center space-x-1 bg-rose-500/10 rounded px-1.5 py-0.5" onClick={e => e.stopPropagation()}>
                        <span className="text-[10px] text-rose-500 font-medium">Delete?</span>
                        <button
                          type="button"
                          onClick={e => handleDelete(q.id, e)}
                          className="px-1 py-0.5 text-[10px] bg-rose-600 text-white rounded font-semibold"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setDeletingId(null);
                          }}
                          className="px-1 py-0.5 text-[10px] text-slate-500 dark:text-gray-400 rounded"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setDeletingId(q.id);
                        }}
                        title="Delete query"
                        className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onSelectQuery(q.queryText);
                        onClose();
                      }}
                      className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium transition flex items-center space-x-1 shadow-xs ml-1"
                      title="Insert into editor"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Use</span>
                    </button>
                  </div>
                </div>

                {/* SQL Preview Snippet */}
                <div className="font-mono text-[11px] text-slate-600 dark:text-gray-400 bg-white dark:bg-[#121417] p-2 rounded-lg border border-slate-200/70 dark:border-[#24272e] line-clamp-2 overflow-hidden leading-relaxed">
                  {q.queryText}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-200 dark:bg-[#282c34] hover:bg-slate-300 dark:hover:bg-[#323640] text-slate-800 dark:text-gray-200 text-xs font-medium transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
