import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import { Key, ShieldAlert, RefreshCw, Layers, Database, Sliders, Edit3, Edit2, Trash2 } from 'lucide-react';
import { TableDesignerModal } from './TableDesignerModal';
import { RenameTableModal, DropTableModal } from './TableActionModals';

interface Props {
  session: domain.SessionInfo;
  schema: string;
  tableName: string;
  onTableRenamed?: (oldName: string, newName: string) => void;
  onTableDropped?: (tableName: string) => void;
}

export const StructureView: React.FC<Props> = ({
  session,
  schema,
  tableName,
  onTableRenamed,
  onTableDropped
}) => {
  const [structure, setStructure] = useState<domain.TableStructure | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeSection, setActiveSection] = useState<'columns' | 'indexes' | 'foreign_keys'>('columns');
  const [isDesignerOpen, setIsDesignerOpen] = useState(false);
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [isDropOpen, setIsDropOpen] = useState(false);

  const loadStructure = async () => {
    setIsLoading(true);
    try {
      const res = await SchemaHandler.GetTableStructure(session.sessionId, schema, tableName);
      setStructure(res);
    } catch (err) {
      console.error('Failed to load table structure:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadStructure();
  }, [session.sessionId, schema, tableName]);

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-[#131518] text-[#abb2bf] select-none text-xs overflow-hidden">
      
      {/* Structure Header Toolbar */}
      <div className="px-4 py-2 border-b border-[#2c313a] bg-[#181b1f] flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="flex border border-[#2c313a] rounded-lg p-0.5 bg-[#141619]">
            <button
              onClick={() => setActiveSection('columns')}
              className={`px-3 py-1 rounded text-xs font-medium transition ${
                activeSection === 'columns'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Columns ({structure?.columns?.length || 0})
            </button>
            <button
              onClick={() => setActiveSection('indexes')}
              className={`px-3 py-1 rounded text-xs font-medium transition ${
                activeSection === 'indexes'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Indexes ({structure?.indexes?.length || 0})
            </button>
            <button
              onClick={() => setActiveSection('foreign_keys')}
              className={`px-3 py-1 rounded text-xs font-medium transition ${
                activeSection === 'foreign_keys'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Foreign Keys ({structure?.foreignKeys?.length || 0})
            </button>
          </div>

          <button
            onClick={() => setIsDesignerOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-400 hover:bg-blue-600 hover:text-white transition flex items-center space-x-1.5 font-medium"
            title="Alter Table Structure, Indexes, and Foreign Keys"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Design Table</span>
          </button>

          <button
            onClick={() => setIsRenameOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200 hover:text-slate-900 dark:bg-[#282c34] dark:border-transparent dark:text-gray-300 dark:hover:text-white transition flex items-center space-x-1.5 font-medium"
            title="Rename Table"
          >
            <Edit2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>Rename</span>
          </button>

          <button
            onClick={() => setIsDropOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 hover:bg-rose-600 hover:text-white dark:bg-rose-950/30 dark:border-rose-800/50 dark:text-rose-300 transition flex items-center space-x-1.5 font-medium shadow-sm"
            title="Drop Table"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            <span>Drop</span>
          </button>

          <button
            onClick={loadStructure}
            disabled={isLoading}
            className="p-1.5 rounded text-gray-400 hover:text-white hover:bg-[#282c34] transition"
            title="Refresh Structure"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>

        {/* Table engine / collation info */}
        <div className="text-[11px] font-mono text-gray-400 flex items-center space-x-3">
          {structure?.engine && (
            <span>Engine: <span className="text-gray-200">{structure.engine}</span></span>
          )}
          {structure?.collation && (
            <span>Collation: <span className="text-gray-200">{structure.collation}</span></span>
          )}
        </div>
      </div>

      {isDesignerOpen && (
        <TableDesignerModal
          isOpen={isDesignerOpen}
          onClose={() => setIsDesignerOpen(false)}
          session={session}
          schema={schema}
          mode="alter"
          initialTable={tableName}
          existingStructure={structure}
          onSuccess={() => {
            loadStructure();
          }}
        />
      )}

      {isRenameOpen && (
        <RenameTableModal
          isOpen={isRenameOpen}
          onClose={() => setIsRenameOpen(false)}
          session={session}
          schema={schema}
          currentTableName={tableName}
          onSuccess={(newName) => {
            onTableRenamed?.(tableName, newName);
          }}
        />
      )}

      {isDropOpen && (
        <DropTableModal
          isOpen={isDropOpen}
          onClose={() => setIsDropOpen(false)}
          session={session}
          schema={schema}
          tableName={tableName}
          onSuccess={() => {
            onTableDropped?.(tableName);
          }}
        />
      )}

      {/* Structure Body with Smooth Horizontal & Vertical Scrolling */}
      <div className="flex-1 overflow-y-auto overflow-x-auto min-h-0 p-4 bg-[#131518]">
        {activeSection === 'columns' && (
          <div className="border border-[#2c313a] rounded-lg overflow-x-auto bg-[#181b1f] shadow-lg inline-block min-w-full align-middle">
            <table className="min-w-full whitespace-nowrap border-collapse text-left font-mono text-xs">
              <thead className="bg-[#141619] sticky top-0 z-10 border-b border-[#2c313a] text-gray-300">
                <tr>
                  <th className="px-3 py-2 border-r border-[#2c313a] w-12 text-center text-gray-500">#</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Column Name</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Data Type</th>
                  <th className="px-3 py-2 border-r border-[#2c313a] text-center w-20">Nullable</th>
                  <th className="px-3 py-2 border-r border-[#2c313a] text-center w-20">Key</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Default Value</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Comment</th>
                  <th className="px-3 py-2">Extra</th>
                </tr>
              </thead>
              <tbody>
                {structure?.columns?.map((col, idx) => (
                  <tr key={col.name} className="hover:bg-[#1f232b] border-b border-[#20242b] transition">
                    <td className="px-3 py-2 border-r border-[#2c313a] text-center text-gray-500 text-[10px]">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-2 border-r border-[#2c313a] font-semibold text-white flex items-center space-x-1.5">
                      {col.isPrimaryKey && <Key className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                      <span>{col.name}</span>
                    </td>
                    <td className="px-4 py-2 border-r border-[#2c313a] text-blue-400">
                      {col.formattedType || col.dataType}
                    </td>
                    <td className="px-3 py-2 border-r border-[#2c313a] text-center">
                      {col.isNullable ? (
                        <span className="text-emerald-400 font-bold">YES</span>
                      ) : (
                        <span className="text-gray-500">NO</span>
                      )}
                    </td>
                    <td className="px-3 py-2 border-r border-[#2c313a] text-center">
                      {col.isPrimaryKey ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-bold">PRI</span>
                      ) : (
                        <span className="text-gray-600">-</span>
                      )}
                    </td>
                    <td className="px-4 py-2 border-r border-[#2c313a] text-gray-300">
                      {col.defaultValue ? (
                        <span>{col.defaultValue}</span>
                      ) : (
                        <span className="text-gray-600 italic">NULL</span>
                      )}
                    </td>
                    <td className="px-4 py-2 border-r border-[#2c313a] text-gray-300">
                      {col.comment || '-'}
                    </td>
                    <td className="px-3 py-2 text-gray-400">
                      {col.extra || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeSection === 'indexes' && (
          <div className="border border-[#2c313a] rounded-lg overflow-x-auto bg-[#181b1f] shadow-lg inline-block min-w-full align-middle">
            <table className="min-w-full whitespace-nowrap border-collapse text-left font-mono text-xs">
              <thead className="bg-[#141619] sticky top-0 z-10 border-b border-[#2c313a] text-gray-300">
                <tr>
                  <th className="px-3 py-2 border-r border-[#2c313a] w-12 text-center text-gray-500">#</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Index Name</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Columns</th>
                  <th className="px-3 py-2 border-r border-[#2c313a] text-center w-24">Type</th>
                  <th className="px-3 py-2 border-r border-[#2c313a] text-center w-24">Unique</th>
                  <th className="px-3 py-2 text-center w-24">Primary</th>
                </tr>
              </thead>
              <tbody>
                {structure?.indexes?.map((idxInfo, i) => (
                  <tr key={idxInfo.name} className="hover:bg-[#1f232b] border-b border-[#20242b] transition">
                    <td className="px-3 py-2 border-r border-[#2c313a] text-center text-gray-500 text-[10px]">
                      {i + 1}
                    </td>
                    <td className="px-4 py-2 border-r border-[#2c313a] font-semibold text-white">
                      {idxInfo.name}
                    </td>
                    <td className="px-4 py-2 border-r border-[#2c313a] text-blue-400">
                      {idxInfo.columns?.join(', ')}
                    </td>
                    <td className="px-3 py-2 border-r border-[#2c313a] text-center text-gray-300">
                      {idxInfo.indexType || 'BTREE'}
                    </td>
                    <td className="px-3 py-2 border-r border-[#2c313a] text-center">
                      {idxInfo.isUnique ? (
                        <span className="text-emerald-400 font-bold">YES</span>
                      ) : (
                        <span className="text-gray-500">NO</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {idxInfo.isPrimary ? (
                        <span className="text-amber-400 font-bold">YES</span>
                      ) : (
                        <span className="text-gray-500">NO</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeSection === 'foreign_keys' && (
          <div className="border border-[#2c313a] rounded-lg overflow-x-auto bg-[#181b1f] shadow-lg inline-block min-w-full align-middle">
            <table className="min-w-full whitespace-nowrap border-collapse text-left font-mono text-xs">
              <thead className="bg-[#141619] sticky top-0 z-10 border-b border-[#2c313a] text-gray-300">
                <tr>
                  <th className="px-3 py-2 border-r border-[#2c313a] w-12 text-center text-gray-500">#</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Constraint Name</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Column</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Referenced Table</th>
                  <th className="px-4 py-2 border-r border-[#2c313a]">Referenced Column</th>
                  <th className="px-3 py-2 border-r border-[#2c313a]">On Update</th>
                  <th className="px-3 py-2">On Delete</th>
                </tr>
              </thead>
              <tbody>
                {structure?.foreignKeys?.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                      No Foreign Key constraints defined on this table.
                    </td>
                  </tr>
                ) : (
                  structure?.foreignKeys?.map((fk, i) => (
                    <tr key={fk.name} className="hover:bg-[#1f232b] border-b border-[#20242b] transition">
                      <td className="px-3 py-2 border-r border-[#2c313a] text-center text-gray-500 text-[10px]">
                        {i + 1}
                      </td>
                      <td className="px-4 py-2 border-r border-[#2c313a] font-semibold text-white">
                        {fk.name}
                      </td>
                      <td className="px-4 py-2 border-r border-[#2c313a] text-blue-400">
                        {fk.columnName}
                      </td>
                      <td className="px-4 py-2 border-r border-[#2c313a] text-emerald-400">
                        {fk.foreignTable}
                      </td>
                      <td className="px-4 py-2 border-r border-[#2c313a] text-gray-300">
                        {fk.foreignColumn}
                      </td>
                      <td className="px-3 py-2 border-r border-[#2c313a] text-gray-400 text-[11px]">
                        {fk.onUpdate}
                      </td>
                      <td className="px-3 py-2 text-gray-400 text-[11px]">
                        {fk.onDelete}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
};

