import React, { useState, useEffect, useRef, useMemo } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Filter,
  Plus,
  Trash2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Sidebar as SidebarIcon,
  X,
  Table as TableIcon,
  Columns as ColumnsIcon,
  Link2,
  ExternalLink
} from 'lucide-react';
import { RowInspector } from './RowInspector';
import { StructureView } from './StructureView';
import { CellContextMenu, ContextMenuPosition } from './CellContextMenu';
import { ExportDropdown } from './ExportDropdown';
import { ImportModal } from './ImportModal';
import { Select } from '../common/Select';
import { Save, RotateCcw, Upload } from 'lucide-react';
import { formatCellDisplay } from '../../utils/format';

interface Props {
  session: domain.SessionInfo;
  schema: string;
  tableName: string;
  stagedRows: Map<string, domain.RowMutation>;
  onStageChange: (mutations: domain.RowMutation[]) => void;
  onClearTableStaging: () => void;
  onCommit?: () => void;
  onDiscard?: () => void;
  onTableRenamed?: (oldName: string, newName: string) => void;
  onTableDropped?: (tableName: string) => void;
  initialFilter?: domain.FilterCondition;
  onNavigateToForeignKey?: (tableName: string, schema: string, foreignColumn: string, value: any) => void;
}

export const DataGrid: React.FC<Props> = ({
  session,
  schema,
  tableName,
  stagedRows,
  onStageChange,
  onClearTableStaging,
  onCommit,
  onDiscard,
  onTableRenamed,
  onTableDropped,
  initialFilter,
  onNavigateToForeignKey,
}) => {
  const [viewMode, setViewMode] = useState<'data' | 'structure'>('data');
  const [contextMenu, setContextMenu] = useState<ContextMenuPosition | null>(null);
  const [dataResponse, setDataResponse] = useState<domain.DataResponse | null>(null);
  const [tableStructure, setTableStructure] = useState<domain.TableStructure | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);

  // Filters & Sorting - initialize with initialFilter if provided
  const [filters, setFilters] = useState<domain.FilterCondition[]>(() => {
    return initialFilter && initialFilter.column ? [initialFilter] : [];
  });
  const [sorts, setSorts] = useState<domain.SortClause[]>([]);
  const [showFilterBar, setShowFilterBar] = useState<boolean>(() => {
    return Boolean(initialFilter && initialFilter.column);
  });
  const [newFilterCol, setNewFilterCol] = useState('');
  const [newFilterOp, setNewFilterOp] = useState('=');
  const [newFilterVal, setNewFilterVal] = useState('');

  // Row selection & editing
  const [selectedRowIndices, setSelectedRowIndices] = useState<Set<number>>(new Set());
  const [lastSelectedRowIndex, setLastSelectedRowIndex] = useState<number | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colName: string } | null>(null);
  const [cellEditValue, setCellEditValue] = useState<string>('');
  const [showInspector, setShowInspector] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Local additions
  const [localNewRows, setLocalNewRows] = useState<Record<string, any>[]>([]);

  // Primary key columns helper
  const primaryKeyCols = useMemo(() => {
    if (!tableStructure?.columns) return [];
    return tableStructure.columns.filter(c => c.isPrimaryKey).map(c => c.name);
  }, [tableStructure]);

  const colDefaultMap = useMemo(() => {
    const map = new Map<string, string>();
    if (tableStructure?.columns) {
      tableStructure.columns.forEach(c => {
        if (c.defaultValue) {
          map.set(c.name, c.defaultValue);
        } else if (c.extra) {
          map.set(c.name, c.extra);
        }
      });
    }
    return map;
  }, [tableStructure]);

  const colTypeMap = useMemo(() => {
    const map = new Map<string, string>();
    if (tableStructure?.columns) {
      tableStructure.columns.forEach(c => {
        map.set(c.name, c.formattedType || c.dataType);
      });
    }
    if (dataResponse?.columns) {
      dataResponse.columns.forEach(c => {
        if (!map.has(c.name) && c.databaseType) {
          map.set(c.name, c.databaseType);
        }
      });
    }
    return map;
  }, [tableStructure, dataResponse]);

  const fkMap = useMemo(() => {
    const map = new Map<string, domain.ForeignKeyInfo>();
    if (tableStructure?.foreignKeys) {
      tableStructure.foreignKeys.forEach(fk => {
        if (fk.columnName) {
          map.set(fk.columnName, fk);
        }
      });
    }
    return map;
  }, [tableStructure]);

  const loadData = async (activeFilters = filters) => {
    setIsLoading(true);
    try {
      if (!tableStructure) {
        const structure = await SchemaHandler.GetTableStructure(session.sessionId, schema, tableName);
        setTableStructure(structure);
      }

      const req = new domain.DataRequest({
        schema,
        table: tableName,
        page,
        pageSize,
        filters: activeFilters,
        sorts,
      });

      const res = await QueryHandler.GetTableData(session.sessionId, req);
      setDataResponse(res);
      if (res?.columns && res.columns.length > 0 && !newFilterCol) {
        setNewFilterCol(res.columns[0].name);
      }
    } catch (err) {
      console.error('Failed to load table data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Apply initialFilter only when initialFilter changes
  useEffect(() => {
    if (initialFilter && initialFilter.column) {
      setFilters([initialFilter]);
      setShowFilterBar(true);
    }
  }, [initialFilter]);

  // Single unified data loading effect
  useEffect(() => {
    loadData(filters);
  }, [session.sessionId, schema, tableName, page, pageSize, sorts]);

  // Rehydrate unsaved localNewRows when returning to a table tab
  useEffect(() => {
    const stagedInserts: Record<string, any>[] = [];
    stagedRows.forEach(m => {
      if (m.type === 'insert' && (m.schema || '') === (schema || '') && m.table === tableName && m.primaryKeys?._tempKey) {
        stagedInserts.push({ _tempKey: m.primaryKeys._tempKey, ...(m.values || {}) });
      }
    });
    if (stagedInserts.length > 0 && localNewRows.length === 0) {
      setLocalNewRows(stagedInserts);
    }
  }, [schema, tableName]);

  // Listen for commit events to clear new rows and refresh from database
  useEffect(() => {
    const handleCommitted = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (!customEvent.detail || customEvent.detail === session.sessionId) {
        setLocalNewRows([]);
        setSelectedRowIndices(new Set());
        setLastSelectedRowIndex(null);
        setEditingCell(null);
        loadData();
      }
    };
    window.addEventListener('db:committed', handleCommitted);
    return () => window.removeEventListener('db:committed', handleCommitted);
  }, [session.sessionId, schema, tableName, page, pageSize, filters, sorts]);


  const columns = useMemo(() => {
    return dataResponse?.columns?.map(c => c.name) || [];
  }, [dataResponse]);

  const allRows = useMemo(() => {
    const fetched = dataResponse?.rows || [];
    return [...localNewRows, ...fetched];
  }, [localNewRows, dataResponse]);

  const getRowPrimaryKeys = (row: Record<string, any>): Record<string, any> => {
    const pks: Record<string, any> = {};
    if (primaryKeyCols.length > 0) {
      primaryKeyCols.forEach(pk => {
        pks[pk] = row[pk];
      });
    } else {
      columns.forEach(col => {
        pks[col] = row[col];
      });
    }
    return pks;
  };

  const tableStagedCount = useMemo(() => {
    let count = 0;
    stagedRows.forEach(m => {
      if ((m.schema || '') === (schema || '') && m.table === tableName) {
        count++;
      }
    });
    return count;
  }, [stagedRows, schema, tableName]);

  const getRowKey = (row: Record<string, any>, _idx: number) => {
    if (row._tempKey) {
      return `${schema || ''}::${tableName}::${JSON.stringify({ _tempKey: row._tempKey })}`;
    }
    const pks = getRowPrimaryKeys(row);
    return `${schema || ''}::${tableName}::${JSON.stringify(pks)}`;
  };

  const findStagedMutation = (row: Record<string, any>, idx: number): domain.RowMutation | undefined => {
    const key = getRowKey(row, idx);
    let staged = stagedRows.get(key);
    if (!staged && !row._tempKey) {
      const pks = getRowPrimaryKeys(row);
      const pkKeys = Object.keys(pks);
      if (pkKeys.length > 0) {
        for (const mutation of stagedRows.values()) {
          if ((mutation.schema || '') === (schema || '') && mutation.table === tableName && mutation.primaryKeys) {
            const matches = pkKeys.every(k => {
              const mv = mutation.primaryKeys[k];
              const rv = pks[k];
              if (mv === null || mv === undefined || rv === null || rv === undefined) {
                return mv === rv;
              }
              return String(mv) === String(rv);
            });
            if (matches) {
              staged = mutation;
              break;
            }
          }
        }
      }
    }
    return staged;
  };

  const getDisplayCellValue = (row: Record<string, any>, colName: string, rowIdx: number) => {
    const staged = findStagedMutation(row, rowIdx);
    if (staged?.values && Object.prototype.hasOwnProperty.call(staged.values, colName)) {
      return staged.values[colName];
    }
    return row[colName];
  };

  const getRowState = (row: Record<string, any>, idx: number): 'clean' | 'update' | 'insert' | 'delete' => {
    const staged = findStagedMutation(row, idx);
    if (staged) {
      return staged.type as any;
    }
    return 'clean';
  };

  const handleStartCellEdit = (rowIdx: number, colName: string, currentVal: any) => {
    setEditingCell({ rowIdx, colName });
    const strVal = currentVal === null || currentVal === undefined
      ? ''
      : typeof currentVal === 'object'
        ? JSON.stringify(currentVal)
        : String(currentVal);
    setCellEditValue(strVal);
  };

  const stageCellMutation = (rowIdx: number, colName: string, nextValue: any, isFromTextInput: boolean) => {
    const row = allRows[rowIdx];
    if (!row) return;

    const dbOriginalVal = row[colName];
    const existingMutation = findStagedMutation(row, rowIdx);

    if (row._tempKey) {
      if (isFromTextInput && dbOriginalVal === undefined && nextValue === '') {
        return;
      }
      const newValues = {
        ...(existingMutation?.values || {}),
        [colName]: nextValue,
      };
      delete newValues._tempKey;
      const updatedMutation = new domain.RowMutation({
        type: 'insert',
        table: tableName,
        schema,
        primaryKeyColumns: primaryKeyCols,
        primaryKeys: { _tempKey: row._tempKey },
        values: newValues,
      });
      setLocalNewRows(prev => prev.map(r => r._tempKey === row._tempKey ? { ...r, [colName]: nextValue } : r));
      onStageChange([updatedMutation]);
      return;
    }

    const matchesOriginal = isFromTextInput
      ? String(dbOriginalVal ?? '') === nextValue
      : dbOriginalVal === nextValue;

    if (existingMutation) {
      const newValues = { ...(existingMutation.values || {}) };
      delete newValues._tempKey;
      if (matchesOriginal) {
        delete newValues[colName];
      } else {
        newValues[colName] = nextValue;
      }

      if (Object.keys(newValues).length === 0) {
        onStageChange([new domain.RowMutation({
          type: 'clean',
          table: tableName,
          schema,
          primaryKeyColumns: primaryKeyCols,
          primaryKeys: getRowPrimaryKeys(row),
        })]);
        return;
      }

      onStageChange([new domain.RowMutation({
        ...existingMutation,
        type: 'update',
        values: newValues,
      })]);
      return;
    }

    if (matchesOriginal) return;

    onStageChange([new domain.RowMutation({
      type: 'update',
      table: tableName,
      schema,
      primaryKeyColumns: primaryKeyCols,
      primaryKeys: getRowPrimaryKeys(row),
      originalValues: { ...row },
      values: {
        [colName]: nextValue,
      },
    })]);
  };

  const handleSaveCellEdit = () => {
    if (!editingCell) return;
    const { rowIdx, colName } = editingCell;
    stageCellMutation(rowIdx, colName, cellEditValue, true);
    setEditingCell(null);
  };

  const handleAddRow = () => {
    const tempKey = `new_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const newRow: Record<string, any> = { _tempKey: tempKey };

    const mutation = new domain.RowMutation({
      type: 'insert',
      table: tableName,
      schema,
      primaryKeyColumns: primaryKeyCols,
      primaryKeys: { _tempKey: tempKey },
      values: {},
    });

    setLocalNewRows(prev => [newRow, ...prev]);
    onStageChange([mutation]);
  };

  const handleRowSelect = (rowIdx: number, e: React.MouseEvent) => {
    if (e.shiftKey && lastSelectedRowIndex !== null) {
      const start = Math.min(lastSelectedRowIndex, rowIdx);
      const end = Math.max(lastSelectedRowIndex, rowIdx);
      const next = new Set(e.metaKey || e.ctrlKey ? selectedRowIndices : []);
      for (let i = start; i <= end; i++) {
        next.add(i);
      }
      setSelectedRowIndices(next);
      setLastSelectedRowIndex(rowIdx);
      return;
    }

    if (e.metaKey || e.ctrlKey) {
      setSelectedRowIndices(prev => {
        const next = new Set(prev);
        if (next.has(rowIdx)) {
          next.delete(rowIdx);
        } else {
          next.add(rowIdx);
        }
        return next;
      });
      setLastSelectedRowIndex(rowIdx);
      return;
    }

    setSelectedRowIndices(new Set([rowIdx]));
    setLastSelectedRowIndex(rowIdx);
  };

  const handleToggleRowCheckbox = (rowIdx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedRowIndices(prev => {
      const next = new Set(prev);
      if (next.has(rowIdx)) {
        next.delete(rowIdx);
      } else {
        next.add(rowIdx);
      }
      return next;
    });
    setLastSelectedRowIndex(rowIdx);
  };

  const handleToggleSelectAllRows = () => {
    if (allRows.length === 0) return;
    if (selectedRowIndices.size === allRows.length) {
      setSelectedRowIndices(new Set());
    } else {
      const all = new Set<number>();
      for (let i = 0; i < allRows.length; i++) all.add(i);
      setSelectedRowIndices(all);
    }
  };

  const handleDeleteSelectedRows = () => {
    if (selectedRowIndices.size === 0) return;

    const indices = Array.from(selectedRowIndices);
    const tempKeysToRemove = new Set<string>();
    const mutationsToStage: domain.RowMutation[] = [];

    const existingRowsToProcess: Array<{ row: Record<string, any>; idx: number; existing?: domain.RowMutation }> = [];

    indices.forEach(idx => {
      const row = allRows[idx];
      if (!row) return;

      if (row._tempKey) {
        tempKeysToRemove.add(row._tempKey);
        mutationsToStage.push(new domain.RowMutation({
          type: 'clean',
          table: tableName,
          schema,
          primaryKeyColumns: primaryKeyCols,
          primaryKeys: { _tempKey: row._tempKey },
        }));
        return;
      }

      const rowKey = getRowKey(row, idx);
      let existing = stagedRows.get(rowKey);
      if (!existing) {
        const pks = getRowPrimaryKeys(row);
        const pkKeys = Object.keys(pks);
        if (pkKeys.length > 0) {
          for (const mutation of stagedRows.values()) {
            if (mutation.table === tableName && mutation.primaryKeys) {
              const matches = pkKeys.every(k => String(mutation.primaryKeys[k] ?? '') === String(pks[k] ?? ''));
              if (matches) {
                existing = mutation;
                break;
              }
            }
          }
        }
      }
      existingRowsToProcess.push({ row, idx, existing });
    });

    if (tempKeysToRemove.size > 0) {
      setLocalNewRows(prev => prev.filter(r => !tempKeysToRemove.has(r._tempKey)));
      setSelectedRowIndices(new Set());
      setLastSelectedRowIndex(null);
    }

    const allExistingAlreadyDeleted =
      existingRowsToProcess.length > 0 &&
      existingRowsToProcess.every(item => item.existing?.type === 'delete');

    existingRowsToProcess.forEach(({ row, existing }) => {
      if (allExistingAlreadyDeleted && existing?.type === 'delete') {
        mutationsToStage.push(new domain.RowMutation({
          type: 'clean',
          table: tableName,
          schema,
          primaryKeyColumns: primaryKeyCols,
          primaryKeys: getRowPrimaryKeys(row),
        }));
      } else if (!existing || existing.type !== 'delete') {
        mutationsToStage.push(new domain.RowMutation({
          type: 'delete',
          table: tableName,
          schema,
          primaryKeyColumns: primaryKeyCols,
          primaryKeys: getRowPrimaryKeys(row),
          originalValues: { ...row },
        }));
      }
    });

    if (mutationsToStage.length > 0) {
      onStageChange(mutationsToStage);
    }
  };

  const handleCancelChanges = () => {
    setLocalNewRows([]);
    setSelectedRowIndices(new Set());
    setLastSelectedRowIndex(null);
    setEditingCell(null);
    if (onClearTableStaging) {
      onClearTableStaging();
    } else {
      onDiscard?.();
    }
    loadData();
  };

  // Keyboard shortcuts: Cmd+R (refresh), Cmd+S (commit), Delete/Backspace (mark row for deletion)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      );

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        loadData();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (tableStagedCount > 0 || localNewRows.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          onCommit?.();
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isInputFocused && !editingCell) {
        if (selectedRowIndices.size > 0) {
          e.preventDefault();
          handleDeleteSelectedRows();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [session.sessionId, schema, tableName, page, pageSize, filters, sorts, selectedRowIndices, stagedRows, editingCell, localNewRows, onCommit, allRows, primaryKeyCols]);

  const handleSortToggle = (col: string) => {
    setSorts(prev => {
      const existing = prev.find(s => s.column === col);
      if (!existing) {
        return [{ column: col, direction: 'ASC' }];
      }
      if (existing.direction === 'ASC') {
        return [{ column: col, direction: 'DESC' }];
      }
      return [];
    });
  };

  const handleAddFilter = () => {
    if (!newFilterCol) return;
    setFilters(prev => [
      ...prev,
      new domain.FilterCondition({
        column: newFilterCol,
        operator: newFilterOp,
        value: newFilterVal,
      }),
    ]);
    setNewFilterVal('');
  };

  const handleRemoveFilter = (idx: number) => {
    const updated = filters.filter((_, i) => i !== idx);
    setFilters(updated);
    loadData(updated);
  };

  // Virtualizer with padding top/bottom
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: allRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 25,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0]?.start || 0 : 0;
  const paddingBottom = virtualRows.length > 0 ? totalSize - (virtualRows[virtualRows.length - 1]?.end || 0) : 0;

  const selectedRow = lastSelectedRowIndex !== null ? allRows[lastSelectedRowIndex] : null;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate =
        selectedRowIndices.size > 0 && selectedRowIndices.size < allRows.length;
    }
  }, [selectedRowIndices, allRows.length]);

  useEffect(() => {
    setSelectedRowIndices(new Set());
    setLastSelectedRowIndex(null);
  }, [page, pageSize, tableName, schema]);

  if (viewMode === 'structure') {
    return (
      <div className="flex-1 flex flex-col h-full overflow-hidden min-h-0">
        <StructureView 
          session={session} 
          schema={schema} 
          tableName={tableName} 
          onTableRenamed={onTableRenamed}
          onTableDropped={onTableDropped}
        />
        {/* Bottom Switcher */}
        <div className="h-9 px-4 border-t border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] flex items-center justify-between text-xs select-none">
          <div className="flex items-center space-x-1 bg-slate-200/80 dark:bg-[#1e2227] p-0.5 rounded-lg border border-slate-300 dark:border-[#2c313a]">
            <button
              onClick={() => setViewMode('data')}
              className="px-2.5 py-0.5 rounded text-[11px] font-medium text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white flex items-center space-x-1"
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Data</span>
            </button>
            <button
              onClick={() => setViewMode('structure')}
              className="px-2.5 py-0.5 rounded text-[11px] font-medium bg-blue-600 text-white flex items-center space-x-1 shadow-sm"
            >
              <ColumnsIcon className="w-3.5 h-3.5" />
              <span>Structure</span>
            </button>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-gray-400">{schema}.{tableName}</span>
        </div>
      </div>
    );
  }

  const handleSetCellValue = (rowIdx: number, colName: string, value: any) => {
    stageCellMutation(rowIdx, colName, value, false);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-50 dark:bg-[#131518] text-slate-700 dark:text-[#abb2bf] select-none text-xs overflow-hidden">
      
      {/* Grid Toolbar */}
      <div className="px-4 py-2 border-b border-slate-200 dark:border-[#2c313a] bg-white dark:bg-[#181b1f] flex items-center justify-between">
        
        {/* Left Toolbar actions */}
        <div className="flex items-center space-x-2">
          <button
            onClick={handleAddRow}
            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#282c34] dark:hover:bg-[#323842] dark:text-gray-200 rounded font-medium flex items-center space-x-1.5 transition border border-slate-300 dark:border-[#3e4451]"
            title="Insert new row"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span>Add Row</span>
          </button>

          <button
            onClick={handleDeleteSelectedRows}
            disabled={selectedRowIndices.size === 0}
            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#282c34] dark:hover:bg-[#323842] dark:text-gray-200 rounded font-medium flex items-center space-x-1.5 transition border border-slate-300 dark:border-[#3e4451] disabled:opacity-40"
            title="Mark selected row(s) for deletion (Delete / Backspace)"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
            <span>Delete{selectedRowIndices.size > 1 ? ` (${selectedRowIndices.size})` : ''}</span>
          </button>

          <div className="h-4 w-[1px] bg-slate-200 dark:bg-[#2c313a] mx-1" />

          <button
            onClick={() => setShowFilterBar(prev => !prev)}
            className={`px-2.5 py-1 rounded font-medium flex items-center space-x-1.5 transition border ${
              showFilterBar || filters.length > 0
                ? 'bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/40'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 dark:bg-[#282c34] dark:hover:bg-[#323842] dark:text-gray-300 dark:border-[#3e4451]'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filter {filters.length > 0 && `(${filters.length})`}</span>
          </button>

          <button
            onClick={() => loadData()}
            disabled={isLoading}
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#282c34] transition"
            title="Refresh Data (Cmd/Ctrl + R)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-500' : ''}`} />
          </button>

          {/* Staged Changes Actions directly on Toolbar */}
          {(tableStagedCount > 0 || localNewRows.length > 0) && (
            <div className="flex items-center space-x-1.5 ml-2 pl-2 border-l border-slate-200 dark:border-[#2c313a]">
              <button
                onClick={onCommit}
                className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-black font-semibold rounded text-xs flex items-center space-x-1.5 transition shadow-sm"
                title="Commit Changes to Database"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save ({tableStagedCount || localNewRows.length})</span>
              </button>
              <button
                onClick={handleCancelChanges}
                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-[#282c34] dark:hover:bg-[#323842] dark:text-gray-300 rounded text-xs flex items-center space-x-1 transition border border-slate-300 dark:border-[#3e4451]"
                title="Cancel Changes & Reload Data"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          )}

          <div className="h-4 w-[1px] bg-slate-200 dark:bg-[#2c313a] mx-1" />

          {/* Export Dropdown */}
          <ExportDropdown
            tableName={tableName}
            columns={columns}
            rows={allRows}
            disabled={allRows.length === 0}
          />

          {/* Import Button */}
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-[#1e2227] dark:hover:bg-[#282c34] dark:text-gray-300 dark:hover:text-white border border-slate-300 dark:border-[#2c313a] rounded flex items-center space-x-1.5 text-xs transition"
            title="Import CSV, Excel, JSON or SQL into table"
          >
            <Upload className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
            <span>Import</span>
          </button>
        </div>

        {/* Right Toolbar info */}
        <div className="flex items-center space-x-3">
          <div className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
            {dataResponse?.totalRows !== undefined && (
              <span>{dataResponse.totalRows.toLocaleString()} rows</span>
            )}
            {dataResponse?.executionTimeMs !== undefined && (
              <span className="ml-2 text-slate-400 dark:text-gray-500">({dataResponse.executionTimeMs}ms)</span>
            )}
          </div>

          <button
            onClick={() => {
              setShowInspector(prev => {
                const next = !prev;
                if (next && lastSelectedRowIndex === null && allRows.length > 0) {
                  setSelectedRowIndices(new Set([0]));
                  setLastSelectedRowIndex(0);
                }
                return next;
              });
            }}
            className={`p-1 rounded border transition ${
              showInspector
                ? 'bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/40'
                : 'text-slate-400 hover:text-slate-700 dark:text-gray-400 dark:hover:text-white border-transparent hover:bg-slate-100 dark:hover:bg-[#282c34]'
            }`}
            title="Toggle Row Inspector"
          >
            <SidebarIcon className="w-4 h-4" />
          </button>
        </div>

      </div>

      {/* Filter Bar (Conditional) - Dual Theme Styled */}
      {showFilterBar && (
        <div className="px-4 py-2 border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#15181c] flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] text-slate-500 dark:text-gray-400 font-semibold tracking-wider">WHERE:</span>
          <Select
            sizeVariant="sm"
            wrapperClassName="w-auto"
            value={newFilterCol}
            onChange={e => setNewFilterCol(e.target.value)}
            options={columns.map(c => ({ value: c, label: c }))}
          />
          <Select
            sizeVariant="sm"
            wrapperClassName="w-auto"
            value={newFilterOp}
            onChange={e => setNewFilterOp(e.target.value)}
            options={[
              { value: '=', label: '=' },
              { value: '!=', label: '!=' },
              { value: 'LIKE', label: 'LIKE' },
              { value: 'ILIKE', label: 'ILIKE' },
              { value: '>', label: '>' },
              { value: '<', label: '<' },
              { value: '>=', label: '>=' },
              { value: '<=', label: '<=' },
              { value: 'IS NULL', label: 'IS NULL' },
              { value: 'IS NOT NULL', label: 'IS NOT NULL' },
            ]}
          />
          {!['IS NULL', 'IS NOT NULL'].includes(newFilterOp) && (
            <input
              type="text"
              placeholder="Value"
              value={newFilterVal}
              onChange={e => setNewFilterVal(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddFilter()}
              className="h-7 bg-white dark:bg-[#1e2227] border border-slate-300 dark:border-[#2c313a] rounded px-2.5 py-0.5 text-xs text-slate-900 dark:text-gray-200 focus:outline-none focus:border-blue-500 placeholder-slate-400 dark:placeholder-gray-500 font-mono shadow-sm"
            />
          )}
          <button
            onClick={handleAddFilter}
            className="px-2.5 py-1 h-7 bg-blue-600 hover:bg-blue-500 text-white rounded font-medium transition text-xs flex items-center shadow-sm"
          >
            Add
          </button>

          {/* Active Filter Chips */}
          <div className="flex flex-wrap items-center gap-1.5 ml-2">
            {filters.map((f, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 h-6 rounded bg-blue-50 dark:bg-[#282c34] text-blue-700 dark:text-blue-300 font-mono text-[11px] flex items-center space-x-1 border border-blue-200 dark:border-[#3e4451] shadow-sm"
              >
                <span>{f.column} {f.operator} {f.value}</span>
                <button
                  onClick={() => handleRemoveFilter(idx)}
                  className="text-slate-400 hover:text-rose-500 dark:text-gray-400 dark:hover:text-rose-400 ml-1 transition"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {filters.length > 0 && (
              <button
                onClick={() => loadData(filters)}
                className="px-2 py-0.5 h-6 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-medium text-[11px] flex items-center shadow-sm transition"
              >
                Apply
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Grid & Inspector Split Area */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* Perfectly aligned Table Container */}
        <div ref={parentRef} className="flex-1 overflow-auto bg-white dark:bg-[#131518]">
          <table className="min-w-full border-collapse text-left font-mono text-xs">
            {/* Table Header */}
            <thead className="sticky top-0 bg-slate-100 dark:bg-[#181b1f] border-b border-slate-200 dark:border-[#2c313a] z-10 text-slate-700 dark:text-gray-300 font-semibold shadow-sm">
              <tr>
                <th className="w-8 px-2 py-2 text-center border-r border-slate-200 dark:border-[#2c313a] select-none">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    checked={allRows.length > 0 && selectedRowIndices.size === allRows.length}
                    onChange={handleToggleSelectAllRows}
                    className="rounded border-slate-300 dark:border-[#3e4451] accent-blue-600 cursor-pointer align-middle"
                    title="Select all rows"
                  />
                </th>
                <th className="w-12 px-3 py-2 text-center text-slate-400 dark:text-gray-500 border-r border-slate-200 dark:border-[#2c313a] select-none">#</th>
                {columns.map(col => {
                  const isSorted = sorts.find(s => s.column === col);
                  const isPK = primaryKeyCols.includes(col);
                  const fkInfo = fkMap.get(col);
                  const typeLabel = colTypeMap.get(col);

                  return (
                    <th
                      key={col}
                      onClick={() => handleSortToggle(col)}
                      className="px-3 py-1.5 border-r border-slate-200 dark:border-[#2c313a] cursor-pointer hover:bg-slate-200/60 dark:hover:bg-[#20242b] transition select-none"
                      style={{ minWidth: 150 }}
                    >
                      <div className="flex items-center justify-between space-x-1">
                        <div className="flex flex-col truncate">
                          <div className="flex items-center space-x-1 truncate">
                            <span className={`truncate text-xs ${isPK ? 'text-amber-500 dark:text-amber-400 font-bold' : 'text-slate-800 dark:text-gray-200'}`}>
                              {col}
                            </span>
                            {isPK && <span title="Primary Key" className="text-amber-500 text-xs">🔑</span>}
                            {fkInfo && (
                              <span
                                title={`Foreign Key -> ${fkInfo.foreignTable}(${fkInfo.foreignColumn})`}
                                className="text-blue-500 dark:text-blue-400 inline-flex items-center"
                              >
                                <Link2 className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          {typeLabel && (
                            <span className="text-[10px] text-slate-400 dark:text-gray-500 font-normal truncate uppercase">
                              {typeLabel}
                            </span>
                          )}
                        </div>
                        {isSorted && (
                          isSorted.direction === 'ASC' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400 flex-shrink-0" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400 flex-shrink-0" />
                          )
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            {/* Virtualized Rows using padding top/bottom */}
            <tbody>
              {paddingTop > 0 && (
                <tr>
                  <td colSpan={columns.length + 2} style={{ height: `${paddingTop}px` }} />
                </tr>
              )}

              {virtualRows.map(virtualRow => {
                const rowIdx = virtualRow.index;
                const row = allRows[rowIdx];
                if (!row) return null;

                const rowState = getRowState(row, rowIdx);
                const isSelected = selectedRowIndices.has(rowIdx);

                let rowClasses = 'border-b border-slate-200/80 dark:border-[#24272e] transition h-7 ';
                if (rowState === 'delete') {
                  rowClasses += 'row-deleted ';
                  if (isSelected) {
                    rowClasses += 'is-selected !bg-rose-200/90 dark:!bg-rose-950/70 border-l-4 !border-l-rose-500 !text-rose-950 dark:!text-rose-200 line-through font-semibold shadow-sm ';
                  } else {
                    rowClasses += '!bg-rose-100/70 dark:!bg-rose-950/40 border-l-4 !border-l-rose-500/80 !text-rose-900 dark:text-rose-300 line-through opacity-80 hover:bg-rose-100 dark:hover:bg-rose-950/50 ';
                  }
                } else if (rowState === 'update') {
                  rowClasses += 'row-modified ';
                  if (isSelected) {
                    rowClasses += '!bg-blue-100/70 dark:!bg-[#1a365d] border-l-4 !border-l-blue-500 font-semibold text-slate-900 dark:text-white shadow-sm ';
                  } else {
                    rowClasses += 'hover:bg-slate-100/80 dark:hover:bg-[#1a1d22] ';
                  }
                } else if (rowState === 'insert') {
                  rowClasses += 'row-inserted ';
                  if (isSelected) {
                    rowClasses += '!bg-blue-100/70 dark:!bg-[#1a365d] border-l-4 !border-l-blue-500 font-semibold text-slate-900 dark:text-white shadow-sm ';
                  } else {
                    rowClasses += 'hover:bg-slate-100/80 dark:hover:bg-[#1a1d22] ';
                  }
                } else {
                  if (isSelected) {
                    rowClasses += '!bg-blue-100/70 dark:!bg-[#1a365d] border-l-4 !border-l-blue-500 font-semibold text-slate-900 dark:text-white shadow-sm ';
                  } else {
                    rowClasses += 'hover:bg-slate-100/80 dark:hover:bg-[#1a1d22] ';
                  }
                }

                return (
                  <tr
                    key={virtualRow.key}
                    onClick={e => handleRowSelect(rowIdx, e)}
                    className={rowClasses}
                  >
                    {/* Selection Checkbox */}
                    <td
                      className="w-8 px-2 py-1 text-center border-r border-slate-200 dark:border-[#2c313a] select-none"
                      onClick={e => handleToggleRowCheckbox(rowIdx, e)}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="rounded border-slate-300 dark:border-[#3e4451] accent-blue-600 cursor-pointer align-middle"
                      />
                    </td>

                    {/* Index Column */}
                    <td className="w-12 px-3 py-1 text-center text-slate-400 dark:text-gray-500 border-r border-slate-200 dark:border-[#2c313a] text-[10px] select-none">
                      {rowIdx + 1}
                    </td>

                    {/* Data Cells */}
                    {columns.map(col => {
                      const val = getDisplayCellValue(row, col, rowIdx);
                      const isEditing = editingCell?.rowIdx === rowIdx && editingCell?.colName === col;
                      const fkInfo = fkMap.get(col);
                      const hasFk = Boolean(fkInfo && val !== null && val !== undefined && String(val).trim() !== '');

                      const handleFkClick = (e: React.MouseEvent) => {
                        e.stopPropagation();
                        if (fkInfo && onNavigateToForeignKey && val !== null && val !== undefined) {
                          onNavigateToForeignKey(fkInfo.foreignTable, schema, fkInfo.foreignColumn, val);
                        }
                      };

                      return (
                        <td
                          key={col}
                          onClick={(e) => {
                            if ((e.metaKey || e.ctrlKey) && hasFk) {
                              handleFkClick(e);
                              return;
                            }
                            handleRowSelect(rowIdx, e);
                          }}
                          onDoubleClick={() => handleStartCellEdit(rowIdx, col, val)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              rowIdx,
                              colName: col,
                              currentValue: val,
                              dataType: colTypeMap.get(col)
                            });
                          }}
                          className={`px-3 py-1 border-r border-slate-200/80 dark:border-[#24272e] truncate max-w-sm group ${
                            isEditing ? 'cell-editing p-0' : ''
                          } ${hasFk ? 'cursor-pointer' : ''}`}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              type="text"
                              value={cellEditValue}
                              onChange={e => setCellEditValue(e.target.value)}
                              onBlur={handleSaveCellEdit}
                              onKeyDown={e => {
                                if (e.key === 'Enter') handleSaveCellEdit();
                                if (e.key === 'Escape') setEditingCell(null);
                              }}
                              className="w-full h-full bg-white dark:bg-[#1e2227] text-slate-900 dark:text-white px-2 py-1 focus:outline-none font-mono text-xs"
                            />
                          ) : (
                            <div className="flex items-center justify-between gap-1 w-full">
                              <span className="truncate">
                                {val === null || val === undefined ? (
                                  <span className="text-slate-400 dark:text-gray-600 italic">
                                    {row._tempKey && colDefaultMap.has(col) ? 'DEFAULT' : 'NULL'}
                                  </span>
                                ) : typeof val === 'object' ? (
                                  <span className="text-amber-600 dark:text-amber-300 font-mono text-[11px] truncate max-w-xs block">{JSON.stringify(val)}</span>
                                ) : typeof val === 'boolean' ? (
                                  <span className="text-purple-600 dark:text-purple-400 font-mono">{val ? 'TRUE' : 'FALSE'}</span>
                                ) : hasFk ? (
                                  <span className="text-blue-600 dark:text-blue-400 underline decoration-blue-400/40 hover:decoration-blue-500 font-medium">
                                    {String(val)}
                                  </span>
                                ) : (
                                  <span className="text-slate-800 dark:text-gray-200">
                                    {formatCellDisplay(val, colTypeMap.get(col))}
                                  </span>
                                )}
                              </span>
                              {hasFk && (
                                <button
                                  type="button"
                                  onClick={handleFkClick}
                                  title={`Go to ${fkInfo?.foreignTable} where ${fkInfo?.foreignColumn} = ${val} (⌘+Click)`}
                                  className="opacity-60 group-hover:opacity-100 p-0.5 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 transition-opacity flex-shrink-0"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}

              {paddingBottom > 0 && (
                <tr>
                  <td colSpan={columns.length + 2} style={{ height: `${paddingBottom}px` }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Row Inspector Drawer */}
        {showInspector && (
          <RowInspector
            row={selectedRow}
            columns={columns}
            onClose={() => setShowInspector(false)}
          />
        )}

      </div>

      {/* Footer: Pagination & TablePlus View Switcher [Data / Structure] */}
      <div className="h-10 px-4 border-t border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] flex items-center justify-between text-xs select-none">
        
        {/* TablePlus Style Bottom View Mode Switcher */}
        <div className="flex items-center space-x-1 bg-slate-200/80 dark:bg-[#1e2227] p-0.5 rounded-lg border border-slate-300 dark:border-[#2c313a]">
          <button
            onClick={() => setViewMode('data')}
            className="px-2.5 py-0.5 rounded text-[11px] font-medium bg-blue-600 text-white flex items-center space-x-1 shadow-sm"
          >
            <TableIcon className="w-3.5 h-3.5" />
            <span>Data</span>
          </button>
          <button
            onClick={() => setViewMode('structure')}
            className="px-2.5 py-0.5 rounded text-[11px] font-medium text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white flex items-center space-x-1"
          >
            <ColumnsIcon className="w-3.5 h-3.5" />
            <span>Structure</span>
          </button>
        </div>

        {/* Pagination controls */}
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5">
            <span className="text-slate-500 dark:text-gray-500 text-[11px]">Limit:</span>
            <Select
              sizeVariant="sm"
              wrapperClassName="w-20"
              value={pageSize}
              onChange={e => {
                setPageSize(parseInt(e.target.value));
                setPage(1);
              }}
              options={[
                { value: 50, label: '50' },
                { value: 100, label: '100' },
                { value: 300, label: '300' },
                { value: 1000, label: '1000' },
              ]}
            />
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              onClick={() => setPage(prev => Math.max(1, prev - 1))}
              disabled={page <= 1}
              className="p-1 rounded bg-white hover:bg-slate-100 dark:bg-[#1e2227] dark:hover:bg-[#282c34] text-slate-700 dark:text-gray-300 disabled:opacity-30 transition border border-slate-300 dark:border-[#2c313a]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-slate-700 dark:text-gray-300 font-mono text-[11px]">
              Page {page} {dataResponse?.totalRows ? `of ${Math.ceil(dataResponse.totalRows / pageSize)}` : ''}
            </span>
            <button
              onClick={() => setPage(prev => prev + 1)}
              disabled={dataResponse?.totalRows ? page >= Math.ceil(dataResponse.totalRows / pageSize) : false}
              className="p-1 rounded bg-white hover:bg-slate-100 dark:bg-[#1e2227] dark:hover:bg-[#282c34] text-slate-700 dark:text-gray-300 disabled:opacity-30 transition border border-slate-300 dark:border-[#2c313a]"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

      </div>

      {/* Right-click Cell Context Menu */}
      <CellContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onSetValue={handleSetCellValue}
      />

      {/* Import Modal */}
      <ImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        session={session}
        currentSchema={schema}
        defaultTable={tableName}
        onImportComplete={loadData}
      />

    </div>
  );
};
