import React, { useState, useEffect, useRef } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import { Search, Table, Eye, X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  currentSchema: string;
  onSelectTable: (tableName: string, schema: string) => void;
}

export const QuickOpenModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  currentSchema,
  onSelectTable,
}) => {
  const [query, setQuery] = useState('');
  const [tables, setTables] = useState<domain.TableInfo[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
      SchemaHandler.GetTables(session.sessionId, currentSchema || 'public')
        .then(res => setTables(res || []))
        .catch(console.error);
    }
  }, [isOpen, session.sessionId, currentSchema]);

  if (!isOpen) return null;

  const filtered = tables.filter(t => t.name.toLowerCase().includes(query.toLowerCase()));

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
        onSelectTable(filtered[selectedIndex].name, currentSchema);
        onClose();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/60 backdrop-blur-sm p-4 select-none">
      <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        
        {/* Search Input Bar */}
        <div className="p-3 border-b border-[#2c313a] bg-[#141619] flex items-center space-x-2.5">
          <Search className="w-4 h-4 text-blue-400 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Type a table or view name..."
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="flex-1 bg-transparent text-white placeholder-gray-500 text-xs focus:outline-none"
          />
          <button onClick={onClose} className="p-1 rounded text-gray-500 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5 text-xs">
          {filtered.length === 0 ? (
            <div className="text-gray-500 text-center py-6 text-xs">No tables found matching "{query}"</div>
          ) : (
            filtered.map((t, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={t.name}
                  onClick={() => {
                    onSelectTable(t.name, currentSchema);
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`px-3 py-2 rounded-lg flex items-center justify-between cursor-pointer transition ${
                    isSelected ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-[#20242b]'
                  }`}
                >
                  <div className="flex items-center space-x-2.5 truncate">
                    {t.type === 'VIEW' ? (
                      <Eye className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-white' : 'text-emerald-400'}`} />
                    ) : (
                      <Table className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-white' : 'text-blue-400'}`} />
                    )}
                    <span className="font-medium truncate">{t.name}</span>
                  </div>
                  <span className={`text-[10px] font-mono ${isSelected ? 'text-blue-200' : 'text-gray-500'}`}>
                    {t.type || 'TABLE'}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Keyboard hints footer */}
        <div className="px-3 py-2 border-t border-[#2c313a] bg-[#141619] flex items-center justify-between text-[10px] text-gray-500">
          <span>Navigate with <kbd className="px-1 bg-[#20242b] border border-[#2c313a] rounded text-gray-300">↑</kbd> <kbd className="px-1 bg-[#20242b] border border-[#2c313a] rounded text-gray-300">↓</kbd></span>
          <span>Open with <kbd className="px-1 bg-[#20242b] border border-[#2c313a] rounded text-gray-300">Enter</kbd></span>
        </div>

      </div>
    </div>
  );
};
