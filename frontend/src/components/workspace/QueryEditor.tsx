import React, { useState, useEffect, useRef, useMemo } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import * as MutationHandler from '../../../wailsjs/go/handlers/MutationHandler';
import CodeMirror from '@uiw/react-codemirror';
import { sql } from '@codemirror/lang-sql';
import { keymap } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { format } from 'sql-formatter';
import { useVirtualizer } from '@tanstack/react-virtual';
import { CellContextMenu, ContextMenuPosition } from './CellContextMenu';
import { ExportDropdown } from './ExportDropdown';
import { useTheme } from '../../context/ThemeContext';
import {
  Play,
  Loader2,
  AlertCircle,
  CheckCircle,
  Database,
  Save,
  RotateCcw,
  Check,
  Sparkles,
  PanelRight,
  Link2,
  ExternalLink,
  Trash2,
  Bookmark,
  BookmarkPlus
} from 'lucide-react';
import { RowInspector } from './RowInspector';
import { Select } from '../common/Select';
import { SaveQueryModal } from './SaveQueryModal';
import { SavedQueriesModal } from './SavedQueriesModal';
import { formatCellDisplay } from '../../utils/format';

interface Props {
  session: domain.SessionInfo;
  schema?: string;
  tabId?: string;
  initialQuery?: string;
  initialResults?: domain.QueryResult[];
  initialActiveResultTab?: number;
  onQueryChange?: (val: string) => void;
  onResultsChange?: (results: domain.QueryResult[], activeResultTab?: number) => void;
  onNavigateToForeignKey?: (tableName: string, schema: string, foreignColumn: string, value: any) => void;
}

export const QueryEditor: React.FC<Props> = ({
  session,
  schema,
  tabId,
  initialQuery = 'SELECT * FROM ',
  initialResults = [],
  initialActiveResultTab = 0,
  onQueryChange,
  onResultsChange,
  onNavigateToForeignKey
}) => {
  const { theme } = useTheme();
  const [code, setCode] = useState(initialQuery);
  const [isRunning, setIsRunning] = useState(false);
  const [results, setResults] = useState<domain.QueryResult[]>(initialResults);
  const [activeResultTab, setActiveResultTab] = useState(initialActiveResultTab);
  const [showInspector, setShowInspector] = useState(false);

  // Default limit selector (100 - 500 or none)
  const [defaultLimit, setDefaultLimit] = useState<number | 'none'>(100);

  // Schema completion map: tableName -> columnNames[]
  const [schemaCompletion, setSchemaCompletion] = useState<Record<string, string[]>>({});

  // Row selection and context menu state
  const [selectedRowIndices, setSelectedRowIndices] = useState<Set<number>>(new Set());
  const [lastSelectedRowIdx, setLastSelectedRowIdx] = useState<number | null>(null);
  const [resultVersion, setResultVersion] = useState(0);
  const [contextMenu, setContextMenu] = useState<ContextMenuPosition | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);

  // Staged deletions per result tab: tabIdx -> Set<rowIdx>
  const [deletedRowsByTab, setDeletedRowsByTab] = useState<Map<number, Set<number>>>(new Map());
  const [executedQuery, setExecutedQuery] = useState<string>(initialQuery);

  // Editable query results state
  // key: `${tabIdx}_${rowIdx}_${colName}` -> { tabIdx, originalVal, newVal, rowIdx, colName }
  const [editedCells, setEditedCells] = useState<Map<string, { tabIdx: number; originalVal: any; newVal: any; rowIdx: number; colName: string }>>(new Map());
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colName: string } | null>(null);
  const [cellEditValue, setCellEditValue] = useState<string>('');
  const [isCommittingEdits, setIsCommittingEdits] = useState(false);
  const [editSuccessMsg, setEditSuccessMsg] = useState<string | null>(null);

  // Saved queries modal states
  const [isSaveQueryModalOpen, setIsSaveQueryModalOpen] = useState(false);
  const [isSavedQueriesModalOpen, setIsSavedQueriesModalOpen] = useState(false);
  const [savedQueriesCount, setSavedQueriesCount] = useState<number>(0);

  useEffect(() => {
    QueryHandler.GetSavedQueries()
      .then(res => setSavedQueriesCount(res?.length || 0))
      .catch(() => {});
  }, []);

  // Fetch schema completion dictionary for autocomplete
  useEffect(() => {
    const targetSchema = session.driver === 'postgres' ? (session.schema || 'public') : (session.database || '');
    SchemaHandler.GetSchemaCompletion(session.sessionId, targetSchema)
      .then(res => setSchemaCompletion(res || {}))
      .catch(console.error);
  }, [session.sessionId, session.database, session.schema]);

  const handleExecute = async () => {
    if (!code.trim() || isRunning) return;
    setIsRunning(true);
    setEditedCells(new Map());
    setDeletedRowsByTab(new Map());
    setEditingCell(null);
    setEditSuccessMsg(null);

    let queryToRun = code;
    if (defaultLimit !== 'none') {
      const trimmed = code.trim();
      const withoutComments = trimmed
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/--.*$/gm, '')
        .trim();
      const semiStripped = withoutComments.replace(/;+\s*$/, '');
      const hasMultipleStatements = /;(?=(?:[^']*'[^']*')*[^']*$)/.test(semiStripped);
      const isSelect = /^(SELECT|WITH)\b/i.test(withoutComments) && !/\b(INSERT|UPDATE|DELETE|MERGE)\b/i.test(withoutComments.replace(/^\s*WITH\b[\s\S]*?\)\s*/i, ''));
      const hasOuterLimitOrLock = /\b(LIMIT\s+(?:\d+|ALL|\$\d+|\?)|FETCH\s+(?:FIRST|NEXT)\b|FOR\s+(?:UPDATE|SHARE|NO\s+KEY\s+UPDATE|KEY\s+SHARE)|LOCK\s+IN\s+SHARE\s+MODE|INTO\s+OUTFILE)\b(?=(?:[^()]*\([^()]*\))*[^()]*$)/i.test(semiStripped);
      const hasTrailingComment = /--[^\n]*$/.test(trimmed);
      if (!hasMultipleStatements && isSelect && !hasOuterLimitOrLock && !hasTrailingComment) {
        queryToRun = trimmed.replace(/;?\s*$/, ` LIMIT ${defaultLimit};`);
      }
    }

    setExecutedQuery(queryToRun);

    try {
      const res = await QueryHandler.ExecuteQuery(session.sessionId, queryToRun);
      const finalRes = res || [];
      setResults(finalRes);
      setResultVersion(v => v + 1);
      setActiveResultTab(0);
      setSelectedRowIndices(new Set());
      setLastSelectedRowIdx(null);
      onResultsChange?.(finalRes, 0);
    } catch (err: any) {
      const errRes = [{
        statementIndex: 0,
        columns: [],
        rows: [],
        rowsAffected: 0,
        lastInsertId: 0,
        executionTimeMs: 0,
        error: err?.message || String(err),
      } as any];
      setResults(errRes);
      setResultVersion(v => v + 1);
      setActiveResultTab(0);
      setSelectedRowIndices(new Set());
      setLastSelectedRowIdx(null);
      onResultsChange?.(errRes, 0);
    } finally {
      setIsRunning(false);
    }
  };

  const activeResult = results[activeResultTab];
  const deletedRowIndices = useMemo(
    () => deletedRowsByTab.get(activeResultTab) ?? new Set<number>(),
    [deletedRowsByTab, activeResultTab]
  );
  const activeTabEditCount = useMemo(() => {
    let count = 0;
    editedCells.forEach(item => {
      if (item.tabIdx === activeResultTab) count++;
    });
    return count;
  }, [editedCells, activeResultTab]);
  const selectedRow = lastSelectedRowIdx !== null && activeResult?.rows ? activeResult.rows[lastSelectedRowIdx] : null;
  const inspectorColumns = useMemo(() => {
    return activeResult?.columns ? activeResult.columns.map(c => c.name) : [];
  }, [activeResult]);

  // Intelligently detect target table and schema from executed SQL statement for activeResultTab
  const detectTargetTableInfo = (tabIdx = activeResultTab): { schema?: string; table: string } | null => {
    const sourceSql = executedQuery || code;
    if (!sourceSql) return null;

    const cleanSqlFull = sourceSql
      .replace(/--.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();

    const stmts = cleanSqlFull.split(/;(?=(?:[^']*'[^']*')*[^']*$)/).map(s => s.trim()).filter(Boolean);
    const cleanSql = stmts[tabIdx] || stmts[0] || cleanSqlFull;

    // 1. Check for SELECT <alias>.* pattern, e.g. SELECT b.* or SELECT "b".*
    const aliasMatch = cleanSql.match(/SELECT\s+(?:DISTINCT\s+)?["`]?([a-zA-Z0-9_]+)["`]?\.\*/i);
    const selectedAlias = aliasMatch ? aliasMatch[1] : null;

    // 2. Parse all tables in FROM and JOIN clauses
    const tableRegex = /\b(?:FROM|JOIN)\s+(?:["`]?([a-zA-Z0-9_]+)["`]?\.)?["`]?([a-zA-Z0-9_]+)["`]?(?:\s+(?:AS\s+)?["`]?([a-zA-Z0-9_]+)["`]?)?/gi;

    const foundTables: Array<{ schema?: string; table: string; alias?: string }> = [];
    let match;

    const RESERVED_WORDS = new Set([
      'ON', 'WHERE', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'CROSS', 'JOIN',
      'NATURAL', 'GROUP', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH', 'FOR',
      'HAVING', 'WINDOW', 'UNION', 'SET', 'SELECT', 'FROM', 'AND', 'OR',
      'NOT', 'AS', 'BY', 'USING', 'RETURNING', 'VALUES', 'INTO'
    ]);

    while ((match = tableRegex.exec(cleanSql)) !== null) {
      const schema = match[1];
      const table = match[2];
      let alias: string | undefined = match[3];

      if (alias && RESERVED_WORDS.has(alias.toUpperCase())) {
        alias = undefined;
      }

      if (table && !RESERVED_WORDS.has(table.toUpperCase())) {
        foundTables.push({ schema, table, alias });
      }
    }

    if (foundTables.length === 0) return null;

    // 3. If an alias was selected via SELECT <alias>.*, find the matching table
    if (selectedAlias) {
      const matchedByAlias = foundTables.find(
        t => t.alias && t.alias.toLowerCase() === selectedAlias.toLowerCase()
      );
      if (matchedByAlias) {
        return { schema: matchedByAlias.schema, table: matchedByAlias.table };
      }
      const matchedByName = foundTables.find(
        t => t.table.toLowerCase() === selectedAlias.toLowerCase()
      );
      if (matchedByName) {
        return { schema: matchedByName.schema, table: matchedByName.table };
      }
    }

    // 4. Default to the first table in FROM clause
    return { schema: foundTables[0].schema, table: foundTables[0].table };
  };

  // Foreign key & primary key mapping for active query result
  const [fkMap, setFkMap] = useState<Map<string, domain.ForeignKeyInfo>>(new Map());
  const [primaryKeyCols, setPrimaryKeyCols] = useState<string[]>([]);

  useEffect(() => {
    if (!activeResult || !activeResult.columns || activeResult.columns.length === 0) {
      setFkMap(new Map());
      setPrimaryKeyCols([]);
      return;
    }
    const target = detectTargetTableInfo();
    if (target?.table) {
      const targetSchema = target.schema || schema || (session.driver === 'postgres' ? (session.schema || 'public') : (session.database || ''));
      SchemaHandler.GetTableStructure(session.sessionId, targetSchema, target.table)
        .then(struct => {
          const map = new Map<string, domain.ForeignKeyInfo>();
          if (struct?.foreignKeys) {
            struct.foreignKeys.forEach(fk => {
              if (fk.columnName) {
                map.set(fk.columnName, fk);
              }
            });
          }
          setFkMap(map);
          setPrimaryKeyCols(struct?.columns ? struct.columns.filter(c => c.isPrimaryKey).map(c => c.name) : []);
        })
        .catch(() => {
          setFkMap(new Map());
          setPrimaryKeyCols([]);
        });
    } else {
      setFkMap(new Map());
      setPrimaryKeyCols([]);
    }
  }, [activeResult, activeResultTab, executedQuery, schema, session.sessionId, session.driver, session.schema, session.database]);

  // Inline cell edit handlers
  const handleStartCellEdit = (rowIdx: number, colName: string, currentVal: any) => {
    setEditingCell({ rowIdx, colName });
    const strVal = currentVal === null || currentVal === undefined
      ? ''
      : typeof currentVal === 'object'
        ? JSON.stringify(currentVal)
        : String(currentVal);
    setCellEditValue(strVal);
  };

  const handleSaveCellEdit = () => {
    if (!editingCell || !activeResult?.rows) return;
    const { rowIdx, colName } = editingCell;
    const row = activeResult.rows[rowIdx];
    if (!row) return;

    const key = `${activeResultTab}_${rowIdx}_${colName}`;
    const existingEdit = editedCells.get(key);
    const originalVal = existingEdit ? existingEdit.originalVal : row[colName];

    if (String(originalVal ?? '') === cellEditValue) {
      if (existingEdit) {
        setEditedCells(prev => {
          const copy = new Map(prev);
          copy.delete(key);
          return copy;
        });
        row[colName] = originalVal;
      }
      setEditingCell(null);
      return;
    }

    setEditedCells(prev => {
      const copy = new Map(prev);
      copy.set(key, { tabIdx: activeResultTab, originalVal, newVal: cellEditValue, rowIdx, colName });
      return copy;
    });

    row[colName] = cellEditValue;
    setEditingCell(null);
  };

  const handleCellContextMenu = (e: React.MouseEvent, rowIdx: number, col: domain.ColumnMetadata, val: any) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedRowIndices.has(rowIdx)) {
      setSelectedRowIndices(new Set([rowIdx]));
    }
    setLastSelectedRowIdx(rowIdx);
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      rowIdx,
      colName: col.name,
      dataType: col.databaseType,
      currentValue: val,
    });
  };

  const handleSetContextValue = (rowIdx: number, colName: string, newVal: any) => {
    if (!activeResult?.rows) return;
    const row = activeResult.rows[rowIdx];
    if (!row) return;

    const key = `${activeResultTab}_${rowIdx}_${colName}`;
    const existingEdit = editedCells.get(key);
    const originalVal = existingEdit ? existingEdit.originalVal : row[colName];

    setEditedCells(prev => {
      const copy = new Map(prev);
      copy.set(key, { tabIdx: activeResultTab, originalVal, newVal, rowIdx, colName });
      return copy;
    });

    row[colName] = newVal;
    setContextMenu(null);
  };

  const handleRowSelect = (rowIdx: number, e: React.MouseEvent) => {
    if (e.shiftKey && lastSelectedRowIdx !== null) {
      const start = Math.min(lastSelectedRowIdx, rowIdx);
      const end = Math.max(lastSelectedRowIdx, rowIdx);
      const next = new Set(e.metaKey || e.ctrlKey ? selectedRowIndices : []);
      for (let i = start; i <= end; i++) {
        next.add(i);
      }
      setSelectedRowIndices(next);
      setLastSelectedRowIdx(rowIdx);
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
      setLastSelectedRowIdx(rowIdx);
      return;
    }

    setSelectedRowIndices(new Set([rowIdx]));
    setLastSelectedRowIdx(rowIdx);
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
    setLastSelectedRowIdx(rowIdx);
  };

  const handleToggleSelectAllRows = () => {
    const total = activeResult?.rows?.length ?? 0;
    if (total === 0) return;
    if (selectedRowIndices.size === total) {
      setSelectedRowIndices(new Set());
    } else {
      const all = new Set<number>();
      for (let i = 0; i < total; i++) all.add(i);
      setSelectedRowIndices(all);
    }
  };

  // Toggle mark selected rows for deletion
  const handleToggleDeleteSelectedRows = () => {
    if (selectedRowIndices.size === 0 || !activeResult?.rows) return;
    setDeletedRowsByTab(prev => {
      const nextMap = new Map(prev);
      const nextSet = new Set(nextMap.get(activeResultTab) ?? []);
      const selectedList = Array.from(selectedRowIndices);
      const allAlreadyMarked = selectedList.every(idx => nextSet.has(idx));
      selectedList.forEach(idx => {
        if (allAlreadyMarked) {
          nextSet.delete(idx);
        } else {
          nextSet.add(idx);
        }
      });
      nextMap.set(activeResultTab, nextSet);
      return nextMap;
    });
  };

  // Commit edited cells and deleted rows from query result to database
  const handleCommitQueryResultEdits = async () => {
    if ((activeTabEditCount === 0 && deletedRowIndices.size === 0) || !activeResult) return;
    setIsCommittingEdits(true);
    setEditSuccessMsg(null);

    try {
      const target = detectTargetTableInfo(activeResultTab);
      if (!target || !target.table) {
        alert('Could not determine source table from query to commit changes.');
        setIsCommittingEdits(false);
        return;
      }

      const targetSchema = target.schema || (session.driver === 'postgres' ? (session.schema || 'public') : (session.database || ''));
      const targetTable = target.table;

      const mutations: domain.RowMutation[] = [];

      const buildRowPrimaryKeys = (row: Record<string, any>, rowIdx: number) => {
        const realPksPresent = primaryKeyCols.length > 0 && primaryKeyCols.every(pk => {
          const editKey = `${activeResultTab}_${rowIdx}_${pk}`;
          const orig = editedCells.get(editKey)?.originalVal;
          const val = orig !== undefined ? orig : row[pk];
          return val !== undefined && val !== null;
        });
        if (realPksPresent) {
          const pks: Record<string, any> = {};
          primaryKeyCols.forEach(pk => {
            const editKey = `${activeResultTab}_${rowIdx}_${pk}`;
            const orig = editedCells.get(editKey)?.originalVal;
            pks[pk] = orig !== undefined ? orig : row[pk];
          });
          return { pkCols: primaryKeyCols, pks };
        }

        const pkCol = Object.keys(row).find(k => k.toLowerCase() === 'id') ||
          Object.keys(row).find(k => k.toLowerCase() === `${targetTable.toLowerCase().replace(/s$/, '')}_id`) ||
          activeResult.columns[0]?.name;

        const pks: Record<string, any> = {};
        if (pkCol && row[pkCol] !== undefined && row[pkCol] !== null) {
          const editKey = `${activeResultTab}_${rowIdx}_${pkCol}`;
          const orig = editedCells.get(editKey)?.originalVal;
          pks[pkCol] = orig !== undefined ? orig : row[pkCol];
          return { pkCols: [pkCol], pks };
        }
        const allCols = activeResult.columns.map(c => c.name);
        allCols.forEach(cName => {
          const editKey = `${activeResultTab}_${rowIdx}_${cName}`;
          const orig = editedCells.get(editKey)?.originalVal;
          pks[cName] = orig !== undefined ? orig : row[cName];
        });
        return { pkCols: allCols, pks };
      };

      // 1. Process deletes
      deletedRowIndices.forEach(rowIdx => {
        const row = activeResult.rows[rowIdx];
        if (!row) return;

        const { pkCols, pks } = buildRowPrimaryKeys(row, rowIdx);

        mutations.push(new domain.RowMutation({
          type: 'delete',
          table: targetTable,
          schema: targetSchema,
          primaryKeyColumns: pkCols,
          primaryKeys: pks,
          values: {},
          originalValues: { ...row },
        }));
      });

      // 2. Process updates (skip if row is deleted)
      const rowEdits = new Map<number, Record<string, any>>();
      editedCells.forEach(item => {
        if (item.tabIdx !== activeResultTab || deletedRowIndices.has(item.rowIdx)) return;
        const existing = rowEdits.get(item.rowIdx) || {};
        existing[item.colName] = item.newVal;
        rowEdits.set(item.rowIdx, existing);
      });

      rowEdits.forEach((vals, rowIdx) => {
        const row = activeResult.rows[rowIdx];
        if (!row) return;

        const { pkCols, pks } = buildRowPrimaryKeys(row, rowIdx);

        mutations.push(new domain.RowMutation({
          type: 'update',
          table: targetTable,
          schema: targetSchema,
          primaryKeyColumns: pkCols,
          primaryKeys: pks,
          values: vals,
          originalValues: { ...row },
        }));
      });

      if (mutations.length > 0) {
        await MutationHandler.ApplyMutations(session.sessionId, mutations);
      }

      // If rows were deleted, remove them locally from activeResult.rows
      if (deletedRowIndices.size > 0) {
        const remainingRows = activeResult.rows.filter((_, idx) => !deletedRowIndices.has(idx));
        const newResults = results.map((res, idx) => {
          if (idx !== activeResultTab) return res;
          return new domain.QueryResult({
            ...res,
            rows: remainingRows,
          });
        });
        setResults(newResults);
        onResultsChange?.(newResults, activeResultTab);
      }

      setDeletedRowsByTab(prev => {
        const next = new Map(prev);
        next.delete(activeResultTab);
        return next;
      });
      setEditedCells(prev => {
        const next = new Map<string, { tabIdx: number; originalVal: any; newVal: any; rowIdx: number; colName: string }>();
        prev.forEach((v, k) => {
          if (v.tabIdx !== activeResultTab) next.set(k, v);
        });
        return next;
      });
      setSelectedRowIndices(new Set());
      setLastSelectedRowIdx(null);
      setEditSuccessMsg(`Committed ${mutations.length} change(s) to ${targetSchema}.${targetTable}!`);
      setTimeout(() => setEditSuccessMsg(null), 3000);
    } catch (err: any) {
      alert('Failed to commit edits: ' + (err?.message || String(err)));
    } finally {
      setIsCommittingEdits(false);
    }
  };

  const handleDiscardQueryResultEdits = () => {
    setDeletedRowsByTab(prev => {
      const next = new Map(prev);
      next.delete(activeResultTab);
      return next;
    });
    if (activeTabEditCount === 0 || !activeResult?.rows) return;
    const newResults = results.map((res, idx) => {
      if (idx !== activeResultTab) return res;
      const updatedRows = res.rows.map((row, rIdx) => {
        const copy = { ...row };
        editedCells.forEach(item => {
          if (item.tabIdx === activeResultTab && item.rowIdx === rIdx) {
            copy[item.colName] = item.originalVal;
          }
        });
        return copy;
      });
      return new domain.QueryResult({
        ...res,
        rows: updatedRows,
      });
    });

    setResults(newResults);
    onResultsChange?.(newResults, activeResultTab);
    setEditedCells(prev => {
      const next = new Map<string, { tabIdx: number; originalVal: any; newVal: any; rowIdx: number; colName: string }>();
      prev.forEach((v, k) => {
        if (v.tabIdx !== activeResultTab) next.set(k, v);
      });
      return next;
    });
  };

  // Global shortcuts for QueryEditor (Delete row, Cmd+S, Cmd+L)
  const keyDownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyDownHandlerRef.current = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const isInput = tag === 'input' || tag === 'textarea' || (e.target as HTMLElement)?.isContentEditable;
      const isCodeMirror = (e.target as HTMLElement)?.closest('.cm-editor');

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (activeTabEditCount > 0 || deletedRowIndices.size > 0) {
          e.preventDefault();
          e.stopPropagation();
          handleCommitQueryResultEdits();
        } else if (isCodeMirror) {
          e.preventDefault();
          e.stopPropagation();
          setIsSaveQueryModalOpen(true);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput && !isCodeMirror) {
        if (selectedRowIndices.size > 0 && activeResult?.rows) {
          e.preventDefault();
          handleToggleDeleteSelectedRows();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleBeautify();
      }
    };
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyDownHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const handleExecuteRef = useRef(handleExecute);
  useEffect(() => {
    handleExecuteRef.current = handleExecute;
  });

  const handleBeautify = () => {
    if (!code.trim()) return;
    try {
      const formatted = format(code, {
        language: session.driver === 'postgres' ? 'postgresql' : 'mysql',
        keywordCase: 'upper',
        linesBetweenQueries: 2,
        tabWidth: 2,
      });
      setCode(formatted);
      onQueryChange?.(formatted);
    } catch (err) {
      console.error('Failed to beautify SQL:', err);
    }
  };

  const handleBeautifyRef = useRef(handleBeautify);
  useEffect(() => {
    handleBeautifyRef.current = handleBeautify;
  });

  const handleCodeChange = (val: string) => {
    setCode(val);
    onQueryChange?.(val);
  };

  // CodeMirror extensions with Mod-Enter and Mod-l interception at highest priority
  // Returning true prevents CodeMirror from inserting a newline and keeps pointer position intact
  const editorExtensions = useMemo(() => {
    return [
      sql({ schema: schemaCompletion }),
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              handleExecuteRef.current();
              return true;
            },
          },
          {
            key: 'Mod-l',
            run: () => {
              handleBeautifyRef.current();
              return true;
            },
          },
        ])
      ),
    ];
  }, [schemaCompletion]);

  // Virtual Scrolling for Results Table
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const rowsCount = activeResult?.rows?.length ?? 0;
  const rowVirtualizer = useVirtualizer({
    count: rowsCount,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 28,
    overscan: 12,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom = virtualRows.length > 0 ? totalSize - virtualRows[virtualRows.length - 1].end : 0;

  useEffect(() => {
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = 0;
      tableContainerRef.current.scrollLeft = 0;
    }
    rowVirtualizer.scrollToOffset(0);
  }, [resultVersion, activeResultTab]);

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      const total = activeResult?.rows?.length ?? 0;
      selectAllCheckboxRef.current.indeterminate =
        selectedRowIndices.size > 0 && selectedRowIndices.size < total;
    }
  }, [selectedRowIndices, activeResult]);

  return (
    <div className="flex-1 flex flex-col h-full bg-[#131518] text-[#abb2bf] select-none text-xs overflow-hidden">
      
      {/* Editor Toolbar */}
      <div className="px-4 py-2 border-b border-[#2c313a] bg-[#181b1f] flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <button
            onClick={handleExecute}
            disabled={isRunning || !code.trim()}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded font-medium flex items-center space-x-1.5 transition shadow-sm disabled:opacity-40"
            title="Execute Query (Cmd/Ctrl + Enter)"
          >
            {isRunning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>Run Query</span>
          </button>
          <span className="text-[10px] text-gray-500 font-mono">Cmd + Enter</span>

          <div className="h-4 w-[1px] bg-[#2c313a] mx-1" />

          {/* Beautify Button (Cmd+L) */}
          <button
            onClick={handleBeautify}
            disabled={!code.trim()}
            className="px-2.5 py-1.5 bg-slate-100 dark:bg-[#1e2227] hover:bg-slate-200 dark:hover:bg-[#282c34] text-slate-700 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white border border-slate-300 dark:border-[#2c313a] rounded font-medium flex items-center space-x-1.5 transition text-xs disabled:opacity-40"
            title="Beautify / Format SQL (Cmd/Ctrl + L)"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>Beautify (⌘L)</span>
          </button>

          {/* Save Query Button (Cmd+S in editor) */}
          <button
            onClick={() => setIsSaveQueryModalOpen(true)}
            disabled={!code.trim()}
            className="px-2.5 py-1.5 bg-slate-100 dark:bg-[#1e2227] hover:bg-slate-200 dark:hover:bg-[#282c34] text-slate-700 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white border border-slate-300 dark:border-[#2c313a] rounded font-medium flex items-center space-x-1.5 transition text-xs disabled:opacity-40"
            title="Save query to library (Cmd+S in SQL editor)"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
            <span>Save Query</span>
          </button>

          {/* Saved Queries Library */}
          <button
            onClick={() => setIsSavedQueriesModalOpen(true)}
            className="px-2.5 py-1.5 bg-slate-100 dark:bg-[#1e2227] hover:bg-slate-200 dark:hover:bg-[#282c34] text-slate-700 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white border border-slate-300 dark:border-[#2c313a] rounded font-medium flex items-center space-x-1.5 transition text-xs"
            title="Open saved queries library"
          >
            <Bookmark className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>Saved</span>
            {savedQueriesCount > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-blue-500/20 text-blue-600 dark:text-blue-400 font-mono font-semibold">
                {savedQueriesCount}
              </span>
            )}
          </button>

          <div className="h-4 w-[1px] bg-slate-300 dark:bg-[#2c313a] mx-1" />

          {/* Default Limit Selector */}
          <div className="flex items-center space-x-1.5 text-xs text-gray-400">
            <span className="text-[11px] font-medium">Limit:</span>
            <Select
              sizeVariant="sm"
              wrapperClassName="w-24"
              value={String(defaultLimit)}
              onChange={e => setDefaultLimit(e.target.value === 'none' ? 'none' : Number(e.target.value))}
              title="Automatically append LIMIT to SELECT queries without limit"
              options={[
                { value: '100', label: '100' },
                { value: '200', label: '200' },
                { value: '300', label: '300' },
                { value: '400', label: '400' },
                { value: '500', label: '500' },
                { value: 'none', label: 'No Limit' },
              ]}
            />
          </div>
        </div>

        <div className="flex items-center space-x-3 text-[11px] font-mono text-gray-400">
          <span>{session.driver.toUpperCase()}</span>
          <span>•</span>
          <span>{session.database}</span>
        </div>
      </div>

      {/* CodeMirror Editor Area */}
      <div 
        className="h-1/3 min-h-[140px] border-b border-[#2c313a] bg-[#141619] overflow-auto"
        onKeyDownCapture={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            handleExecute();
          }
        }}
      >
        <CodeMirror
          value={code}
          height="100%"
          theme={theme === 'dark' ? 'dark' : 'light'}
          extensions={editorExtensions}
          onChange={handleCodeChange}
          basicSetup={{
            lineNumbers: true,
            highlightActiveLine: true,
            bracketMatching: true,
            autocompletion: true,
          }}
          className="text-xs font-mono h-full"
        />
      </div>

      {/* Results Section */}
      <div className="flex-1 flex flex-col bg-white dark:bg-[#131518] overflow-hidden">
        
        {/* Results Header Tabs & Edit Actions */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#181b1f] px-4">
            {/* Result Tabs */}
            <div className="flex items-center space-x-1">
              {results.map((r, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setActiveResultTab(idx);
                    setSelectedRowIndices(new Set());
                    setLastSelectedRowIdx(null);
                    setEditingCell(null);
                    onResultsChange?.(results, idx);
                  }}
                  className={`py-2 px-3 text-xs font-medium border-b-2 transition flex items-center space-x-2 ${
                    activeResultTab === idx
                      ? 'border-blue-600 text-blue-700 dark:border-blue-500 dark:text-blue-400 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-gray-200'
                  }`}
                >
                  {r.error ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                  ) : (
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                  )}
                  <span>Result #{idx + 1}</span>
                  <span className="text-[10px] text-slate-500 dark:text-gray-400 font-mono">
                    ({r.rows ? `${r.rows.length.toLocaleString()} rows` : `${r.rowsAffected} affected`} • {r.executionTimeMs}ms)
                  </span>
                </button>
              ))}
            </div>

            {/* Staged edits commit bar, row stats badge & Export for Query Result */}
            <div className="flex items-center space-x-2 py-1">
              {/* Status info badge */}
              {activeResult && !activeResult.error && (
                <span className="text-slate-800 dark:text-gray-200 text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200/70 dark:bg-[#1e2227] border border-slate-300 dark:border-[#2c313a] font-medium">
                  {activeResult.rows ? `${activeResult.rows.length.toLocaleString()} rows` : `${activeResult.rowsAffected} affected`} in {activeResult.executionTimeMs}ms
                </span>
              )}

              {editSuccessMsg && (
                <span className="text-emerald-600 dark:text-emerald-400 text-[11px] font-mono flex items-center space-x-1 font-semibold">
                  <Check className="w-3.5 h-3.5" />
                  <span>{editSuccessMsg}</span>
                </span>
              )}

              {/* Delete selected rows button */}
              {activeResult && activeResult.rows && activeResult.rows.length > 0 && selectedRowIndices.size > 0 && (
                <button
                  onClick={handleToggleDeleteSelectedRows}
                  className={`px-2 py-1 rounded border transition flex items-center space-x-1 text-xs font-medium ${
                    Array.from(selectedRowIndices).every(idx => deletedRowIndices.has(idx))
                      ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/40'
                      : 'text-slate-600 hover:text-rose-600 dark:text-gray-300 dark:hover:text-rose-400 border-slate-300 dark:border-[#3e4451] hover:bg-slate-100 dark:hover:bg-[#282c34]'
                  }`}
                  title="Mark selected row(s) for deletion (Delete / Backspace)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete{selectedRowIndices.size > 1 ? ` (${selectedRowIndices.size})` : ''}</span>
                </button>
              )}

              {(activeTabEditCount > 0 || deletedRowIndices.size > 0) && (
                <div className="flex items-center space-x-1 bg-amber-500/10 border border-amber-500/30 rounded-lg p-0.5">
                  <button
                    onClick={handleCommitQueryResultEdits}
                    disabled={isCommittingEdits}
                    className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-black font-semibold rounded text-xs flex items-center space-x-1.5 transition shadow-sm"
                    title="Save changes to database (Cmd+S)"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save ({activeTabEditCount + deletedRowIndices.size})</span>
                  </button>
                  <button
                    onClick={handleDiscardQueryResultEdits}
                    className="px-2 py-1 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 rounded text-xs flex items-center space-x-1 transition font-medium"
                    title="Cancel & revert changes"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </div>
              )}

              {/* Export Dropdown */}
              {activeResult && activeResult.rows && activeResult.rows.length > 0 && (
                <ExportDropdown
                  tableName={detectTargetTableInfo()?.table || 'query_result'}
                  columns={activeResult.columns.map(c => c.name)}
                  rows={activeResult.rows}
                />
              )}

              {/* Toggle Row Inspector */}
              {activeResult && activeResult.rows && activeResult.rows.length > 0 && (
                <button
                  onClick={() => {
                    setShowInspector(prev => {
                      const next = !prev;
                      if (next && lastSelectedRowIdx === null && activeResult.rows.length > 0) {
                        setSelectedRowIndices(new Set([0]));
                        setLastSelectedRowIdx(0);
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
                  <PanelRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Results Split Area (Table + Inspector) */}
          <div className="flex-1 overflow-hidden flex bg-white dark:bg-[#131518]">
            <div className="flex-1 overflow-auto flex flex-col">
          {!activeResult ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-500 dark:text-gray-500 text-center py-10">
              <Database className="w-8 h-8 text-slate-300 dark:text-[#2c313a] mb-2" />
              <p>Type a SQL query and click "Run Query" or press Cmd+Enter.</p>
            </div>
          ) : activeResult.error ? (
            <div className="p-4 m-3 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 rounded-lg text-rose-950 dark:text-rose-300 font-mono text-xs whitespace-pre-wrap select-text shadow-sm">
              <div className="font-bold flex items-center space-x-2 mb-1 text-rose-900 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>Query Error</span>
              </div>
              {activeResult.error}
            </div>
          ) : activeResult.rows && activeResult.rows.length > 0 ? (
            <div ref={tableContainerRef} className="overflow-auto h-full flex-1">
              <table key={`${resultVersion}_${activeResultTab}`} className="min-w-full border-collapse text-left font-mono text-xs">
                <thead className="sticky top-0 bg-slate-100 dark:bg-[#181b1f] border-b border-slate-200 dark:border-[#2c313a] z-10 text-slate-700 dark:text-gray-300 font-semibold shadow-sm">
                  <tr>
                    <th className="w-8 px-2 py-1.5 text-center border-r border-slate-200 dark:border-[#2c313a] select-none">
                      <input
                        ref={selectAllCheckboxRef}
                        type="checkbox"
                        checked={activeResult.rows.length > 0 && selectedRowIndices.size === activeResult.rows.length}
                        onChange={handleToggleSelectAllRows}
                        className="rounded border-slate-300 dark:border-[#3e4451] accent-blue-600 cursor-pointer align-middle"
                        title="Select all rows"
                      />
                    </th>
                    <th className="w-12 px-3 py-1.5 text-center text-slate-400 dark:text-gray-500 border-r border-slate-200 dark:border-[#2c313a] select-none">#</th>
                    {activeResult.columns.map((c, colIdx) => {
                      const fkInfo = fkMap.get(c.name);
                      return (
                        <th
                          key={`${colIdx}_${c.name}`}
                          className="px-3 py-1.5 border-r border-slate-200 dark:border-[#2c313a] truncate select-none"
                          style={{ minWidth: 140 }}
                        >
                          <div className="flex flex-col">
                            <div className="flex items-center space-x-1 truncate">
                              <span className="text-slate-800 dark:text-gray-200">{c.name}</span>
                              {fkInfo && (
                                <span
                                  title={`Foreign Key -> ${fkInfo.foreignTable}(${fkInfo.foreignColumn})`}
                                  className="text-blue-500 dark:text-blue-400 inline-flex items-center"
                                >
                                  <Link2 className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                            {c.databaseType && (
                              <span className="text-[10px] text-slate-400 dark:text-gray-500 font-normal uppercase">{c.databaseType}</span>
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {paddingTop > 0 && (
                    <tr>
                      <td colSpan={activeResult.columns.length + 2} style={{ height: `${paddingTop}px` }} />
                    </tr>
                  )}

                  {virtualRows.map(virtualRow => {
                    const rIdx = virtualRow.index;
                    const row = activeResult.rows[rIdx];
                    if (!row) return null;
                    const isSelected = selectedRowIndices.has(rIdx);
                    const isDeleted = deletedRowIndices.has(rIdx);

                    let rowBgClass = 'hover:bg-slate-50 dark:hover:bg-[#1a1d22]';
                    if (isDeleted) {
                      rowBgClass = isSelected
                        ? '!bg-rose-200/90 dark:!bg-rose-950/70 border-l-4 !border-l-rose-500 !text-rose-950 dark:!text-rose-200 line-through font-semibold shadow-sm'
                        : '!bg-rose-100/70 dark:!bg-rose-950/40 border-l-4 !border-l-rose-500/70 !text-rose-900 dark:!text-rose-300 line-through';
                    } else if (isSelected) {
                      rowBgClass = '!bg-blue-100/70 dark:!bg-[#1a365d] border-l-4 !border-l-blue-500 font-semibold text-slate-900 dark:text-white shadow-sm';
                    }

                    return (
                      <tr
                        key={virtualRow.key}
                        onClick={e => handleRowSelect(rIdx, e)}
                        className={`border-b border-slate-200/80 dark:border-[#24272e] h-7 cursor-pointer transition-colors ${rowBgClass}`}
                      >
                        <td
                          className="w-8 px-2 py-1 text-center border-r border-slate-200 dark:border-[#2c313a] select-none"
                          onClick={e => handleToggleRowCheckbox(rIdx, e)}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            className="rounded border-slate-300 dark:border-[#3e4451] accent-blue-600 cursor-pointer align-middle"
                          />
                        </td>
                        <td className="w-12 px-3 py-1 text-center text-slate-400 dark:text-gray-500 border-r border-slate-200 dark:border-[#2c313a] text-[10px] select-none">
                          {rIdx + 1}
                        </td>
                        {activeResult.columns.map((c, colIdx) => {
                          const cellKey = `${activeResultTab}_${rIdx}_${c.name}`;
                          const isEdited = editedCells.has(cellKey);
                          const isEditing = editingCell?.rowIdx === rIdx && editingCell?.colName === c.name;
                          const val = row[c.name];
                          const fkInfo = fkMap.get(c.name);
                          const hasFk = Boolean(fkInfo && val !== null && val !== undefined && String(val).trim() !== '');

                          const handleFkClick = (e: React.MouseEvent) => {
                            e.stopPropagation();
                            if (fkInfo && onNavigateToForeignKey && val !== null && val !== undefined) {
                              const targetSchema = schema || (session.driver === 'postgres' ? (session.schema || 'public') : (session.database || ''));
                              onNavigateToForeignKey(fkInfo.foreignTable, targetSchema, fkInfo.foreignColumn, val);
                            }
                          };

                          let cellClass = `px-3 py-1 border-r border-slate-200/80 dark:border-[#24272e] truncate max-w-sm group ${
                            isEdited ? 'row-modified font-semibold text-amber-600 dark:text-amber-300 ' : ''
                          } ${hasFk ? 'cursor-pointer' : 'cursor-text'}`;
                          if (isEditing) cellClass += 'cell-editing p-0';

                          return (
                            <td
                              key={`${rIdx}_${colIdx}_${c.name}`}
                              onClick={(e) => {
                                if ((e.metaKey || e.ctrlKey) && hasFk) {
                                  handleFkClick(e);
                                  return;
                                }
                                handleRowSelect(rIdx, e);
                              }}
                              onDoubleClick={() => handleStartCellEdit(rIdx, c.name, val)}
                              onContextMenu={(e) => handleCellContextMenu(e, rIdx, c, val)}
                              className={cellClass}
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
                                      <span className="text-slate-400 dark:text-gray-600 italic">NULL</span>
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
                                        {formatCellDisplay(val, c.databaseType)}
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
                      <td colSpan={activeResult.columns.length + 2} style={{ height: `${paddingBottom}px` }} />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4 m-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50 rounded-lg text-emerald-950 dark:text-emerald-300 font-mono text-xs shadow-sm">
              <div className="font-bold flex items-center space-x-2 text-emerald-900 dark:text-emerald-300">
                <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Query executed successfully!</span>
              </div>
              <div className="text-[11px] text-emerald-800/90 dark:text-emerald-300/80 mt-1">
                Rows affected: {activeResult.rowsAffected} • Last insert ID: {activeResult.lastInsertId} • Execution time: {activeResult.executionTimeMs}ms
              </div>
            </div>
          )}
        </div>

        {/* Row Inspector Drawer */}
        {showInspector && activeResult && activeResult.rows && activeResult.rows.length > 0 && (
          <RowInspector
            row={selectedRow}
            columns={inspectorColumns}
            onClose={() => setShowInspector(false)}
          />
        )}
      </div>

      </div>

      {/* Cell Context Menu (Right Click) */}
      <CellContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onSetValue={handleSetContextValue}
      />

      {/* Save Query Modal */}
      {isSaveQueryModalOpen && (
        <SaveQueryModal
          isOpen={isSaveQueryModalOpen}
          onClose={() => setIsSaveQueryModalOpen(false)}
          querySql={code}
          driver={session.driver}
          databaseName={session.database || ''}
          onSaved={() => {
            setSavedQueriesCount(prev => prev + 1);
            setEditSuccessMsg('Query saved successfully!');
            setTimeout(() => setEditSuccessMsg(null), 3000);
          }}
        />
      )}

      {/* Saved Queries Library Modal */}
      {isSavedQueriesModalOpen && (
        <SavedQueriesModal
          isOpen={isSavedQueriesModalOpen}
          onClose={() => setIsSavedQueriesModalOpen(false)}
          currentDriver={session.driver}
          currentDatabase={session.database}
          onSelectQuery={sql => {
            handleCodeChange(sql);
          }}
          onQueriesCountChange={count => setSavedQueriesCount(count)}
        />
      )}
    </div>

  );
};
