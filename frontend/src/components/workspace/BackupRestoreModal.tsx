import React, { useState, useRef, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as SchemaHandler from '../../../wailsjs/go/handlers/SchemaHandler';
import { EventsOn } from '../../../wailsjs/runtime';
import { HardDriveDownload, HardDriveUpload, X, Check, AlertCircle, Loader2, Database, ShieldAlert, Settings2, Terminal } from 'lucide-react';
import { Select } from '../common/Select';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
}

export const BackupRestoreModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
}) => {
  const [activeTab, setActiveTab] = useState<'backup' | 'restore'>('backup');

  // Backup State
  const [dumpFormat, setDumpFormat] = useState<'sql' | 'custom'>('sql');
  const [dbVersion, setDbVersion] = useState<'auto' | '17' | '16' | '15' | '14' | '13'>('auto');
  const [mysqlVersion, setMysqlVersion] = useState<'auto' | '8.4' | '8.0' | '5.7' | '11.4' | '10.11'>('auto');
  const [dumpMode, setDumpMode] = useState<'both' | 'structure' | 'data'>('both');
  const [noOwner, setNoOwner] = useState(true);
  const [clean, setClean] = useState(true);
  const [compress, setCompress] = useState(false);
  const [isDumping, setIsDumping] = useState(false);
  const [backupSuccess, setBackupSuccess] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // Restore State
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreFilePath, setRestoreFilePath] = useState<string | null>(null);
  const [restoreVersion, setRestoreVersion] = useState<'auto' | '17' | '16' | '15' | '14' | '13'>('auto');
  const [restoreMysqlVersion, setRestoreMysqlVersion] = useState<'auto' | '8.4' | '8.0' | '5.7' | '11.4' | '10.11'>('auto');
  const [restoreNoOwner, setRestoreNoOwner] = useState(true);
  const [restoreClean, setRestoreClean] = useState(true);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<{ text: string; isError: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live Progress Logs
  const [progressLogs, setProgressLogs] = useState<string[]>([]);
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setBackupSuccess(null);
    setBackupError(null);
    setRestoreResult(null);
    setProgressLogs([]);
    setRestoreFile(null);
    setRestoreFilePath(null);
    if (session.driver !== 'postgres') {
      setDumpFormat('sql');
    }

    const unsub = EventsOn('db:progress', (msg: string) => {
      setProgressLogs(prev => {
        const next = [...prev, msg];
        return next.slice(-200);
      });
    });
    return () => {
      if (unsub) unsub();
    };
  }, [isOpen, session.sessionId, session.driver]);

  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [progressLogs]);

  if (!isOpen) return null;

  // Handle Dump Backup
  const handleDumpBackup = async () => {
    // 1. Prompt destination file first before dumping (Zero Memory streaming)
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const isCustom = session.driver === 'postgres' && dumpFormat === 'custom';
    let defaultFilename = '';
    if (isCustom) {
      defaultFilename = `${session.database || 'database'}_custom_${timestamp}.dump`;
    } else {
      const ext = compress ? 'sql.gz' : 'sql';
      defaultFilename = `${session.database || 'database'}_dump_${timestamp}.${ext}`;
    }

    let savePath = '';
    try {
      savePath = await SchemaHandler.PickSaveDumpFile(defaultFilename);
    } catch (err: any) {
      setBackupError(err?.message || 'Failed to select destination path');
      return;
    }

    if (!savePath) {
      return; // User cancelled
    }

    setIsDumping(true);
    setBackupSuccess(null);
    setBackupError(null);
    setProgressLogs([]);

    try {
      const includeStructure = dumpMode === 'both' || dumpMode === 'structure';
      const includeData = dumpMode === 'both' || dumpMode === 'data';
      const version = session.driver === 'postgres' ? dbVersion : mysqlVersion;
      const format = isCustom ? 'custom' : 'sql';

      await SchemaHandler.DumpDatabaseToPath(
        session.sessionId,
        version,
        savePath,
        format,
        includeStructure,
        includeData,
        noOwner,
        clean,
        compress
      );

      setBackupSuccess(`File saved: ${savePath}`);
    } catch (err: any) {
      setBackupError(err?.message || String(err));
    } finally {
      setIsDumping(false);
    }
  };

  // Handle Restore
  const handlePickFile = async () => {
    try {
      const path = await SchemaHandler.PickRestoreFile();
      if (path) {
        setRestoreFilePath(path);
        setRestoreFile(null);
        setRestoreResult(null);
      }
    } catch {
      fileInputRef.current?.click();
    }
  };

  const handleRestore = async () => {
    if (!restoreFilePath && !restoreFile) return;
    setIsRestoring(true);
    setRestoreResult(null);
    setProgressLogs([]);

    try {
      const version = session.driver === 'postgres' ? restoreVersion : restoreMysqlVersion;

      // 1. Direct file streaming (Zero memory overhead for 200MB+ files)
      if (restoreFilePath) {
        await SchemaHandler.RestoreDatabaseFromFile(session.sessionId, version, restoreFilePath);
        setRestoreResult({
          text: `Restore complete into database "${session.database}".`,
          isError: false,
        });
        return;
      }

      if (!restoreFile) return;
      const lowerName = restoreFile.name.toLowerCase();
      const isCustomDump = lowerName.endsWith('.dump');
      if (isCustomDump) {
        if (session.driver !== 'postgres') {
          throw new Error('Custom archive (.dump) format is only supported for PostgreSQL databases.');
        }
        const buffer = await restoreFile.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let bin = '';
        const chunkSize = 8192;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)));
        }
        const b64 = btoa(bin);
        const out = await SchemaHandler.RestoreDatabaseCustom(session.sessionId, restoreVersion, b64, restoreClean, restoreNoOwner);
        setRestoreResult({
          text: `Restore complete via pg_restore into database "${session.database}". ${out ? `\n${out.slice(0, 300)}` : ''}`,
          isError: false,
        });
        return;
      }

      let sqlText = '';
      if (lowerName.endsWith('.gz')) {
        const buffer = await restoreFile.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let bin = '';
        const chunkSize = 8192;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)));
        }
        const b64 = btoa(bin);
        sqlText = await SchemaHandler.DecompressGzip(b64);
      } else {
        sqlText = await restoreFile.text();
      }

      if (!sqlText.trim()) throw new Error('Selected backup file is empty');

      await SchemaHandler.RestoreDatabase(session.sessionId, version, sqlText);

      setRestoreResult({
        text: `Restore complete into ${session.database}.`,
        isError: false,
      });
    } catch (err: any) {
      setRestoreResult({
        text: 'Restore failed: ' + (err?.message || String(err)),
        isError: true,
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none">
      <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="p-1.5 rounded-lg bg-purple-500/10 text-purple-400">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-semibold text-white">Backup & Restore</h2>
              <p className="text-[10px] text-gray-400 font-mono">
                {session.driver.toUpperCase()} • <span className="text-gray-200">{session.database}</span>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white hover:bg-[#282c34] transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-[#2c313a] bg-[#141619] px-5">
          <button
            onClick={() => { setActiveTab('backup'); setBackupError(null); }}
            className={`py-2 px-3 text-xs font-medium border-b-2 flex items-center space-x-2 transition ${
              activeTab === 'backup'
                ? 'border-purple-500 text-purple-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <HardDriveDownload className="w-3.5 h-3.5" />
            <span>Backup</span>
          </button>
          <button
            onClick={() => { setActiveTab('restore'); setRestoreResult(null); }}
            className={`py-2 px-3 text-xs font-medium border-b-2 flex items-center space-x-2 transition ${
              activeTab === 'restore'
                ? 'border-purple-500 text-purple-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <HardDriveUpload className="w-3.5 h-3.5" />
            <span>Restore</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 text-xs space-y-3.5 max-h-[75vh] overflow-y-auto">
          
          {activeTab === 'backup' ? (
            <>
              {session.driver === 'postgres' && (
                <div className="grid grid-cols-2 gap-3">
                  {/* Format */}
                  <div className="space-y-1">
                    <label className="text-[11px] text-gray-400 font-medium">Format</label>
                    <div className="grid grid-cols-2 gap-1.5 p-0.5 bg-[#141619] border border-[#2c313a] rounded-lg">
                      <button
                        type="button"
                        onClick={() => setDumpFormat('sql')}
                        className={`py-1 text-center rounded text-xs transition ${
                          dumpFormat === 'sql'
                            ? 'bg-purple-600 text-white font-medium'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        SQL
                      </button>
                      <button
                        type="button"
                        onClick={() => setDumpFormat('custom')}
                        className={`py-1 text-center rounded text-xs transition ${
                          dumpFormat === 'custom'
                            ? 'bg-purple-600 text-white font-medium'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        Custom (.dump)
                      </button>
                    </div>
                  </div>

                  {/* PostgreSQL Version */}
                  <Select
                    label="PostgreSQL Version"
                    value={dbVersion}
                    onChange={e => setDbVersion(e.target.value as any)}
                    options={[
                      { value: 'auto', label: 'Auto Detect' },
                      { value: '17', label: 'PostgreSQL 17' },
                      { value: '16', label: 'PostgreSQL 16' },
                      { value: '15', label: 'PostgreSQL 15' },
                      { value: '14', label: 'PostgreSQL 14' },
                      { value: '13', label: 'PostgreSQL 13' },
                    ]}
                  />
                </div>
              )}

              {session.driver === 'mysql' && (
                <Select
                  label="MySQL / MariaDB Version"
                  value={mysqlVersion}
                  onChange={e => setMysqlVersion(e.target.value as any)}
                  options={[
                    { value: 'auto', label: 'Auto Detect' },
                    { value: '8.4', label: 'MySQL 8.4 (LTS)' },
                    { value: '8.0', label: 'MySQL 8.0' },
                    { value: '5.7', label: 'MySQL 5.7' },
                    { value: '11.4', label: 'MariaDB 11.4 (LTS)' },
                    { value: '10.11', label: 'MariaDB 10.11 (LTS)' },
                  ]}
                />
              )}

              {/* Content options when format is SQL */}
              {dumpFormat === 'sql' && (
                <div className="space-y-1">
                  <label className="text-[11px] text-gray-400 font-medium">Content</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setDumpMode('both')}
                      className={`py-2 px-3 rounded-lg border text-center transition ${
                        dumpMode === 'both'
                          ? 'border-purple-500 bg-purple-500/10 text-white font-medium'
                          : 'border-[#2c313a] bg-[#141619] text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      All (Structure + Data)
                    </button>

                    <button
                      type="button"
                      onClick={() => setDumpMode('structure')}
                      className={`py-2 px-3 rounded-lg border text-center transition ${
                        dumpMode === 'structure'
                          ? 'border-purple-500 bg-purple-500/10 text-white font-medium'
                          : 'border-[#2c313a] bg-[#141619] text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      Structure Only
                    </button>

                    <button
                      type="button"
                      onClick={() => setDumpMode('data')}
                      className={`py-2 px-3 rounded-lg border text-center transition ${
                        dumpMode === 'data'
                          ? 'border-purple-500 bg-purple-500/10 text-white font-medium'
                          : 'border-[#2c313a] bg-[#141619] text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      Data Only
                    </button>
                  </div>
                </div>
              )}

              {/* Configuration */}
              <div className="p-3 bg-[#141619] border border-[#2c313a] rounded-lg space-y-2">
                <div className="text-[11px] font-medium text-gray-400">Options</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center space-x-2 cursor-pointer text-gray-300 hover:text-white">
                    <input
                      type="checkbox"
                      checked={noOwner}
                      onChange={e => setNoOwner(e.target.checked)}
                      className="rounded border-[#2c313a] text-purple-600 focus:ring-0 bg-[#1e2227]"
                    />
                    <span>No Owner</span>
                  </label>

                  <label className="flex items-center space-x-2 cursor-pointer text-gray-300 hover:text-white">
                    <input
                      type="checkbox"
                      checked={clean}
                      onChange={e => setClean(e.target.checked)}
                      className="rounded border-[#2c313a] text-purple-600 focus:ring-0 bg-[#1e2227]"
                    />
                    <span>Drop Existing</span>
                  </label>

                  {dumpFormat === 'sql' && (
                    <label className="flex items-center space-x-2 cursor-pointer text-gray-300 hover:text-white">
                      <input
                        type="checkbox"
                        checked={compress}
                        onChange={e => setCompress(e.target.checked)}
                        className="rounded border-[#2c313a] text-purple-600 focus:ring-0 bg-[#1e2227]"
                      />
                      <span>Compress (GZIP)</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Error Alert Banner */}
              {backupError && (
                <div className="p-3 bg-rose-950/30 border border-rose-800/60 rounded-lg text-rose-300 font-mono text-xs flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                  <span className="whitespace-pre-wrap">{backupError}</span>
                </div>
              )}

              {/* Success Alert Banner */}
              {backupSuccess && (
                <div className="p-3 bg-emerald-950/30 border border-emerald-800/60 rounded-lg text-emerald-300 font-mono text-xs flex items-center space-x-2">
                  <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span>{backupSuccess}</span>
                </div>
              )}
            </>
          ) : (
            <>
              {session.driver === 'postgres' && (
                <Select
                  label="PostgreSQL Version"
                  value={restoreVersion}
                  onChange={e => setRestoreVersion(e.target.value as any)}
                  options={[
                    { value: 'auto', label: 'Auto Detect' },
                    { value: '17', label: 'PostgreSQL 17' },
                    { value: '16', label: 'PostgreSQL 16' },
                    { value: '15', label: 'PostgreSQL 15' },
                    { value: '14', label: 'PostgreSQL 14' },
                    { value: '13', label: 'PostgreSQL 13' },
                  ]}
                />
              )}

              {session.driver === 'mysql' && (
                <Select
                  label="MySQL / MariaDB Version"
                  value={restoreMysqlVersion}
                  onChange={e => setRestoreMysqlVersion(e.target.value as any)}
                  options={[
                    { value: 'auto', label: 'Auto Detect' },
                    { value: '8.4', label: 'MySQL 8.4 (LTS)' },
                    { value: '8.0', label: 'MySQL 8.0' },
                    { value: '5.7', label: 'MySQL 5.7' },
                    { value: '11.4', label: 'MariaDB 11.4 (LTS)' },
                    { value: '10.11', label: 'MariaDB 10.11 (LTS)' },
                  ]}
                />
              )}

              <div
                onClick={handlePickFile}
                className="border-2 border-dashed border-[#2c313a] hover:border-purple-500/50 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition bg-[#141619]/50 hover:bg-[#1a1d22]"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".sql,.gz,.sql.gz,.dump"
                  onChange={e => {
                    setRestoreFile(e.target.files?.[0] || null);
                    setRestoreFilePath(null);
                    setRestoreResult(null);
                  }}
                  className="hidden"
                />
                <HardDriveUpload className="w-7 h-7 text-purple-400 mb-2" />
                <p className="text-gray-300 font-medium text-xs truncate max-w-sm">
                  {restoreFilePath ? restoreFilePath.split('/').pop() : restoreFile ? restoreFile.name : 'Choose backup file in Finder (.sql, .sql.gz, .dump)'}
                </p>
                <p className="text-[10px] text-gray-500 mt-0.5 truncate max-w-sm font-mono">
                  {restoreFilePath ? restoreFilePath : 'Supports MySQL and PostgreSQL dumps of any size (Streaming)'}
                </p>
              </div>

              {/* Options */}
              <div className="p-3 bg-[#141619] border border-[#2c313a] rounded-lg space-y-2">
                <div className="text-[11px] font-medium text-gray-400">Options</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center space-x-2 cursor-pointer text-gray-300 hover:text-white">
                    <input
                      type="checkbox"
                      checked={restoreNoOwner}
                      onChange={e => setRestoreNoOwner(e.target.checked)}
                      className="rounded border-[#2c313a] text-purple-600 focus:ring-0 bg-[#1e2227]"
                    />
                    <span>No Owner</span>
                  </label>

                  <label className="flex items-center space-x-2 cursor-pointer text-gray-300 hover:text-white">
                    <input
                      type="checkbox"
                      checked={restoreClean}
                      onChange={e => setRestoreClean(e.target.checked)}
                      className="rounded border-[#2c313a] text-purple-600 focus:ring-0 bg-[#1e2227]"
                    />
                    <span>Drop Existing</span>
                  </label>
                </div>
              </div>

              <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-lg flex items-center space-x-2 text-[11px] text-amber-400">
                <ShieldAlert className="w-4 h-4 flex-shrink-0" />
                <span>Existing tables in target database may be modified or replaced.</span>
              </div>

              {restoreResult && (
                <div className={`p-3 rounded-lg border font-mono text-xs flex items-center space-x-2 ${
                  restoreResult.isError 
                    ? 'bg-rose-950/30 border-rose-800/60 text-rose-300' 
                    : 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                }`}>
                  {restoreResult.isError ? (
                    <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  ) : (
                    <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  )}
                  <span className="whitespace-pre-wrap">{restoreResult.text}</span>
                </div>
              )}
            </>
          )}

          {/* Real-time Progress Log Panel */}
          {(isDumping || isRestoring || progressLogs.length > 0) && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[10px] text-gray-400 font-medium px-0.5">
                <span className="flex items-center space-x-1.5">
                  {(isDumping || isRestoring) ? (
                    <Loader2 className="w-3 h-3 animate-spin text-purple-400" />
                  ) : (
                    <Terminal className="w-3 h-3 text-purple-400" />
                  )}
                  <span>{isDumping ? 'Dumping in progress...' : isRestoring ? 'Restoring in progress...' : 'Activity Log'}</span>
                </span>
                {progressLogs.length > 0 && (
                  <span className="font-mono text-[9px] text-gray-500">{progressLogs.length} events</span>
                )}
              </div>
              <div className="bg-[#0e1013] border border-[#262a33] rounded-lg p-2.5 max-h-36 overflow-y-auto font-mono text-[10px] text-gray-300 space-y-1 select-text scrollbar-thin">
                {progressLogs.map((log, idx) => (
                  <div key={idx} className="leading-relaxed flex items-start space-x-1.5">
                    <span className="text-purple-400/70 select-none">&gt;</span>
                    <span className="flex-1 break-all">{log}</span>
                  </div>
                ))}
                <div ref={logsEndRef} />
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-2.5 px-5 py-3 border-t border-[#2c313a] bg-[#141619]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 hover:bg-[#282c34] text-gray-400 hover:text-white rounded-lg transition text-xs font-medium"
          >
            Close
          </button>

          {activeTab === 'backup' ? (
            <button
              type="button"
              onClick={handleDumpBackup}
              disabled={isDumping}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition text-xs font-medium flex items-center space-x-1.5 shadow-sm disabled:opacity-40"
            >
              {isDumping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDriveDownload className="w-3.5 h-3.5" />}
              <span>{isDumping ? 'Dumping...' : 'Save Dump'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRestore}
              disabled={isRestoring || (!restoreFilePath && !restoreFile)}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition text-xs font-medium flex items-center space-x-1.5 shadow-sm disabled:opacity-40"
            >
              {isRestoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDriveUpload className="w-3.5 h-3.5" />}
              <span>{isRestoring ? 'Restoring...' : 'Start Restore'}</span>
            </button>
          )}
        </div>

      </div>
    </div>
  );
};


