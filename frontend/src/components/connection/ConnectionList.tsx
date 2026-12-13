import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { Plus, Search, Database, Copy, Trash2, Edit3, ArrowRight, ShieldCheck, Terminal, Folder, ChevronDown, ChevronRight, Sun, Moon, Info, Download, Upload } from 'lucide-react';
import { ConnectionModal } from './ConnectionModal';
import { ExportConnectionsModal } from './ExportConnectionsModal';
import { ImportConnectionsModal } from './ImportConnectionsModal';
import { AboutModal } from '../workspace/AboutModal';
import { useTheme } from '../../context/ThemeContext';

interface Props {
  onConnect: (conn: domain.ConnectionConfig) => void;
}

const COLOR_MAP: Record<string, string> = {
  red: 'bg-rose-500',
  green: 'bg-emerald-500',
  blue: 'bg-blue-500',
  yellow: 'bg-amber-500',
  purple: 'bg-purple-500',
};

export const ConnectionList: React.FC<Props> = ({ onConnect }) => {
  const { theme, toggleTheme } = useTheme();
  const [connections, setConnections] = useState<domain.ConnectionConfig[]>([]);
  const [search, setSearch] = useState('');
  const [selectedConn, setSelectedConn] = useState<domain.ConnectionConfig | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<domain.ConnectionConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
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
    loadConnections();
  }, []);

  const [deletingConn, setDeletingConn] = useState<domain.ConnectionConfig | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDuplicate = async (conn: domain.ConnectionConfig) => {
    const copy = new domain.ConnectionConfig({
      ...conn,
      id: '',
      name: `${conn.name} (Copy)`
    });
    try {
      await ConnectionHandler.SaveConnection(copy);
      loadConnections();
    } catch (err) {
      alert('Failed to duplicate connection');
    }
  };

  const confirmDelete = async () => {
    if (!deletingConn) return;
    setIsDeleting(true);
    try {
      await ConnectionHandler.DeleteSavedConnection(deletingConn.id);
      if (selectedConn?.id === deletingConn.id) {
        setSelectedConn(null);
      }
      setDeletingConn(null);
      await loadConnections();
    } catch (err) {
      console.error('Failed to delete connection:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const filtered = connections.filter(c => 
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.database.toLowerCase().includes(search.toLowerCase()) ||
    c.host.toLowerCase().includes(search.toLowerCase()) ||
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

  return (
    <div className="flex h-screen w-screen bg-[#131518] text-[#abb2bf] select-none font-sans overflow-hidden">
      
      {/* Left Pane - Saved Connection List */}
      <div className="w-80 border-r border-[#2c313a] bg-[#181b1f] flex flex-col h-full">
        {/* Header / Brand with generous top padding for macOS window traffic lights */}
        <div className="px-5 pt-12 pb-3.5 border-b border-[#2c313a] flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-white tracking-wide text-sm">GoDBPlus</span>
              <span className="ml-1.5 text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400">Pro</span>
            </div>
          </div>
          <div className="flex items-center space-x-1">
            <button
              onClick={() => setIsExportOpen(true)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-emerald-400 hover:bg-[#20242b] transition"
              title="Export Connections Backup"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setIsImportOpen(true)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-400 hover:bg-[#20242b] transition"
              title="Import Connections Backup"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={toggleTheme}
              className="p-1.5 rounded-lg text-gray-400 hover:text-amber-400 hover:bg-[#20242b] transition"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => setIsAboutOpen(true)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-blue-400 hover:bg-[#20242b] transition"
              title="About GoDBPlus PRO"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setEditingConn(null);
                setIsModalOpen(true);
              }}
              className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition shadow-sm ml-0.5"
              title="Create New Connection"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-4 py-3 border-b border-[#2c313a]/60">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-gray-500" />
            <input
              type="text"
              placeholder="Filter connections..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-[#131518] border border-[#2c313a] rounded-lg pl-8 pr-3 py-1.5 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>
        </div>

        {/* List items with Groups */}
        <div className="flex-1 overflow-y-auto p-2 space-y-2">
          {filtered.length === 0 ? (
            <div className="text-center py-12 px-4 text-xs text-gray-500">
              {search ? 'No connections match filter' : 'No saved connections yet.\nClick "+" to create one.'}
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
                      <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 text-slate-700 dark:bg-[#20252d] dark:text-gray-400 rounded-full font-mono font-semibold">
                        {conns.length}
                      </span>
                    </div>
                  )}

                  {!isCollapsed && (
                    <div className="space-y-1 pl-1">
                      {conns.map(conn => {
                        const isSelected = selectedConn?.id === conn.id;
                        const colorBg = COLOR_MAP[conn.colorTag] || 'bg-gray-500';

                        return (
                          <div
                            key={conn.id}
                            onClick={() => setSelectedConn(conn)}
                            onDoubleClick={() => onConnect(conn)}
                            className={`p-2.5 rounded-lg cursor-pointer transition flex items-center justify-between group ${
                              isSelected ? 'bg-[#282c34] text-white shadow-sm' : 'hover:bg-[#20242b] text-gray-300'
                            }`}
                          >
                            <div className="flex items-center space-x-3 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${colorBg}`} />
                              <div className="min-w-0">
                                <div className="flex items-center space-x-1.5">
                                  <span className="text-xs font-semibold truncate leading-snug">{conn.name}</span>
                                  {conn.group && groupNames.length <= 1 && (
                                    <span className="text-[9px] px-1 py-0.2 bg-[#131518] text-gray-400 rounded font-mono">
                                      {conn.group}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-gray-400 truncate font-mono">
                                  {conn.driver} • {conn.host}:{conn.port}
                                </div>
                              </div>
                            </div>

                            <div className="opacity-0 group-hover:opacity-100 flex items-center space-x-1 transition flex-shrink-0">
                              <button
                                onClick={e => {
                                  e.stopPropagation();
                                  setEditingConn(conn);
                                  setIsModalOpen(true);
                                }}
                                className="p-1 hover:text-white rounded text-gray-400 hover:bg-[#323842]"
                                title="Edit"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={e => {
                                  e.stopPropagation();
                                  handleDuplicate(conn);
                                }}
                                className="p-1 hover:text-white rounded text-gray-400 hover:bg-[#323842]"
                                title="Duplicate"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={e => {
                                  e.stopPropagation();
                                  setDeletingConn(conn);
                                }}
                                className="p-1 hover:text-rose-400 rounded text-gray-400 hover:bg-[#323842]"
                                title="Delete Connection"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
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
      </div>

      {/* Right Pane - Selected Connection Preview & Quick Connect */}
      <div className="flex-1 flex flex-col h-full bg-[#131518]">
        {selectedConn ? (
          <div className="flex-1 flex flex-col justify-between p-10 max-w-xl mx-auto w-full">
            <div className="space-y-6 pt-10">
              <div className="flex items-center space-x-3">
                <span className={`w-4 h-4 rounded-full ${COLOR_MAP[selectedConn.colorTag] || 'bg-gray-500'}`} />
                <h1 className="text-xl font-bold text-white tracking-wide">{selectedConn.name}</h1>
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-[#282c34] text-gray-300">
                  {selectedConn.environment || 'Local'}
                </span>
              </div>

              <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl p-5 space-y-3.5 text-xs shadow-lg">
                <div className="flex justify-between py-1 border-b border-[#2c313a]/50">
                  <span className="text-gray-400">Driver</span>
                  <span className="font-semibold text-white uppercase">{selectedConn.driver}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#2c313a]/50">
                  <span className="text-gray-400">Host</span>
                  <span className="font-mono text-gray-200">{selectedConn.host}:{selectedConn.port}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#2c313a]/50">
                  <span className="text-gray-400">Database</span>
                  <span className="font-mono text-gray-200">{selectedConn.database || '(default)'}</span>
                </div>
                {selectedConn.driver === 'postgres' && selectedConn.schema && (
                  <div className="flex justify-between py-1 border-b border-[#2c313a]/50">
                    <span className="text-gray-400">Schema</span>
                    <span className="font-mono text-gray-200">{selectedConn.schema}</span>
                  </div>
                )}
                <div className="flex justify-between py-1 border-b border-[#2c313a]/50">
                  <span className="text-gray-400">User</span>
                  <span className="font-mono text-gray-200">{selectedConn.user}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#2c313a]/50">
                  <span className="text-gray-400">SSL Mode</span>
                  <span className="text-gray-200 flex items-center space-x-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{selectedConn.sslMode}</span>
                  </span>
                </div>
                {selectedConn.ssh?.enabled && (
                  <div className="flex justify-between py-1">
                    <span className="text-gray-400">SSH Bastion</span>
                    <span className="text-gray-200 flex items-center space-x-1 font-mono text-[11px]">
                      <Terminal className="w-3.5 h-3.5 text-blue-400" />
                      <span>{selectedConn.ssh.user}@{selectedConn.ssh.host}:{selectedConn.ssh.port}</span>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Connect Button */}
            <div className="pb-10 flex items-center space-x-3">
              <button
                onClick={() => onConnect(selectedConn)}
                className="flex-1 py-3 px-6 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl transition flex items-center justify-center space-x-2 shadow-lg shadow-blue-600/30 text-sm"
              >
                <span>Connect to Database</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setEditingConn(selectedConn);
                  setIsModalOpen(true);
                }}
                className="py-3 px-4 bg-[#1e2227] hover:bg-[#282c34] border border-[#2c313a] text-gray-200 font-medium rounded-xl transition text-sm"
              >
                Edit
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-gray-500">
            <Database className="w-12 h-12 text-[#2c313a] mb-3" />
            <h3 className="text-base font-semibold text-gray-400">No Connection Selected</h3>
            <p className="text-xs max-w-sm mt-1">Select a database connection from the sidebar, or create a new one to begin managing your data.</p>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deletingConn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">Delete Connection?</h3>
            <p className="text-xs text-gray-400">
              Are you sure you want to delete <span className="text-white font-semibold">{deletingConn.name}</span>? This will also remove stored credentials from your Keychain.
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingConn(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-400 hover:text-white hover:bg-[#282c34]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={isDeleting}
                className="px-4 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white shadow-sm disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Connection Modal */}
      <ConnectionModal
        isOpen={isModalOpen}
        initialConfig={editingConn}
        onClose={() => {
          setIsModalOpen(false);
          setEditingConn(null);
        }}
        onSaved={(conn, autoConnect) => {
          loadConnections();
          if (autoConnect) {
            onConnect(conn);
          }
        }}
      />

      {isAboutOpen && (
        <AboutModal
          isOpen={isAboutOpen}
          onClose={() => setIsAboutOpen(false)}
        />
      )}

      {isExportOpen && (
        <ExportConnectionsModal
          isOpen={isExportOpen}
          onClose={() => setIsExportOpen(false)}
          connectionsCount={connections.length}
        />
      )}

      {isImportOpen && (
        <ImportConnectionsModal
          isOpen={isImportOpen}
          onClose={() => setIsImportOpen(false)}
          onImportSuccess={loadConnections}
        />
      )}
    </div>

  );
};
