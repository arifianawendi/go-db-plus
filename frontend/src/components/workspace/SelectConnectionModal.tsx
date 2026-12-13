import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { Database, Search, Plus, X, ArrowRight, CheckCircle2, Folder, ChevronDown, ChevronRight } from 'lucide-react';
import { ConnectionModal } from '../connection/ConnectionModal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConnect: (conn: domain.ConnectionConfig) => void;
  openSessionIds: string[];
  openConnNames: string[];
}

const COLOR_MAP: Record<string, string> = {
  red: 'bg-rose-500',
  green: 'bg-emerald-500',
  blue: 'bg-blue-500',
  yellow: 'bg-amber-500',
  purple: 'bg-purple-500',
};

export const SelectConnectionModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onConnect,
  openConnNames,
}) => {
  const [connections, setConnections] = useState<domain.ConnectionConfig[]>([]);
  const [search, setSearch] = useState('');
  const [selectedConn, setSelectedConn] = useState<domain.ConnectionConfig | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = (groupName: string) => {
    setCollapsedGroups(prev => ({ ...prev, [groupName]: !prev[groupName] }));
  };

  const loadConnections = async () => {
    setIsLoading(true);
    try {
      const list = await ConnectionHandler.GetSavedConnections();
      setConnections(list || []);
      if (list && list.length > 0 && !selectedConn) {
        setSelectedConn(list[0]);
      }
    } catch (err) {
      console.error('Failed to load connections:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadConnections();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const filtered = connections.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.database.toLowerCase().includes(search.toLowerCase()) ||
    c.host.toLowerCase().includes(search.toLowerCase()) ||
    c.driver.toLowerCase().includes(search.toLowerCase()) ||
    (c.group && c.group.toLowerCase().includes(search.toLowerCase()))
  );

  const grouped = React.useMemo(() => {
    const map: Record<string, domain.ConnectionConfig[]> = {};
    for (const c of filtered) {
      const g = (c.group && c.group.trim()) ? c.group.trim() : 'Ungrouped';
      if (!map[g]) map[g] = [];
      map[g].push(c);
    }
    return map;
  }, [filtered]);

  const groupNames = Object.keys(grouped).sort((a, b) => {
    if (a === 'Ungrouped') return 1;
    if (b === 'Ungrouped') return -1;
    return a.localeCompare(b);
  });

  const handleConnectSelected = (conn: domain.ConnectionConfig) => {
    onConnect(conn);
    onClose();
  };

  const handleConnectionSaved = async (conn: domain.ConnectionConfig, autoConnect: boolean) => {
    await loadConnections();
    setIsCreateModalOpen(false);
    if (autoConnect) {
      handleConnectSelected(conn);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#2c313a] flex items-center justify-between bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <Database className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-white">Open Database Connection</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-white rounded hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Actions Bar */}
        <div className="p-3 border-b border-[#2c313a] bg-[#16181c] flex items-center space-x-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-gray-500" />
            <input
              type="text"
              autoFocus
              placeholder="Search saved connections or groups..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-[#131518] border border-[#2c313a] rounded-lg pl-8 pr-3 py-1.5 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium flex items-center space-x-1.5 shadow-sm transition flex-shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Connection</span>
          </button>
        </div>

        {/* Connections List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {filtered.length === 0 ? (
            <div className="text-center py-10 text-gray-500 text-xs">
              {search ? 'No connections match your search query.' : 'No saved connections found.'}
            </div>
          ) : (
            groupNames.map(groupName => {
              const conns = grouped[groupName] || [];
              const isCollapsed = !!collapsedGroups[groupName];
              const showHeader = groupNames.length > 1 || groupName !== 'Ungrouped';

              return (
                <div key={groupName} className="space-y-1">
                  {showHeader && (
                    <div
                      onClick={() => toggleGroup(groupName)}
                      className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-gray-400 hover:text-gray-200 cursor-pointer select-none rounded hover:bg-[#20242b] transition"
                    >
                      <div className="flex items-center space-x-1.5 truncate">
                        {isCollapsed ? (
                          <ChevronRight className="w-3 h-3 text-gray-500" />
                        ) : (
                          <ChevronDown className="w-3 h-3 text-gray-500" />
                        )}
                        <Folder className="w-3.5 h-3.5 text-blue-400/80" />
                        <span className="truncate">{groupName}</span>
                      </div>
                      <span className="text-[10px] px-1.5 py-0.2 bg-[#20252d] text-gray-400 rounded-full font-mono">
                        {conns.length}
                      </span>
                    </div>
                  )}

                  {!isCollapsed && (
                    <div className="space-y-1 pl-1">
                      {conns.map(conn => {
                        const isSelected = selectedConn?.id === conn.id;
                        const isOpen = openConnNames.includes(conn.name);
                        const colorBg = COLOR_MAP[conn.colorTag] || 'bg-gray-500';

                        return (
                          <div
                            key={conn.id}
                            onClick={() => setSelectedConn(conn)}
                            onDoubleClick={() => handleConnectSelected(conn)}
                            className={`p-2.5 rounded-lg border cursor-pointer transition flex items-center justify-between group ${
                              isSelected
                                ? 'bg-[#20252d] border-blue-500/50 text-white shadow-sm'
                                : 'bg-[#181b1f] border-[#2c313a]/50 hover:bg-[#1e2227] text-gray-300'
                            }`}
                          >
                            <div className="flex items-center space-x-3 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${colorBg}`} />
                              <div className="min-w-0">
                                <div className="flex items-center space-x-2">
                                  <span className="text-xs font-semibold truncate text-white">{conn.name}</span>
                                  <span className="text-[9px] uppercase font-mono px-1.5 py-0.2 rounded bg-[#282c34] text-gray-400">
                                    {conn.driver}
                                  </span>
                                  {isOpen && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 flex items-center space-x-0.5">
                                      <CheckCircle2 className="w-2.5 h-2.5 mr-0.5" />
                                      Connected
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-gray-400 font-mono truncate mt-0.5">
                                  {conn.host}:{conn.port} • db: <span className="text-gray-300">{conn.database}</span>
                                </div>
                              </div>
                            </div>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleConnectSelected(conn);
                              }}
                              className="px-2.5 py-1 rounded bg-[#282c34] hover:bg-blue-600 text-gray-300 hover:text-white text-xs font-medium transition flex items-center space-x-1 opacity-80 group-hover:opacity-100 flex-shrink-0"
                            >
                              <span>Connect</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#2c313a] bg-[#141619] flex items-center justify-between text-xs text-gray-400">
          <span>Double-click or press Connect to open session</span>
          <button
            onClick={onClose}
            className="px-3 py-1.5 bg-[#282c34] hover:bg-[#323842] text-gray-200 rounded-md transition"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Nested Create Connection Modal */}
      {isCreateModalOpen && (
        <ConnectionModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onSaved={handleConnectionSaved}
        />
      )}
    </div>
  );
};
