import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { Table, Eye, Search, ChevronDown, RefreshCw, Layers, Database, Plus, X, Edit2, Trash2, Sliders } from 'lucide-react';
import { RenameTableModal, DropTableModal } from './TableActionModals';
import { CreateDatabaseModal } from './CreateDatabaseModal';
import { Select } from '../common/Select';

export interface OpenConnectionItem {
  session: domain.SessionInfo;
  config: domain.ConnectionConfig;
}

const COLOR_MAP: Record<string, string> = {
  red: 'bg-rose-500',
  green: 'bg-emerald-500',
  blue: 'bg-blue-500',
  yellow: 'bg-amber-500',
  purple: 'bg-purple-500',
};

interface Props {
  session: domain.SessionInfo;
  onOpenTable: (tableName: string, schema: string) => void;
  currentDatabase: string;
  currentSchema: string;
  onSelectSchema: (schema: string) => void;
  onOpenDatabaseSwitcher: () => void;
  openConnections?: OpenConnectionItem[];
  onSelectSession?: (sessionId: string) => void;
  onCloseSession?: (sessionId: string) => void;
  onAddNewConnection?: () => void;
  onCreateTable?: () => void;
  onDesignTable?: (tableName: string) => void;
  onTableRenamed?: (oldName: string, newName: string) => void;
  onTableDropped?: (tableName: string) => void;
}

export const Sidebar: React.FC<Props> = ({
  session,
  onOpenTable,
  currentDatabase,
  currentSchema,
  onSelectSchema,
  onOpenDatabaseSwitcher,
  openConnections = [],
  onSelectSession,
  onCloseSession,
  onAddNewConnection,
  onCreateTable,
  onDesignTable,
  onTableRenamed,
  onTableDropped,
}) => {
  const [tables, setTables] = useState<domain.TableInfo[]>([]);
  const [databases, setDatabases] = useState<string[]>([]);
  const [schemas, setSchemas] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [tableContextMenu, setTableContextMenu] = useState<{ x: number; y: number; tableName: string } | null>(null);
  const [renameTableTarget, setRenameTableTarget] = useState<string | null>(null);
  const [dropTableTarget, setDropTableTarget] = useState<string | null>(null);
  const [isCreateDbOpen, setIsCreateDbOpen] = useState(false);

  // Close context menu on window click or escape
  useEffect(() => {
    const handleClose = () => setTableContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTableContextMenu(null);
    };
    if (tableContextMenu) {
      window.addEventListener('click', handleClose);
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('click', handleClose);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [tableContextMenu]);

  const isPG = session.driver === 'postgres';

  const loadSchemasAndTables = async () => {
    setIsLoading(true);
    try {
      if (isPG) {
        const schemaList = await SchemaHandler.GetSchemas(session.sessionId, currentDatabase || session.database);
        setSchemas(schemaList || ['public']);
        const tableList = await SchemaHandler.GetTables(session.sessionId, currentSchema || 'public');
        setTables(tableList || []);
      } else {
        // MySQL: load databases and tables for current database
        const dbList = await SchemaHandler.GetDatabases(session.sessionId);
        setDatabases(dbList || []);
        const activeDB = currentDatabase || currentSchema || session.database;
        const tableList = await SchemaHandler.GetTables(session.sessionId, activeDB);
        setTables(tableList || []);
      }
    } catch (err) {
      console.error('Failed to load tables in sidebar:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSchemasAndTables();
  }, [session.sessionId, session.database, currentDatabase, currentSchema]);

  useEffect(() => {
    const handleReconnected = (e: any) => {
      if (!e.detail || e.detail === session.sessionId) {
        loadSchemasAndTables();
      }
    };
    window.addEventListener('db:reconnected', handleReconnected);
    return () => window.removeEventListener('db:reconnected', handleReconnected);
  }, [session.sessionId]);

  const handleMySQLDatabaseChange = async (newDB: string) => {
    try {
      await ConnectionHandler.SelectDatabase(session.sessionId, newDB);
      onSelectSchema(newDB);
    } catch (err) {
      console.error('Failed to switch database:', err);
    }
  };

  const filteredTables = tables.filter(t => 
    t.name.toLowerCase().includes(search.toLowerCase())
  );

  const baseTables = filteredTables.filter(t => t.type === 'BASE TABLE' || !t.type);
  const views = filteredTables.filter(t => t.type === 'VIEW' || t.type === 'MATERIALIZED VIEW');

  return (
    <div className="w-64 border-r border-[#2c313a] bg-[#181b1f] flex flex-col h-full select-none text-xs">
      
      {/* Multi-Database Open Connections Section */}
      {openConnections && openConnections.length > 0 && (
        <div className="border-b border-[#2c313a] bg-[#141619] p-2.5">
          <div className="flex items-center justify-between text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-2 px-1">
            <div className="flex items-center space-x-1.5">
              <Database className="w-3 h-3 text-blue-400" />
              <span>Connections</span>
              <span className="text-[9px] px-1.5 py-0.2 bg-slate-200 text-slate-700 dark:bg-[#282c34] dark:text-gray-300 rounded-full font-mono font-semibold">
                {openConnections.length}
              </span>
            </div>
            {onAddNewConnection && (
              <button
                onClick={onAddNewConnection}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#282c34] text-blue-500 dark:text-blue-400 transition"
                title="Connect to Another Database"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5 scrollbar-thin">
            {openConnections.map(conn => {
              const isCurrent = conn.session.sessionId === session.sessionId;
              const colorBg = COLOR_MAP[conn.config.colorTag] || 'bg-gray-500';

              return (
                <div
                  key={conn.session.sessionId}
                  onClick={() => onSelectSession?.(conn.session.sessionId)}
                  className={`flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer transition text-xs group ${
                    isCurrent
                      ? 'bg-blue-50 border border-blue-300 text-blue-900 font-semibold shadow-sm dark:bg-[#20252d] dark:border-blue-500/40 dark:text-white'
                      : 'hover:bg-slate-100 text-slate-600 hover:text-slate-900 dark:hover:bg-[#1a1d22] dark:text-gray-400 dark:hover:text-gray-200 border border-transparent'
                  }`}
                >
                  <div className="flex items-center space-x-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${colorBg}`} />
                    <div className="truncate min-w-0">
                      <div className="truncate text-xs font-medium leading-tight">
                        {conn.session.connectionName}
                      </div>
                      <div className={`text-[10px] truncate font-mono ${
                        isCurrent ? 'text-blue-700/80 dark:text-gray-400' : 'text-slate-500 dark:text-gray-500'
                      }`}>
                        {conn.session.driver} • {conn.session.database}
                      </div>
                    </div>
                  </div>

                  {openConnections.length > 1 && onCloseSession && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseSession(conn.session.sessionId);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-gray-500 hover:text-rose-400 hover:bg-slate-200 dark:hover:bg-[#282c34] transition ml-1"
                      title="Close Connection"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Schema / Database Selector */}
      <div className="p-3 border-b border-[#2c313a] bg-[#141619] space-y-2">
        {/* Database Switcher Button & New DB */}
        <div className="flex items-center space-x-1.5">
          <div 
            onClick={onOpenDatabaseSwitcher}
            className="flex-1 min-w-0 flex items-center justify-between p-2 rounded-lg bg-white border border-slate-300 hover:border-blue-500/50 dark:bg-[#181b1f] dark:border-[#2c313a] cursor-pointer transition group"
            title="Switch Database (Cmd+K)"
          >
            <div className="flex items-center space-x-2 truncate min-w-0">
              <Database className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400 flex-shrink-0 group-hover:text-blue-600 dark:group-hover:text-blue-300" />
              <div className="flex flex-col truncate min-w-0">
                <span className="text-[9px] text-gray-500 uppercase font-mono">Active Database</span>
                <span className="text-xs font-semibold text-slate-800 dark:text-white truncate">{currentDatabase || session.database}</span>
              </div>
            </div>
            <span className="text-[10px] text-slate-600 font-mono bg-slate-100 dark:bg-[#20242b] dark:text-gray-400 px-1.5 py-0.5 rounded flex-shrink-0">⌘K</span>
          </div>

          <button
            onClick={() => setIsCreateDbOpen(true)}
            className="p-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 hover:border-blue-400 dark:bg-[#181b1f] dark:border-[#2c313a] dark:hover:bg-[#282c34] text-slate-700 dark:text-gray-300 hover:text-blue-600 transition flex-shrink-0 shadow-sm"
            title="Create New Database"
          >
            <Plus className="w-4 h-4 text-blue-500" />
          </button>
        </div>

        {/* PostgreSQL Schema Selector or MySQL DB refresh */}
        <div className="flex items-center justify-between pt-1">
          {isPG ? (
            <div className="flex items-center space-x-1.5 flex-1 min-w-0 mr-2">
              <Layers className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
              <span className="text-[10px] text-gray-500 uppercase font-mono">Schema:</span>
              <div className="flex-1 min-w-0">
                <Select
                  sizeVariant="sm"
                  value={currentSchema || 'public'}
                  onChange={e => onSelectSchema(e.target.value)}
                  options={schemas.map(s => ({ value: s, label: s }))}
                />
              </div>
            </div>
          ) : (
            <span className="text-[10px] text-gray-500 font-mono uppercase">Tables Explorer</span>
          )}

          <button
            onClick={loadSchemasAndTables}
            disabled={isLoading}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-[#282c34] transition flex-shrink-0"
            title="Refresh Tables"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Table Filter */}
      <div className="px-3 py-2 border-b border-[#2c313a]/50">
        <div className="relative">
          <Search className="w-3 h-3 absolute left-2.5 top-2 text-gray-500" />
          <input
            type="text"
            placeholder="Search tables..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-[#131518] border border-[#2c313a] rounded px-2.5 pl-7 py-1 text-[11px] text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Tables & Views List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        {/* Tables Section */}
        <div>
          <div className="px-2 py-1 text-[10px] font-semibold text-gray-500 uppercase tracking-wider flex items-center justify-between">
            <div className="flex items-center space-x-1.5">
              <span>Tables</span>
              <span className="text-[9px] font-mono">{baseTables.length}</span>
            </div>
            {onCreateTable && (
              <button
                onClick={onCreateTable}
                className="p-0.5 rounded hover:bg-[#282c34] text-blue-400 hover:text-blue-300 transition"
                title="Create New Table"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="space-y-0.5 mt-1">
            {baseTables.length === 0 ? (
              <div className="px-2 py-4 text-center text-gray-500 text-[11px]">
                {isLoading ? 'Loading tables...' : 'No tables in this database'}
              </div>
            ) : (
              baseTables.map(t => (
                <div
                  key={t.name}
                  onClick={() => onOpenTable(t.name, currentSchema || session.database)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setTableContextMenu({ x: e.clientX, y: e.clientY, tableName: t.name });
                  }}
                  className="px-2.5 py-1.5 rounded flex items-center justify-between text-gray-300 hover:text-white hover:bg-[#282c34] cursor-pointer transition group"
                >
                  <div className="flex items-center space-x-2 truncate">
                    <Table className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                    <span className="truncate">{t.name}</span>
                  </div>
                  {t.rowCount > 0 && (
                    <span className="text-[10px] text-gray-500 font-mono group-hover:text-gray-400">
                      {t.rowCount.toLocaleString()}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Views Section */}
        {views.length > 0 && (
          <div>
            <div className="px-2 py-1 text-[10px] font-semibold text-gray-500 uppercase tracking-wider flex items-center justify-between">
              <span>Views</span>
              <span className="text-[9px] font-mono">{views.length}</span>
            </div>
            <div className="space-y-0.5 mt-1">
              {views.map(v => (
                <div
                  key={v.name}
                  onClick={() => onOpenTable(v.name, currentSchema || session.database)}
                  className="px-2.5 py-1.5 rounded flex items-center justify-between text-gray-300 hover:text-white hover:bg-[#282c34] cursor-pointer transition"
                >
                  <div className="flex items-center space-x-2 truncate">
                    <Eye className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                    <span className="truncate">{v.name}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Table Context Menu */}
      {tableContextMenu && (
        <div
          className="fixed z-50 bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl py-1 text-xs text-gray-200 min-w-[170px]"
          style={{
            left: Math.min(tableContextMenu.x, window.innerWidth - 180),
            top: Math.min(tableContextMenu.y, window.innerHeight - 200)
          }}
          onClick={e => e.stopPropagation()}
        >
          <div className="px-3 py-1 text-[10px] font-mono text-gray-500 uppercase border-b border-[#2c313a]/50 truncate">
            {tableContextMenu.tableName}
          </div>
          <button
            onClick={() => {
              onOpenTable(tableContextMenu.tableName, currentSchema || session.database);
              setTableContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-gray-200 transition"
          >
            <Table className="w-3.5 h-3.5 text-blue-400" />
            <span>Open Table</span>
          </button>
          {onDesignTable && (
            <button
              onClick={() => {
                onDesignTable(tableContextMenu.tableName);
                setTableContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-gray-200 transition"
            >
              <Sliders className="w-3.5 h-3.5 text-purple-400" />
              <span>Design Table</span>
            </button>
          )}
          <div className="h-[1px] bg-[#2c313a] my-1" />
          <button
            onClick={() => {
              const tbl = tableContextMenu.tableName;
              setTableContextMenu(null);
              setRenameTableTarget(tbl);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-gray-200 transition"
          >
            <Edit2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Rename Table...</span>
          </button>
          <button
            onClick={() => {
              const tbl = tableContextMenu.tableName;
              setTableContextMenu(null);
              setDropTableTarget(tbl);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-rose-400 transition"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            <span>Drop Table...</span>
          </button>
        </div>
      )}

      {/* Rename Table Modal */}
      {renameTableTarget && (
        <RenameTableModal
          isOpen={!!renameTableTarget}
          onClose={() => setRenameTableTarget(null)}
          session={session}
          schema={currentSchema || session.database}
          currentTableName={renameTableTarget}
          onSuccess={(newName) => {
            loadSchemasAndTables();
            onTableRenamed?.(renameTableTarget, newName);
          }}
        />
      )}

      {/* Drop Table Modal */}
      {dropTableTarget && (
        <DropTableModal
          isOpen={!!dropTableTarget}
          onClose={() => setDropTableTarget(null)}
          session={session}
          schema={currentSchema || session.database}
          tableName={dropTableTarget}
          onSuccess={() => {
            loadSchemasAndTables();
            onTableDropped?.(dropTableTarget);
          }}
        />
      )}

      {/* Create Database Modal */}
      <CreateDatabaseModal
        isOpen={isCreateDbOpen}
        onClose={() => setIsCreateDbOpen(false)}
        session={session}
        onSuccess={(newDb) => {
          loadSchemasAndTables();
          onSelectSchema(newDb);
        }}
      />

    </div>
  );
};
