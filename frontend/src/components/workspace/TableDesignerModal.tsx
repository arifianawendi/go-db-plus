import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import {
  Table,
  Plus,
  Trash2,
  Key,
  ShieldAlert,
  Code2,
  Check,
  AlertCircle,
  X,
  Play,
  RotateCcw,
  Layers,
  Link,
  Sliders
} from 'lucide-react';
import { Select } from '../common/Select';

export interface ColumnDraft {
  id: string;
  name: string;
  originalName?: string;
  dataType: string;
  length?: string;
  isNullable: boolean;
  isPrimaryKey: boolean;
  isAutoIncrement: boolean;
  defaultValue: string;
  comment: string;
  isNew?: boolean;
  isDeleted?: boolean;
  isModified?: boolean;
}

export interface IndexDraft {
  id: string;
  name: string;
  columns: string; // Comma-separated column names
  indexType: string; // BTREE, HASH, FULLTEXT, UNIQUE
  isUnique: boolean;
  isNew?: boolean;
  isDeleted?: boolean;
}

export interface ForeignKeyDraft {
  id: string;
  name: string;
  columnName: string;
  foreignTable: string;
  foreignColumn: string;
  onUpdate: string;
  onDelete: string;
  isNew?: boolean;
  isDeleted?: boolean;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  schema: string;
  mode: 'create' | 'alter';
  initialTable?: string;
  existingStructure?: domain.TableStructure | null;
  onSuccess?: (tableName: string) => void;
}

const COMMON_TYPES_MYSQL = [
  'INT', 'BIGINT', 'SMALLINT', 'TINYINT', 'TINYINT(1)',
  'VARCHAR(255)', 'VARCHAR(100)', 'VARCHAR(50)', 'CHAR(36)', 'TEXT', 'LONGTEXT',
  'DECIMAL(10,2)', 'DOUBLE', 'FLOAT',
  'BOOLEAN', 'DATETIME', 'TIMESTAMP', 'DATE', 'TIME', 'JSON'
];

const COMMON_TYPES_PG = [
  'INTEGER', 'BIGINT', 'SMALLINT', 'SERIAL', 'BIGSERIAL',
  'VARCHAR(255)', 'VARCHAR(100)', 'TEXT', 'UUID',
  'NUMERIC(10,2)', 'DOUBLE PRECISION', 'REAL',
  'BOOLEAN', 'TIMESTAMP', 'TIMESTAMPTZ', 'DATE', 'TIME', 'JSONB', 'JSON'
];

export const TableDesignerModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  schema,
  mode,
  initialTable = '',
  existingStructure,
  onSuccess,
}) => {
  const isPG = session.driver === 'postgres';
  const dataTypes = isPG ? COMMON_TYPES_PG : COMMON_TYPES_MYSQL;

  const [tableName, setTableName] = useState(initialTable);
  const [activeTab, setActiveTab] = useState<'columns' | 'indexes' | 'foreign_keys' | 'sql'>('columns');
  const [columns, setColumns] = useState<ColumnDraft[]>([]);
  const [indexes, setIndexes] = useState<IndexDraft[]>([]);
  const [foreignKeys, setForeignKeys] = useState<ForeignKeyDraft[]>([]);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Initialize data on open
  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setTableName(initialTable || (mode === 'create' ? 'new_table' : ''));

    if (mode === 'alter' && existingStructure) {
      // Map existing columns
      const loadedCols: ColumnDraft[] = (existingStructure.columns || []).map((c, i) => ({
        id: `col_${i}_${c.name}`,
        name: c.name,
        originalName: c.name,
        dataType: (c.formattedType || c.dataType || 'VARCHAR(255)').toUpperCase(),
        isNullable: c.isNullable,
        isPrimaryKey: c.isPrimaryKey,
        isAutoIncrement: c.extra?.toLowerCase().includes('auto_increment') ?? false,
        defaultValue: c.defaultValue || '',
        comment: c.comment || '',
      }));
      setColumns(loadedCols);

      // Map existing indexes
      const loadedIdxs: IndexDraft[] = (existingStructure.indexes || [])
        .filter(idx => !idx.isPrimary) // Primary key is handled in columns
        .map((idx, i) => ({
          id: `idx_${i}_${idx.name}`,
          name: idx.name,
          columns: (idx.columns || []).join(', '),
          indexType: idx.indexType || 'BTREE',
          isUnique: idx.isUnique,
        }));
      setIndexes(loadedIdxs);

      // Map existing foreign keys
      const loadedFKs: ForeignKeyDraft[] = (existingStructure.foreignKeys || []).map((fk, i) => ({
        id: `fk_${i}_${fk.name}`,
        name: fk.name,
        columnName: fk.columnName,
        foreignTable: fk.foreignTable,
        foreignColumn: fk.foreignColumn,
        onUpdate: fk.onUpdate || 'NO ACTION',
        onDelete: fk.onDelete || 'NO ACTION',
      }));
      setForeignKeys(loadedFKs);
    } else {
      // New Table Defaults
      setColumns([
        {
          id: 'col_id',
          name: 'id',
          dataType: isPG ? 'BIGSERIAL' : 'BIGINT',
          isNullable: false,
          isPrimaryKey: true,
          isAutoIncrement: !isPG,
          defaultValue: '',
          comment: '',
          isNew: true,
        },
        {
          id: 'col_created_at',
          name: 'created_at',
          dataType: isPG ? 'TIMESTAMPTZ' : 'DATETIME',
          isNullable: false,
          isPrimaryKey: false,
          isAutoIncrement: false,
          defaultValue: isPG ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP',
          comment: '',
          isNew: true,
        }
      ]);
      setIndexes([]);
      setForeignKeys([]);
    }
  }, [isOpen, mode, initialTable, existingStructure, isPG]);

  if (!isOpen) return null;

  // Add new column draft
  const handleAddColumn = () => {
    const newId = `new_col_${Date.now()}`;
    setColumns(prev => [
      ...prev,
      {
        id: newId,
        name: `column_${prev.length + 1}`,
        dataType: isPG ? 'VARCHAR(255)' : 'VARCHAR(255)',
        isNullable: true,
        isPrimaryKey: false,
        isAutoIncrement: false,
        defaultValue: '',
        comment: '',
        isNew: true,
      }
    ]);
  };

  // Update column draft
  const handleUpdateColumn = (id: string, updates: Partial<ColumnDraft>) => {
    setColumns(prev =>
      prev.map(col => {
        if (col.id === id) {
          return { ...col, ...updates, isModified: true };
        }
        return col;
      })
    );
  };

  // Delete column draft
  const handleDeleteColumn = (id: string) => {
    setColumns(prev => {
      if (mode === 'create') {
        return prev.filter(c => c.id !== id);
      }
      return prev.map(c => {
        if (c.id === id) {
          if (c.isNew) return null; // Drop immediately
          return { ...c, isDeleted: !c.isDeleted };
        }
        return c;
      }).filter(Boolean) as ColumnDraft[];
    });
  };

  // Add index draft
  const handleAddIndex = () => {
    const colName = columns.find(c => !c.isDeleted)?.name || 'id';
    setIndexes(prev => [
      ...prev,
      {
        id: `new_idx_${Date.now()}`,
        name: `idx_${tableName}_${colName}`,
        columns: colName,
        indexType: 'BTREE',
        isUnique: false,
        isNew: true,
      }
    ]);
  };

  const handleUpdateIndex = (id: string, updates: Partial<IndexDraft>) => {
    setIndexes(prev =>
      prev.map(idx => (idx.id === id ? { ...idx, ...updates } : idx))
    );
  };

  const handleDeleteIndex = (id: string) => {
    setIndexes(prev => {
      if (mode === 'create') {
        return prev.filter(idx => idx.id !== id);
      }
      return prev.map(idx => {
        if (idx.id === id) {
          if (idx.isNew) return null;
          return { ...idx, isDeleted: !idx.isDeleted };
        }
        return idx;
      }).filter(Boolean) as IndexDraft[];
    });
  };

  // Add Foreign Key draft
  const handleAddForeignKey = () => {
    const colName = columns.find(c => !c.isDeleted)?.name || 'user_id';
    setForeignKeys(prev => [
      ...prev,
      {
        id: `new_fk_${Date.now()}`,
        name: `fk_${tableName}_${colName}`,
        columnName: colName,
        foreignTable: '',
        foreignColumn: 'id',
        onUpdate: 'NO ACTION',
        onDelete: 'CASCADE',
        isNew: true,
      }
    ]);
  };

  const handleUpdateForeignKey = (id: string, updates: Partial<ForeignKeyDraft>) => {
    setForeignKeys(prev =>
      prev.map(fk => (fk.id === id ? { ...fk, ...updates } : fk))
    );
  };

  const handleDeleteForeignKey = (id: string) => {
    setForeignKeys(prev => {
      if (mode === 'create') {
        return prev.filter(fk => fk.id !== id);
      }
      return prev.map(fk => {
        if (fk.id === id) {
          if (fk.isNew) return null;
          return { ...fk, isDeleted: !fk.isDeleted };
        }
        return fk;
      }).filter(Boolean) as ForeignKeyDraft[];
    });
  };

  // Generate DDL Queries for Create or Alter Table
  const generateDDL = (): string => {
    const qName = (name: string) => isPG ? `"${name}"` : `\`${name}\``;
    const fullTable = schema ? `${qName(schema)}.${qName(tableName)}` : qName(tableName);

    if (mode === 'create') {
      const activeCols = columns.filter(c => !c.isDeleted);
      const colDefs: string[] = [];
      const primaryKeys: string[] = [];

      for (const col of activeCols) {
        let def = `  ${qName(col.name)} ${col.dataType}`;
        if (!col.isNullable) def += ' NOT NULL';
        if (col.isAutoIncrement) {
          if (!isPG) def += ' AUTO_INCREMENT';
        }
        if (col.defaultValue && col.defaultValue.trim() !== '') {
          def += ` DEFAULT ${col.defaultValue}`;
        }
        if (!isPG && col.comment) {
          def += ` COMMENT '${col.comment.replace(/'/g, "\\'")}'`;
        }
        colDefs.push(def);
        if (col.isPrimaryKey) {
          primaryKeys.push(qName(col.name));
        }
      }

      if (primaryKeys.length > 0) {
        colDefs.push(`  PRIMARY KEY (${primaryKeys.join(', ')})`);
      }

      // Foreign keys in CREATE TABLE
      for (const fk of foreignKeys.filter(f => !f.isDeleted && f.foreignTable && f.columnName)) {
        colDefs.push(
          `  CONSTRAINT ${qName(fk.name)} FOREIGN KEY (${qName(fk.columnName)}) REFERENCES ${qName(fk.foreignTable)} (${qName(fk.foreignColumn)}) ON DELETE ${fk.onDelete} ON UPDATE ${fk.onUpdate}`
        );
      }

      let ddl = `CREATE TABLE ${fullTable} (\n${colDefs.join(',\n')}\n)`;
      if (!isPG) {
        ddl += ` ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`;
      } else {
        ddl += `;`;
      }

      // Standalone Indexes
      const activeIdxs = indexes.filter(idx => !idx.isDeleted && idx.name && idx.columns);
      for (const idx of activeIdxs) {
        const uniqueStr = idx.isUnique ? 'UNIQUE ' : '';
        const colsFormatted = idx.columns
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
          .map(qName)
          .join(', ');
        ddl += `\nCREATE ${uniqueStr}INDEX ${qName(idx.name)} ON ${fullTable} (${colsFormatted});`;
      }

      return ddl;
    }

    // ALTER TABLE Mode
    const statements: string[] = [];

    // Columns to drop
    for (const col of columns.filter(c => c.isDeleted && !c.isNew)) {
      statements.push(`ALTER TABLE ${fullTable} DROP COLUMN ${qName(col.originalName || col.name)};`);
    }

    // Columns to add
    for (const col of columns.filter(c => c.isNew && !c.isDeleted)) {
      let def = `${qName(col.name)} ${col.dataType}`;
      if (!col.isNullable) def += ' NOT NULL';
      if (col.isAutoIncrement && !isPG) def += ' AUTO_INCREMENT';
      if (col.defaultValue) def += ` DEFAULT ${col.defaultValue}`;
      statements.push(`ALTER TABLE ${fullTable} ADD COLUMN ${def};`);
    }

    // Columns modified
    for (const col of columns.filter(c => !c.isNew && !c.isDeleted && c.isModified)) {
      if (isPG) {
        if (col.originalName && col.originalName !== col.name) {
          statements.push(`ALTER TABLE ${fullTable} RENAME COLUMN ${qName(col.originalName)} TO ${qName(col.name)};`);
        }
        statements.push(`ALTER TABLE ${fullTable} ALTER COLUMN ${qName(col.name)} TYPE ${col.dataType};`);
        if (col.isNullable) {
          statements.push(`ALTER TABLE ${fullTable} ALTER COLUMN ${qName(col.name)} DROP NOT NULL;`);
        } else {
          statements.push(`ALTER TABLE ${fullTable} ALTER COLUMN ${qName(col.name)} SET NOT NULL;`);
        }
      } else {
        // MySQL MODIFY COLUMN or CHANGE COLUMN
        const targetCol = col.originalName && col.originalName !== col.name 
          ? `CHANGE COLUMN ${qName(col.originalName)} ${qName(col.name)}`
          : `MODIFY COLUMN ${qName(col.name)}`;
        let def = `${targetCol} ${col.dataType}`;
        if (!col.isNullable) def += ' NOT NULL';
        if (col.isAutoIncrement) def += ' AUTO_INCREMENT';
        if (col.defaultValue) def += ` DEFAULT ${col.defaultValue}`;
        statements.push(`ALTER TABLE ${fullTable} ${def};`);
      }
    }

    // Dropped Indexes
    for (const idx of indexes.filter(i => i.isDeleted && !i.isNew)) {
      if (isPG) {
        statements.push(`DROP INDEX IF EXISTS ${qName(idx.name)};`);
      } else {
        statements.push(`ALTER TABLE ${fullTable} DROP INDEX ${qName(idx.name)};`);
      }
    }

    // Added Indexes
    for (const idx of indexes.filter(i => i.isNew && !i.isDeleted && i.name && i.columns)) {
      const uniqueStr = idx.isUnique ? 'UNIQUE ' : '';
      const colsFormatted = idx.columns
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(qName)
        .join(', ');
      statements.push(`CREATE ${uniqueStr}INDEX ${qName(idx.name)} ON ${fullTable} (${colsFormatted});`);
    }

    // Dropped Foreign Keys
    for (const fk of foreignKeys.filter(f => f.isDeleted && !f.isNew)) {
      if (isPG) {
        statements.push(`ALTER TABLE ${fullTable} DROP CONSTRAINT IF EXISTS ${qName(fk.name)};`);
      } else {
        statements.push(`ALTER TABLE ${fullTable} DROP FOREIGN KEY ${qName(fk.name)};`);
      }
    }

    // Added Foreign Keys
    for (const fk of foreignKeys.filter(f => f.isNew && !f.isDeleted && f.foreignTable && f.columnName)) {
      statements.push(
        `ALTER TABLE ${fullTable} ADD CONSTRAINT ${qName(fk.name)} FOREIGN KEY (${qName(fk.columnName)}) REFERENCES ${qName(fk.foreignTable)} (${qName(fk.foreignColumn)}) ON DELETE ${fk.onDelete} ON UPDATE ${fk.onUpdate};`
      );
    }

    return statements.length > 0 ? statements.join('\n') : '-- No changes detected.';
  };

  // Execute Generated DDL
  const handleExecute = async () => {
    const ddl = generateDDL().trim();
    if (!ddl || ddl.startsWith('--')) {
      setErrorMsg('No DDL statements to execute.');
      return;
    }

    setIsExecuting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const results = await QueryHandler.ExecuteQuery(session.sessionId, ddl);
      for (const res of results) {
        if (res.error) {
          throw new Error(res.error);
        }
      }
      setSuccessMsg('Table structure updated successfully!');
      setTimeout(() => {
        if (onSuccess) onSuccess(tableName);
        onClose();
      }, 1000);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div 
        className="w-full max-w-5xl h-[88vh] bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Top Header */}
        <div className="px-5 py-3 border-b border-[#2c313a] bg-[#141619] flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center shadow-sm">
              <Table className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-white flex items-center space-x-2">
                <span>{mode === 'create' ? 'Create New Table' : `Design Table: ${initialTable}`}</span>
                <span className={`text-[10px] uppercase font-mono px-1.5 py-0.5 rounded border font-semibold ${
                  session.driver === 'postgres'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300'
                    : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                }`}>
                  {session.driver}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">
                Schema: <span className="text-slate-900 dark:text-gray-200 font-semibold">{schema}</span>
              </div>
            </div>
          </div>

          {/* Close button */}
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Table Name Input (for Create mode or Rename) */}
        <div className="px-5 py-2.5 bg-[#16181c] border-b border-[#2c313a] flex items-center space-x-4">
          <label className="text-xs font-semibold text-gray-400 whitespace-nowrap">Table Name:</label>
          <input
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            value={tableName}
            disabled={mode === 'alter'}
            onChange={e => setTableName(e.target.value)}
            placeholder="table_name"
            className="w-72 bg-[#121417] border border-[#2c313a] rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-blue-500 disabled:opacity-60"
          />

          {/* Tabs Navigation */}
          <div className="flex-1 flex justify-end space-x-1">
            <button
              onClick={() => setActiveTab('columns')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center space-x-1.5 ${
                activeTab === 'columns' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white hover:bg-[#20242b]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Columns ({columns.filter(c => !c.isDeleted).length})</span>
            </button>
            <button
              onClick={() => setActiveTab('indexes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center space-x-1.5 ${
                activeTab === 'indexes' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white hover:bg-[#20242b]'
              }`}
            >
              <Key className="w-3.5 h-3.5" />
              <span>Indexes ({indexes.filter(i => !i.isDeleted).length})</span>
            </button>
            <button
              onClick={() => setActiveTab('foreign_keys')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center space-x-1.5 ${
                activeTab === 'foreign_keys' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white hover:bg-[#20242b]'
              }`}
            >
              <Link className="w-3.5 h-3.5" />
              <span>Foreign Keys ({foreignKeys.filter(f => !f.isDeleted).length})</span>
            </button>
            <button
              onClick={() => setActiveTab('sql')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center space-x-1.5 ${
                activeTab === 'sql' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white hover:bg-[#20242b]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>SQL Preview</span>
            </button>
          </div>
        </div>

        {/* Tab Content Area */}
        <div className="flex-1 overflow-auto p-4 bg-[#131518]">
          {/* COLUMNS TAB */}
          {activeTab === 'columns' && (
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-400 font-mono">Define table columns, types, keys, and defaults</span>
                <button
                  onClick={handleAddColumn}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center space-x-1.5 transition shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Column</span>
                </button>
              </div>

              <div className="border border-[#2c313a] rounded-xl overflow-x-auto bg-[#181b1f] shadow-lg">
                <table className="w-full border-collapse text-left font-mono text-xs">
                  <thead className="bg-[#141619] border-b border-[#2c313a] text-gray-400 text-[11px]">
                    <tr>
                      <th className="px-3 py-2 w-10 text-center">#</th>
                      <th className="px-3 py-2">Column Name</th>
                      <th className="px-3 py-2 w-48">Type</th>
                      <th className="px-3 py-2 w-16 text-center">Nullable</th>
                      <th className="px-3 py-2 w-16 text-center">PK</th>
                      <th className="px-3 py-2 w-16 text-center">A.I.</th>
                      <th className="px-3 py-2 w-36">Default</th>
                      <th className="px-3 py-2 w-36">Comment</th>
                      <th className="px-3 py-2 w-12 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#20242b]">
                    {columns.map((col, idx) => (
                      <tr 
                        key={col.id} 
                        className={`hover:bg-[#1e2229] transition ${col.isDeleted ? 'opacity-40 bg-rose-950/20 line-through' : ''}`}
                      >
                        <td className="px-3 py-2 text-center text-gray-500 text-[10px]">{idx + 1}</td>
                        
                        {/* Name */}
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            autoComplete="off"
                            value={col.name}
                            disabled={col.isDeleted}
                            onChange={e => handleUpdateColumn(col.id, { name: e.target.value })}
                            className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-white text-xs focus:border-blue-500 focus:outline-none"
                            placeholder="column_name"
                          />
                        </td>

                        {/* Data Type */}
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            list={`types-list-${col.id}`}
                            value={col.dataType}
                            disabled={col.isDeleted}
                            onChange={e => handleUpdateColumn(col.id, { dataType: e.target.value.toUpperCase() })}
                            className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-blue-400 text-xs focus:border-blue-500 focus:outline-none"
                            placeholder="TYPE"
                          />
                          <datalist id={`types-list-${col.id}`}>
                            {dataTypes.map(t => <option key={t} value={t} />)}
                          </datalist>
                        </td>

                        {/* Nullable */}
                        <td className="px-3 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={col.isNullable}
                            disabled={col.isDeleted || col.isPrimaryKey}
                            onChange={e => handleUpdateColumn(col.id, { isNullable: e.target.checked })}
                            className="rounded border-[#2c313a] bg-[#121417] text-blue-600 focus:ring-0 cursor-pointer"
                          />
                        </td>

                        {/* Primary Key */}
                        <td className="px-3 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={col.isPrimaryKey}
                            disabled={col.isDeleted}
                            onChange={e => {
                              const checked = e.target.checked;
                              handleUpdateColumn(col.id, {
                                isPrimaryKey: checked,
                                isNullable: checked ? false : col.isNullable,
                              });
                            }}
                            className="rounded border-[#2c313a] bg-[#121417] text-amber-500 focus:ring-0 cursor-pointer"
                          />
                        </td>

                        {/* Auto Increment */}
                        <td className="px-3 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={col.isAutoIncrement}
                            disabled={col.isDeleted || isPG}
                            onChange={e => handleUpdateColumn(col.id, { isAutoIncrement: e.target.checked })}
                            className="rounded border-[#2c313a] bg-[#121417] text-emerald-500 focus:ring-0 cursor-pointer"
                            title={isPG ? 'Use SERIAL or BIGSERIAL in Postgres' : 'Auto Increment'}
                          />
                        </td>

                        {/* Default Value */}
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            value={col.defaultValue}
                            disabled={col.isDeleted}
                            onChange={e => handleUpdateColumn(col.id, { defaultValue: e.target.value })}
                            className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-gray-300 text-xs focus:border-blue-500 focus:outline-none"
                            placeholder="NULL"
                          />
                        </td>

                        {/* Comment */}
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            value={col.comment}
                            disabled={col.isDeleted}
                            onChange={e => handleUpdateColumn(col.id, { comment: e.target.value })}
                            className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-gray-400 text-xs focus:border-blue-500 focus:outline-none"
                            placeholder="Comment"
                          />
                        </td>

                        {/* Action */}
                        <td className="px-3 py-1.5 text-center">
                          <button
                            onClick={() => handleDeleteColumn(col.id)}
                            className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-rose-950/30 transition"
                            title={col.isDeleted ? 'Restore Column' : 'Delete Column'}
                          >
                            {col.isDeleted ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* INDEXES TAB */}
          {activeTab === 'indexes' && (
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-400 font-mono">Manage secondary, unique, and search indexes</span>
                <button
                  onClick={handleAddIndex}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center space-x-1.5 transition shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Index</span>
                </button>
              </div>

              <div className="border border-[#2c313a] rounded-xl overflow-x-auto bg-[#181b1f] shadow-lg">
                <table className="w-full border-collapse text-left font-mono text-xs">
                  <thead className="bg-[#141619] border-b border-[#2c313a] text-gray-400 text-[11px]">
                    <tr>
                      <th className="px-3 py-2 w-10 text-center">#</th>
                      <th className="px-3 py-2">Index Name</th>
                      <th className="px-3 py-2">Columns (comma-separated)</th>
                      <th className="px-3 py-2 w-32">Index Type</th>
                      <th className="px-3 py-2 w-20 text-center">Unique</th>
                      <th className="px-3 py-2 w-12 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#20242b]">
                    {indexes.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                          No indexes defined. Click "Add Index" to create one.
                        </td>
                      </tr>
                    ) : (
                      indexes.map((idx, i) => (
                        <tr 
                          key={idx.id} 
                          className={`hover:bg-[#1e2229] transition ${idx.isDeleted ? 'opacity-40 bg-rose-950/20 line-through' : ''}`}
                        >
                          <td className="px-3 py-2 text-center text-gray-500 text-[10px]">{i + 1}</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={idx.name}
                              disabled={idx.isDeleted}
                              onChange={e => handleUpdateIndex(idx.id, { name: e.target.value })}
                              className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-white text-xs focus:border-blue-500 focus:outline-none"
                              placeholder="idx_name"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={idx.columns}
                              disabled={idx.isDeleted}
                              onChange={e => handleUpdateIndex(idx.id, { columns: e.target.value })}
                              className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-blue-400 text-xs focus:border-blue-500 focus:outline-none"
                              placeholder="col1, col2"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <Select
                              sizeVariant="sm"
                              value={idx.indexType}
                              disabled={idx.isDeleted}
                              onChange={e => handleUpdateIndex(idx.id, { indexType: e.target.value })}
                              options={[
                                { value: 'BTREE', label: 'BTREE' },
                                { value: 'HASH', label: 'HASH' },
                                ...(!isPG ? [
                                  { value: 'FULLTEXT', label: 'FULLTEXT' },
                                  { value: 'SPATIAL', label: 'SPATIAL' },
                                ] : []),
                              ]}
                            />
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={idx.isUnique}
                              disabled={idx.isDeleted}
                              onChange={e => handleUpdateIndex(idx.id, { isUnique: e.target.checked })}
                              className="rounded border-[#2c313a] bg-[#121417] text-emerald-500 focus:ring-0 cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            <button
                              onClick={() => handleDeleteIndex(idx.id)}
                              className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-rose-950/30 transition"
                            >
                              {idx.isDeleted ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* FOREIGN KEYS TAB */}
          {activeTab === 'foreign_keys' && (
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-400 font-mono">Enforce relational integrity and cascade rules</span>
                <button
                  onClick={handleAddForeignKey}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center space-x-1.5 transition shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Foreign Key</span>
                </button>
              </div>

              <div className="border border-[#2c313a] rounded-xl overflow-x-auto bg-[#181b1f] shadow-lg">
                <table className="w-full border-collapse text-left font-mono text-xs">
                  <thead className="bg-[#141619] border-b border-[#2c313a] text-gray-400 text-[11px]">
                    <tr>
                      <th className="px-3 py-2 w-10 text-center">#</th>
                      <th className="px-3 py-2">Constraint Name</th>
                      <th className="px-3 py-2">Column</th>
                      <th className="px-3 py-2">Referenced Table</th>
                      <th className="px-3 py-2">Referenced Column</th>
                      <th className="px-3 py-2 w-28">On Update</th>
                      <th className="px-3 py-2 w-28">On Delete</th>
                      <th className="px-3 py-2 w-12 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#20242b]">
                    {foreignKeys.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                          No foreign keys defined. Click "Add Foreign Key" to add one.
                        </td>
                      </tr>
                    ) : (
                      foreignKeys.map((fk, i) => (
                        <tr 
                          key={fk.id} 
                          className={`hover:bg-[#1e2229] transition ${fk.isDeleted ? 'opacity-40 bg-rose-950/20 line-through' : ''}`}
                        >
                          <td className="px-3 py-2 text-center text-gray-500 text-[10px]">{i + 1}</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={fk.name}
                              disabled={fk.isDeleted}
                              onChange={e => handleUpdateForeignKey(fk.id, { name: e.target.value })}
                              className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-white text-xs focus:border-blue-500 focus:outline-none"
                              placeholder="fk_name"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={fk.columnName}
                              disabled={fk.isDeleted}
                              onChange={e => handleUpdateForeignKey(fk.id, { columnName: e.target.value })}
                              className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-blue-400 text-xs focus:border-blue-500 focus:outline-none"
                              placeholder="column_name"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={fk.foreignTable}
                              disabled={fk.isDeleted}
                              onChange={e => handleUpdateForeignKey(fk.id, { foreignTable: e.target.value })}
                              className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-emerald-400 text-xs focus:border-blue-500 focus:outline-none"
                              placeholder="target_table"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={fk.foreignColumn}
                              disabled={fk.isDeleted}
                              onChange={e => handleUpdateForeignKey(fk.id, { foreignColumn: e.target.value })}
                              className="w-full bg-[#121417] border border-[#2c313a] rounded px-2 py-1 text-gray-200 text-xs focus:border-blue-500 focus:outline-none"
                              placeholder="id"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <Select
                              sizeVariant="sm"
                              value={fk.onUpdate}
                              disabled={fk.isDeleted}
                              onChange={e => handleUpdateForeignKey(fk.id, { onUpdate: e.target.value })}
                              options={[
                                { value: 'NO ACTION', label: 'NO ACTION' },
                                { value: 'CASCADE', label: 'CASCADE' },
                                { value: 'SET NULL', label: 'SET NULL' },
                                { value: 'RESTRICT', label: 'RESTRICT' },
                              ]}
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <Select
                              sizeVariant="sm"
                              value={fk.onDelete}
                              disabled={fk.isDeleted}
                              onChange={e => handleUpdateForeignKey(fk.id, { onDelete: e.target.value })}
                              options={[
                                { value: 'NO ACTION', label: 'NO ACTION' },
                                { value: 'CASCADE', label: 'CASCADE' },
                                { value: 'SET NULL', label: 'SET NULL' },
                                { value: 'RESTRICT', label: 'RESTRICT' },
                              ]}
                            />
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            <button
                              onClick={() => handleDeleteForeignKey(fk.id)}
                              className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-rose-950/30 transition"
                            >
                              {fk.isDeleted ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SQL PREVIEW TAB */}
          {activeTab === 'sql' && (
            <div className="space-y-3 h-full flex flex-col">
              <span className="text-xs text-gray-400 font-mono">Live Generated DDL Statements:</span>
              <pre className="flex-1 p-4 rounded-xl bg-[#0f1114] border border-[#2c313a] font-mono text-xs text-blue-300 overflow-auto select-text leading-relaxed whitespace-pre-wrap">
                {generateDDL()}
              </pre>
            </div>
          )}
        </div>

        {/* Status / Error Toast Bar */}
        {errorMsg && (
          <div className="px-5 py-2.5 bg-rose-950/80 border-t border-rose-800 text-rose-200 text-xs font-mono flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-white">✕</button>
          </div>
        )}

        {successMsg && (
          <div className="px-5 py-2 bg-emerald-950/80 border-t border-emerald-800 text-emerald-200 text-xs font-mono flex items-center space-x-2">
            <Check className="w-4 h-4 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Modal Bottom Actions */}
        <div className="px-5 py-3 border-t border-[#2c313a] bg-[#141619] flex items-center justify-between">
          <button
            onClick={() => {
              const ddl = generateDDL();
              navigator.clipboard.writeText(ddl);
              setSuccessMsg('DDL copied to clipboard!');
              setTimeout(() => setSuccessMsg(null), 2000);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-300 text-xs font-medium transition"
          >
            Copy DDL
          </button>

          <div className="flex items-center space-x-2.5">
            <button
              onClick={onClose}
              disabled={isExecuting}
              className="px-4 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-300 text-xs font-medium transition"
            >
              Cancel
            </button>
            <button
              onClick={handleExecute}
              disabled={isExecuting || !tableName.trim()}
              className="px-5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center space-x-1.5 transition shadow-md disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isExecuting ? 'Executing...' : mode === 'create' ? 'Create Table' : 'Apply Changes'}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
