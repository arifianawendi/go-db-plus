import React, { useState, useRef } from 'react';
import { Upload, X, Lock, CheckCircle2, AlertCircle, Eye, EyeOff, FileText, RefreshCw } from 'lucide-react';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: () => void;
}

export const ImportConnectionsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onImportSuccess,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [fileContent, setFileContent] = useState<string>('');
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [successCount, setSuccessCount] = useState<number | null>(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setSelectedFilePath(null);
    setFileName('');
    setFileSize(0);
    setFileContent('');
    setIsEncrypted(false);
    setPassphrase('');
    setError(null);
    setSuccessCount(null);
    onClose();
  };

  const handleClearSelected = () => {
    setSelectedFilePath(null);
    setFileName('');
    setFileSize(0);
    setFileContent('');
    setIsEncrypted(false);
    setPassphrase('');
    setError(null);
    setSuccessCount(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const handleNativeBrowse = async () => {
    setError(null);
    setSuccessCount(null);
    try {
      const res: any = await ConnectionHandler.PickImportFile();
      if (!res || !res.filePath) return;

      setSelectedFilePath(res.filePath);
      setFileName(res.fileName || res.filePath.split('/').pop() || res.filePath);
      setFileSize(res.size || 0);
      setIsEncrypted(Boolean(res.isEncrypted));
      setPassphrase('');
    } catch (err: any) {
      setError('Failed to select file: ' + (err?.message || String(err)));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processLocalFile(file);
  };

  const processLocalFile = (file: File) => {
    setError(null);
    setSuccessCount(null);
    setFileName(file.name);
    setFileSize(file.size);
    setSelectedFilePath(null);
    setPassphrase('');

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        setFileContent(text);
        const parsed = JSON.parse(text);

        if (parsed.format === 'encrypted_connections_backup') {
          setIsEncrypted(true);
        } else {
          setIsEncrypted(false);
        }
      } catch (err: any) {
        setError('Invalid backup file format: ' + (err?.message || String(err)));
      }
    };
    reader.readAsText(file);
  };

  const handleProcessImport = async () => {
    if (!selectedFilePath && !fileContent) {
      setError('Please select a backup file first.');
      return;
    }

    if (isEncrypted && !passphrase.trim()) {
      setError('Please enter the decryption passphrase.');
      return;
    }

    setIsImporting(true);
    setError(null);

    try {
      let count = 0;
      if (selectedFilePath) {
        const res = await ConnectionHandler.ImportConnectionsFromFile(selectedFilePath, passphrase);
        count = res.count;
      } else if (fileContent) {
        count = await ConnectionHandler.ImportConnections(fileContent, passphrase);
      }

      setSuccessCount(count);
      setTimeout(() => {
        onImportSuccess();
        handleClose();
      }, 1200);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setIsImporting(false);
    }
  };

  const hasFile = Boolean(selectedFilePath || fileName);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div
        className="w-full max-w-md bg-white dark:bg-[#181b1f] border border-slate-200 dark:border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-md ${successCount !== null ? 'bg-emerald-600 shadow-emerald-500/20' : isEncrypted ? 'bg-amber-600 shadow-amber-500/20' : 'bg-blue-600 shadow-blue-500/20'}`}>
              {successCount !== null ? <CheckCircle2 className="w-4 h-4" /> : isEncrypted ? <Lock className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {successCount !== null ? 'Import Complete' : isEncrypted ? 'Decrypt & Import' : 'Import Connections'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-gray-400">
                Restore database & SSH connections
              </div>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:text-gray-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 text-xs font-medium flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successCount !== null ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 flex items-center space-x-3 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <div className="font-semibold text-xs">Import Successful!</div>
                <div className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80">
                  {successCount} connection(s) restored into GoDBPlus.
                </div>
              </div>
            </div>
          ) : !hasFile ? (
            <div className="space-y-3">
              <div
                onClick={handleNativeBrowse}
                className="p-6 border-2 border-dashed border-slate-300 dark:border-[#2c313a] hover:border-blue-500 dark:hover:border-blue-500/80 rounded-2xl flex flex-col items-center justify-center space-y-2.5 cursor-pointer bg-slate-50/50 dark:bg-[#141619] transition group"
              >
                <div className="w-10 h-10 rounded-full bg-blue-50 dark:bg-[#20252d] flex items-center justify-center text-blue-500 group-hover:scale-105 transition">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="text-center space-y-0.5">
                  <div className="font-semibold text-slate-800 dark:text-gray-200">
                    Click to select backup file
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">
                    Supports .godbplus, .godb, and .json
                  </div>
                </div>
              </div>

              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".godbplus,.godb,.json"
                className="hidden"
              />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Selected File Card */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#141619] border border-slate-200 dark:border-[#2c313a] flex items-center justify-between">
                <div className="flex items-center space-x-3 min-w-0 pr-2">
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${isEncrypted ? 'bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20' : 'bg-blue-500/10 text-blue-500 dark:text-blue-400 border border-blue-500/20'}`}>
                    {isEncrypted ? <Lock className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-xs text-slate-800 dark:text-gray-100 truncate" title={fileName}>
                      {fileName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-gray-400 flex items-center space-x-2 mt-0.5">
                      <span>{formatBytes(fileSize)}</span>
                      <span>•</span>
                      <span className={isEncrypted ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-slate-600 dark:text-gray-300'}>
                        {isEncrypted ? 'AES-256-GCM Encrypted' : 'Plain JSON Backup'}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleClearSelected}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-gray-400 dark:hover:text-white rounded-md hover:bg-slate-200 dark:hover:bg-[#20252d] transition flex-shrink-0"
                >
                  Change
                </button>
              </div>

              {/* Passphrase Input if Encrypted */}
              {isEncrypted && (
                <div className="space-y-1.5 animate-in fade-in duration-150">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-gray-400 flex items-center space-x-1.5">
                    <Lock className="w-3 h-3 text-amber-500" />
                    <span>Decryption Passphrase</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showPassphrase ? 'text' : 'password'}
                      placeholder="Enter passphrase used during export..."
                      value={passphrase}
                      onChange={e => setPassphrase(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleProcessImport()}
                      autoFocus
                      className="w-full px-3 py-2 pr-8 rounded-lg bg-white dark:bg-[#1a1d22] border border-slate-300 dark:border-[#3e4451] text-xs text-slate-800 dark:text-gray-100 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassphrase(!showPassphrase)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300"
                    >
                      {showPassphrase ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] flex items-center justify-end space-x-2">
          {successCount !== null ? (
            <button
              onClick={handleClose}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition shadow-sm"
            >
              Done
            </button>
          ) : (
            <>
              <button
                onClick={handleClose}
                className="px-3.5 py-1.5 rounded-lg text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-[#282c34] text-xs font-medium transition"
              >
                Cancel
              </button>
              {hasFile && (
                <button
                  onClick={handleProcessImport}
                  disabled={isImporting || (isEncrypted && !passphrase.trim())}
                  className={`px-4 py-1.5 rounded-lg text-white text-xs font-medium transition shadow-sm flex items-center space-x-1.5 disabled:opacity-50 ${isEncrypted ? 'bg-amber-600 hover:bg-amber-500' : 'bg-blue-600 hover:bg-blue-500'}`}
                >
                  {isImporting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>{isEncrypted ? 'Decrypting...' : 'Importing...'}</span>
                    </>
                  ) : isEncrypted ? (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Decrypt & Import</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Import Connections</span>
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
