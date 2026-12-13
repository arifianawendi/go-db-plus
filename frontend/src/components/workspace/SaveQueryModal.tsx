import React, { useState, useEffect } from 'react';
import { BookmarkPlus, X, Check, Database } from 'lucide-react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  querySql: string;
  driver: string;
  databaseName: string;
  onSaved: (saved: domain.SavedQuery) => void;
}

export const SaveQueryModal: React.FC<Props> = ({
  isOpen,
  onClose,
  querySql,
  driver,
  databaseName,
  onSaved,
}) => {
  const [title, setTitle] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      // Suggest title from first SQL comment if available
      const trimmed = querySql.trim();
      const commentMatch = trimmed.match(/^--\s*(.+)$/m);
      if (commentMatch && commentMatch[1]) {
        setTitle(commentMatch[1].trim());
      } else {
        const firstLine = trimmed.split('\n')[0].slice(0, 35);
        setTitle(firstLine || 'Untitled Query');
      }
      setError(null);
    }
  }, [isOpen, querySql]);

  if (!isOpen) return null;

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!title.trim() || !querySql.trim()) {
      setError('Please provide a query title.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const q = new domain.SavedQuery({
        id: '',
        title: title.trim(),
        queryText: querySql,
        driver,
        databaseName,
      });

      const res = await QueryHandler.SaveQuery(q);
      onSaved(res);
      onClose();
    } catch (err: any) {
      setError('Failed to save query: ' + (err?.message || String(err)));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div
        className="w-full max-w-md bg-white dark:bg-[#181b1f] border border-slate-200 dark:border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <BookmarkPlus className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Save Query</div>
              <div className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">
                {driver.toUpperCase()} • {databaseName}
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

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-6 space-y-4 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              Query Title
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. Monthly Active Users Report"
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="w-full bg-white dark:bg-[#131518] border border-slate-300 dark:border-[#2c313a] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition shadow-sm font-medium"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              SQL Preview
            </label>
            <pre className="max-h-36 overflow-auto p-3 rounded-lg bg-slate-100 dark:bg-[#131518] border border-slate-200 dark:border-[#2c313a] text-slate-800 dark:text-gray-300 font-mono text-[11px] whitespace-pre-wrap select-text leading-relaxed">
              {querySql.trim() || '-- Empty query'}
            </pre>
          </div>

          {error && (
            <div className="text-rose-600 dark:text-rose-400 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-[#282c34] text-xs font-medium transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !title.trim()}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition shadow-sm flex items-center space-x-1.5 disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Query'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
