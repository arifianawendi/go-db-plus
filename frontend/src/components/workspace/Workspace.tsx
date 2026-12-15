import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as MutationHandler from '../../../wailsjs/go/handlers/MutationHandler';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import { WorkspaceTab } from '../../types';
import { Sidebar, OpenConnectionItem } from './Sidebar';
import { DataGrid } from './DataGrid';
import { QueryEditor } from './QueryEditor';
import { PreviewSQLModal } from './PreviewSQLModal';
import { QuickOpenModal } from './QuickOpenModal';
import { DatabaseSwitcherModal } from './DatabaseSwitcherModal';
import { BackupRestoreModal } from './BackupRestoreModal';
import { AboutModal } from './AboutModal';
import { UserManagerModal } from './UserManagerModal';
import { TableDesignerModal } from './TableDesignerModal';
import { useTheme } from '../../context/ThemeContext';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import {
  Table,
  Terminal,
  Plus,
  X,
  Save,
  RotateCcw,
  RotateCw,
  LogOut,
  Command,
  Database,
  Check,
  AlertCircle,
  HardDriveDownload,
  Users,
  Sun,
  Moon,
  Info
} from 'lucide-react';

interface Props {
  session: domain.SessionInfo;
  colorTag: string;
  environment: string;
  onDisconnect: () => void;
  openConnections?: OpenConnectionItem[];
  activeSessionId?: string;
  onSelectSession?: (sessionId: string) => void;
  onCloseSession?: (sessionId: string) => void;
  onAddNewConnection?: () => void;
  onOpenDatabaseInNewTab?: (sessionId: string, newDb: string) => void;
  onUpdateSessionDatabase?: (sessionId: string, newDb: string) => void;
}

const COLOR_MAP: Record<string, string> = {
  red: 'bg-rose-500',
  green: 'bg-emerald-500',
  blue: 'bg-blue-500',
  yellow: 'bg-amber-500',
  purple: 'bg-purple-500',
};

export const Workspace: React.FC<Props> = ({
  session,
  colorTag,
  environment,
  onDisconnect,
  openConnections = [],
  activeSessionId,
  onSelectSession,
  onCloseSession,
  onAddNewConnection,
  onOpenDatabaseInNewTab,
  onUpdateSessionDatabase,
}) => {
  const [currentDatabase, setCurrentDatabase] = useState(session.database || '');
  const [currentSchema, setCurrentSchema] = useState(
    session.driver === 'postgres' ? (session.schema || 'public') : (session.database || '')
  );
  const [tabs, setTabs] = useState<WorkspaceTab[]>([
    {
      id: 'query_1',
      title: 'Query 1',
      type: 'query',
      schema: currentSchema,
      query: 'SELECT * FROM ',
    }
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('query_1');
  const [tabContextMenu, setTabContextMenu] = useState<{
    x: number;
    y: number;
    tabId: string;
  } | null>(null);

  // Close tab context menu on outside click or escape
  useEffect(() => {
    const handleClickOutside = () => setTabContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabContextMenu(null);
    };
    if (tabContextMenu) {
      window.addEventListener('click', handleClickOutside);
      window.addEventListener('contextmenu', handleClickOutside);
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('click', handleClickOutside);
        window.removeEventListener('contextmenu', handleClickOutside);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [tabContextMenu]);

  // Staged mutations map: key -> RowMutation
  const [stagedMutations, setStagedMutations] = useState<Map<string, domain.RowMutation>>(new Map());
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewStatements, setPreviewStatements] = useState<string[]>([]);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isQuickOpen, setIsQuickOpen] = useState(false);
  const [isDatabaseSwitcherOpen, setIsDatabaseSwitcherOpen] = useState(false);
  const [isBackupRestoreOpen, setIsBackupRestoreOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isUserManagerOpen, setIsUserManagerOpen] = useState(false);
  const [isNewTableOpen, setIsNewTableOpen] = useState(false);
  const [designTableTarget, setDesignTableTarget] = useState<string | null>(null);
  const [designTableStructure, setDesignTableStructure] = useState<domain.TableStructure | null>(null);
  const { theme, toggleTheme } = useTheme();
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleDesignTable = async (tbl: string) => {
    try {
      const struct = await SchemaHandler.GetTableStructure(session.sessionId, currentSchema, tbl);
      setDesignTableStructure(struct);
      setDesignTableTarget(tbl);
    } catch (err: any) {
      showToast(`Could not load table structure: ${err?.message || String(err)}`, 'error');
    }
  };

  const handleTableRenamed = (oldName: string, newName: string) => {
    setTabs(prev => prev.map(t => {
      if (t.type === 'table' && t.tableName === oldName) {
        const newId = `table_${t.schema}_${newName}`;
        if (activeTabId === t.id) {
          setActiveTabId(newId);
        }
        return {
          ...t,
          id: newId,
          title: newName,
          tableName: newName,
        };
      }
      return t;
    }));
    showToast(`Table "${oldName}" renamed to "${newName}"`);
  };

  const handleTableDropped = (tableName: string) => {
    setTabs(prev => {
      const remaining = prev.filter(t => !(t.type === 'table' && t.tableName === tableName));
      if (activeTab && activeTab.type === 'table' && activeTab.tableName === tableName) {
        setActiveTabId(remaining[0]?.id || '');
      }
      return remaining;
    });
    showToast(`Table "${tableName}" dropped`);
  };

  // Open table tab
  const handleOpenTable = (tableName: string, schema: string) => {
    const tabId = `table_${schema}_${tableName}`;
    const existing = tabs.find(t => t.id === tabId);
    if (!existing) {
      setTabs(prev => [
        ...prev,
        {
          id: tabId,
          title: tableName,
          type: 'table',
          schema,
          tableName,
        }
      ]);
    }
    setActiveTabId(tabId);
  };

  // Open table with foreign key initial filter (TablePlus style navigation)
  const handleOpenTableWithFilter = (
    tableName: string,
    schema: string,
    foreignColumn: string,
    foreignValue: any
  ) => {
    const tabSchema = schema || currentSchema;
    const tabId = `table_${tabSchema}_${tableName}`;
    const initialFilter = new domain.FilterCondition({
      column: foreignColumn,
      operator: '=',
      value: String(foreignValue),
    });

    setTabs(prev => {
      const existingIndex = prev.findIndex(t => t.id === tabId);
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          initialFilter,
        };
        return updated;
      }
      return [
        ...prev,
        {
          id: tabId,
          title: tableName,
          type: 'table',
          schema: tabSchema,
          tableName,
          initialFilter,
        }
      ];
    });
    setActiveTabId(tabId);
    showToast(`Jumped to ${tableName} (${foreignColumn} = ${foreignValue})`);
  };

  // Open new query tab - isolated query initialized with default SELECT * FROM
  const handleNewQueryTab = () => {
    const id = `query_${Date.now()}`;
    const num = tabs.filter(t => t.type === 'query').length + 1;
    setTabs(prev => [
      ...prev,
      {
        id,
        title: `Query ${num}`,
        type: 'query',
        schema: currentSchema,
        query: 'SELECT * FROM ',
      }
    ]);
    setActiveTabId(id);
  };

  // Persist query edits to tab
  const handleUpdateTabQuery = (tabId: string, query: string) => {
    setTabs(prev =>
      prev.map(t => (t.id === tabId ? { ...t, query } : t))
    );
  };

  // Persist query results and active result tab index
  const handleUpdateTabResults = (tabId: string, results: domain.QueryResult[], activeResultTab?: number) => {
    setTabs(prev =>
      prev.map(t => (t.id === tabId ? { ...t, results, activeResultTab: activeResultTab ?? t.activeResultTab } : t))
    );
  };

  // Close specific tab
  const handleCloseTab = (tabId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTabs(prev => {
      const remaining = prev.filter(t => t.id !== tabId);
      if (activeTabId === tabId) {
        if (remaining.length > 0) {
          const idx = prev.findIndex(t => t.id === tabId);
          const nextTab = remaining[Math.min(idx, remaining.length - 1)];
          setActiveTabId(nextTab.id);
        } else {
          setActiveTabId('');
        }
      }
      return remaining;
    });
    setTabContextMenu(null);
  };

  // Close all other tabs
  const handleCloseOtherTabs = (tabId: string) => {
    setTabs(prev => prev.filter(t => t.id === tabId));
    setActiveTabId(tabId);
    setTabContextMenu(null);
  };

  // Close tabs to the right
  const handleCloseTabsToRight = (tabId: string) => {
    setTabs(prev => {
      const idx = prev.findIndex(t => t.id === tabId);
      if (idx === -1) return prev;
      const remaining = prev.slice(0, idx + 1);
      if (!remaining.some(t => t.id === activeTabId)) {
        setActiveTabId(tabId);
      }
      return remaining;
    });
    setTabContextMenu(null);
  };

  // Close all tabs
  const handleCloseAllTabs = () => {
    setTabs([]);
    setActiveTabId('');
    setTabContextMenu(null);
  };

  // Stage changes from grid (scoped by schema + table + primaryKeys)
  const handleStageChange = (mutations: domain.RowMutation[]) => {
    setStagedMutations(prev => {
      const copy = new Map(prev);
      mutations.forEach(m => {
        const key = `${m.schema || ''}::${m.table}::${JSON.stringify(m.primaryKeys)}`;
        if (m.type === 'clean') {
          copy.delete(key);
        } else {
          copy.set(key, m);
        }
      });
      return copy;
    });
  };

  // Clear staged mutations for a single table (used by Cancel in DataGrid)
  const handleClearTableStaging = (tableSchema: string, tableName: string) => {
    setStagedMutations(prev => {
      const copy = new Map(prev);
      copy.forEach((m, key) => {
        if ((m.schema || '') === (tableSchema || '') && m.table === tableName) {
          copy.delete(key);
        }
      });
      return copy;
    });
    showToast(`Pending changes discarded for ${tableName}`);
  };

  // Trigger Preview SQL modal
  const handleOpenPreview = async () => {
    if (stagedMutations.size === 0) return;
    try {
      const mutList = Array.from(stagedMutations.values());
      const statements = await MutationHandler.PreviewSQL(session.sessionId, mutList);
      setPreviewStatements(statements || []);
      setIsPreviewOpen(true);
    } catch (err: any) {
      showToast('Failed to generate SQL preview: ' + (err?.message || String(err)), 'error');
    }
  };

  // Execute Commit to DB
  const handleCommit = async () => {
    if (stagedMutations.size === 0) return;
    setIsCommitting(true);
    try {
      const mutList = Array.from(stagedMutations.values());
      await MutationHandler.ApplyMutations(session.sessionId, mutList);
      setStagedMutations(new Map());
      setIsPreviewOpen(false);
      window.dispatchEvent(new CustomEvent('db:committed', { detail: session.sessionId }));
      showToast(`Successfully committed ${mutList.length} changes!`);
    } catch (err: any) {
      showToast('Commit failed: ' + (err?.message || String(err)), 'error');
    } finally {
      setIsCommitting(false);
    }
  };

  // Discard staged changes
  const handleDiscard = () => {
    setStagedMutations(new Map());
    showToast('Pending changes discarded');
  };

  // Switch active database
  const handleSelectDatabase = async (dbName: string) => {
    try {
      await ConnectionHandler.SelectDatabase(session.sessionId, dbName);
      session.database = dbName;
      setCurrentDatabase(dbName);
      if (session.driver === 'postgres') {
        setCurrentSchema('public');
      } else {
        session.schema = dbName;
        setCurrentSchema(dbName);
      }
      onUpdateSessionDatabase?.(session.sessionId, dbName);
      setIsDatabaseSwitcherOpen(false);
      showToast(`Switched database to ${dbName}`);
    } catch (err: any) {
      showToast('Failed to switch database: ' + (err?.message || String(err)), 'error');
    }
  };

  const [isReconnecting, setIsReconnecting] = useState(false);
  const handleReconnect = async () => {
    setIsReconnecting(true);
    try {
      const updated = await ConnectionHandler.ReconnectConnection(session.sessionId);
      if (updated) {
        if (updated.database) {
          setCurrentDatabase(updated.database);
        }
        showToast('Connection refreshed successfully');
        window.dispatchEvent(new CustomEvent('db:reconnected', { detail: session.sessionId }));
      }
    } catch (err: any) {
      showToast('Failed to reconnect: ' + (err?.message || String(err)), 'error');
    } finally {
      setIsReconnecting(false);
    }
  };

  const activeTab = tabs.find(t => t.id === activeTabId);

  // Global keyboard shortcuts: Cmd+K (Switch DB), Cmd+S (Commit), Cmd+P (Quick Open), Cmd+T (New Query), Cmd+R (Prevent full reload)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsDatabaseSwitcherOpen(prev => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        // Only handle table staged mutations commit if on table tab
        if (activeTab?.type === 'table' && stagedMutations.size > 0) {
          e.preventDefault();
          handleOpenPreview();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setIsQuickOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleNewQueryTab();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r') {
        // Prevent default browser/webview reload
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stagedMutations, activeTab]);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#131518] text-[#abb2bf] select-none font-sans overflow-hidden">
      
      {/* Top Workspace Bar */}
      <div className="h-10 border-b border-[#2c313a] bg-[#141619] flex items-center justify-between pl-28 pr-3 flex-shrink-0">
        
        {/* Left: Environment Badge & Connection Title */}
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-2">
            <span className={`w-3 h-3 rounded-full flex-shrink-0 ${COLOR_MAP[colorTag] || 'bg-gray-500'}`} />
            <span className="font-bold text-white text-xs truncate max-w-[140px]">
              {session.connectionName}
            </span>
            <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 rounded bg-[#282c34] text-gray-300">
              {environment || 'Local'}
            </span>
          </div>

          <div className="h-4 w-[1px] bg-[#2c313a]" />

          {/* Database Switcher (Cmd+K) */}
          <button
            onClick={() => setIsDatabaseSwitcherOpen(true)}
            className="px-2 py-1 bg-[#1e2227] hover:bg-[#282c34] border border-[#2c313a] rounded text-gray-300 hover:text-white flex items-center space-x-1.5 text-[11px] transition"
            title="Switch Database (Cmd/Ctrl + K)"
          >
            <Database className="w-3 h-3 text-blue-400" />
            <span className="truncate max-w-[100px]">{currentDatabase || session.database}</span>
            <span className="text-[9px] text-gray-500 font-mono">⌘K</span>
          </button>

          {/* Backup / Restore (Dump) */}
          <button
            onClick={() => setIsBackupRestoreOpen(true)}
            className="px-2 py-1 bg-white hover:bg-purple-50 border border-slate-300 text-purple-700 dark:bg-[#1e2227] dark:hover:bg-[#282c34] dark:border-[#2c313a] rounded dark:text-purple-300 hover:text-purple-900 dark:hover:text-white flex items-center space-x-1.5 text-[11px] transition shadow-sm"
            title="Database Backup & Restore (Dump)"
          >
            <HardDriveDownload className="w-3 h-3 text-purple-600 dark:text-purple-400" />
            <span>Dump / Restore</span>
          </button>

          {/* Quick Open button */}
          <button
            onClick={() => setIsQuickOpen(true)}
            className="px-2 py-1 bg-[#1e2227] hover:bg-[#282c34] border border-[#2c313a] rounded text-gray-300 hover:text-white flex items-center space-x-1.5 text-[11px] transition"
            title="Quick Open Table (Cmd/Ctrl + P)"
          >
            <Command className="w-3 h-3 text-gray-400" />
            <span>Open (Cmd+P)</span>
          </button>
        </div>

        {/* Center: Tabs Bar */}
        <div 
          className="flex-1 flex items-center overflow-x-auto px-3 space-x-1 h-full scrollbar-none"
          onContextMenu={e => {
            e.preventDefault();
            setTabContextMenu({ x: e.clientX, y: e.clientY, tabId: '' });
          }}
        >
          {tabs.map(tab => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                onContextMenu={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setTabContextMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
                }}
                className={`group h-8 px-3 rounded-t-lg flex items-center space-x-2 cursor-pointer border-t-2 text-xs transition ${
                  isActive
                    ? 'border-blue-500 bg-[#181b1f] text-white font-medium'
                    : 'border-transparent text-gray-400 hover:text-gray-200 hover:bg-[#1a1d22]'
                }`}
              >
                {tab.type === 'query' ? (
                  <Terminal className="w-3.5 h-3.5 text-blue-400" />
                ) : (
                  <Table className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span className="truncate max-w-[120px]">{tab.title}</span>
                <button
                  onClick={e => handleCloseTab(tab.id, e)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[#282c34] text-gray-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <button
            onClick={handleNewQueryTab}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-[#282c34] transition"
            title="New SQL Query Tab (Cmd+T)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Toolbar Actions */}
        <div className="flex items-center space-x-1.5">
          <button
            onClick={() => setIsUserManagerOpen(true)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-purple-400 hover:bg-[#282c34] transition"
            title="Database Users & Privileges"
          >
            <Users className="w-4 h-4" />
          </button>

          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg text-gray-400 hover:text-amber-400 hover:bg-[#282c34] transition"
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            onClick={handleReconnect}
            disabled={isReconnecting}
            className="p-1.5 rounded-lg text-gray-400 hover:text-emerald-400 hover:bg-[#282c34] transition disabled:opacity-50"
            title="Reconnect / Refresh Connection"
          >
            <RotateCw className={`w-4 h-4 ${isReconnecting ? 'animate-spin text-emerald-400' : ''}`} />
          </button>

          <button
            onClick={() => setIsAboutOpen(true)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-blue-400 hover:bg-[#282c34] transition"
            title="About GoDBPlus PRO"
          >
            <Info className="w-4 h-4" />
          </button>

          <div className="h-4 w-[1px] bg-[#2c313a] mx-0.5" />

          <button
            onClick={onDisconnect}
            className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-[#282c34] transition"
            title="Disconnect & Close Workspace"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

      </div>

      {/* Main Workspace Body (Sidebar + Content View) */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* Left Sidebar Explorer */}
        <Sidebar
          session={session}
          currentDatabase={currentDatabase}
          currentSchema={currentSchema}
          onSelectSchema={setCurrentSchema}
          onOpenDatabaseSwitcher={() => setIsDatabaseSwitcherOpen(true)}
          onOpenTable={handleOpenTable}
          openConnections={openConnections}
          onSelectSession={onSelectSession}
          onCloseSession={onCloseSession}
          onAddNewConnection={onAddNewConnection}
          onCreateTable={() => setIsNewTableOpen(true)}
          onDesignTable={handleDesignTable}
          onTableRenamed={handleTableRenamed}
          onTableDropped={handleTableDropped}
        />

        {/* Active Tab View */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {activeTab ? (
            activeTab.type === 'query' ? (
              <QueryEditor
                key={activeTab.id}
                tabId={activeTab.id}
                session={session}
                schema={activeTab.schema || currentSchema}
                initialQuery={activeTab.query ?? 'SELECT * FROM '}
                initialResults={activeTab.results || []}
                initialActiveResultTab={activeTab.activeResultTab || 0}
                onQueryChange={val => handleUpdateTabQuery(activeTab.id, val)}
                onResultsChange={(res, activeIdx) => handleUpdateTabResults(activeTab.id, res, activeIdx)}
                onNavigateToForeignKey={handleOpenTableWithFilter}
              />
            ) : (
              <DataGrid
                key={`${activeTab.id}_${activeTab.initialFilter ? `${activeTab.initialFilter.column}_${activeTab.initialFilter.value}` : 'all'}`}
                session={session}
                schema={activeTab.schema}
                tableName={activeTab.tableName!}
                stagedRows={stagedMutations}
                initialFilter={activeTab.initialFilter}
                onStageChange={handleStageChange}
                onClearTableStaging={() => handleClearTableStaging(activeTab.schema, activeTab.tableName!)}
                onCommit={handleOpenPreview}
                onDiscard={handleDiscard}
                onTableRenamed={handleTableRenamed}
                onTableDropped={handleTableDropped}
                onNavigateToForeignKey={handleOpenTableWithFilter}
              />
            )
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-500 text-xs">
              <Table className="w-10 h-10 text-[#2c313a] mb-2" />
              <span>No tabs open. Select a table from sidebar or click below.</span>
              <button
                onClick={handleNewQueryTab}
                className="mt-3 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded font-medium flex items-center space-x-1.5 text-xs transition shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Query Tab (Cmd+T)</span>
              </button>
            </div>
          )}
        </div>

      </div>

      {/* Tab Context Menu */}
      {tabContextMenu && (
        <div
          className="fixed z-50 bg-[#1e2227] border border-[#2c313a] rounded-lg shadow-2xl py-1 text-xs text-gray-200 min-w-[170px]"
          style={{ top: tabContextMenu.y + 4, left: tabContextMenu.x }}
          onClick={e => e.stopPropagation()}
        >
          {tabContextMenu.tabId && (
            <>
              <button
                onClick={() => handleCloseTab(tabContextMenu.tabId)}
                className="w-full text-left px-3 py-1.5 hover:bg-[#282c34] flex items-center space-x-2 text-rose-300 hover:text-rose-200"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close Tab</span>
              </button>
              <button
                onClick={() => handleCloseOtherTabs(tabContextMenu.tabId)}
                className="w-full text-left px-3 py-1.5 hover:bg-[#282c34] flex items-center space-x-2"
              >
                <X className="w-3.5 h-3.5 opacity-50" />
                <span>Close Others</span>
              </button>
              <button
                onClick={() => handleCloseTabsToRight(tabContextMenu.tabId)}
                className="w-full text-left px-3 py-1.5 hover:bg-[#282c34] flex items-center space-x-2"
              >
                <X className="w-3.5 h-3.5 opacity-50" />
                <span>Close Tabs to Right</span>
              </button>
              <div className="h-[1px] bg-[#2c313a] my-1" />
            </>
          )}
          <button
            onClick={handleCloseAllTabs}
            className="w-full text-left px-3 py-1.5 hover:bg-rose-950/40 text-rose-400 hover:text-rose-300 flex items-center space-x-2"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close All Tabs</span>
          </button>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border shadow-xl flex items-center space-x-2 text-xs font-mono transition-all transform animate-in ${
          toastMessage.type === 'success'
            ? 'bg-emerald-950/90 border-emerald-800 text-emerald-200'
            : 'bg-rose-950/90 border-rose-800 text-rose-200'
        }`}>
          {toastMessage.type === 'success' ? (
            <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Modals */}
      <PreviewSQLModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        onCommit={handleCommit}
        statements={previewStatements}
        isCommitting={isCommitting}
      />

      <QuickOpenModal
        isOpen={isQuickOpen}
        onClose={() => setIsQuickOpen(false)}
        session={session}
        currentSchema={currentSchema}
        onSelectTable={handleOpenTable}
      />

      <DatabaseSwitcherModal
        isOpen={isDatabaseSwitcherOpen}
        onClose={() => setIsDatabaseSwitcherOpen(false)}
        session={session}
        currentDatabase={currentDatabase || session.database}
        onSelectDatabase={handleSelectDatabase}
        onOpenInNewTab={(newDb) => onOpenDatabaseInNewTab?.(session.sessionId, newDb)}
        onDatabaseDropped={(droppedDb, fallbackDb) => {
          if (fallbackDb) {
            session.database = fallbackDb;
            setCurrentDatabase(fallbackDb);
            if (session.driver === 'postgres') {
              setCurrentSchema('public');
            } else {
              session.schema = fallbackDb;
              setCurrentSchema(fallbackDb);
            }
            onUpdateSessionDatabase?.(session.sessionId, fallbackDb);
          }
          if (session.driver !== 'postgres') {
            setTabs(prev => prev.filter(t => !(t.type === 'table' && t.schema === droppedDb)));
          } else if (fallbackDb) {
            setTabs(prev => prev.filter(t => t.type !== 'table'));
          }
          window.dispatchEvent(new CustomEvent('db:reconnected', { detail: session.sessionId }));
          showToast(`Database "${droppedDb}" dropped`);
        }}
      />

      <BackupRestoreModal
        isOpen={isBackupRestoreOpen}
        onClose={() => setIsBackupRestoreOpen(false)}
        session={session}
      />

      <AboutModal
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
      />

      <UserManagerModal
        isOpen={isUserManagerOpen}
        onClose={() => setIsUserManagerOpen(false)}
        session={session}
        currentDatabase={currentDatabase || session.database}
        currentSchema={currentSchema}
      />

      {isNewTableOpen && (
        <TableDesignerModal
          isOpen={isNewTableOpen}
          onClose={() => setIsNewTableOpen(false)}
          session={session}
          schema={currentSchema}
          mode="create"
          onSuccess={(tableName) => {
            showToast(`Table "${tableName}" created successfully!`);
            handleOpenTable(tableName, currentSchema);
          }}
        />
      )}

      {designTableTarget && (
        <TableDesignerModal
          isOpen={!!designTableTarget}
          onClose={() => {
            setDesignTableTarget(null);
            setDesignTableStructure(null);
          }}
          session={session}
          schema={currentSchema}
          mode="alter"
          initialTable={designTableTarget}
          existingStructure={designTableStructure}
          onSuccess={(tableName) => {
            showToast(`Table "${tableName}" structure updated!`);
          }}
        />
      )}

    </div>
  );
};
