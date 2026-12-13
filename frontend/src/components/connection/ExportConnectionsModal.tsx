import React, { useState } from 'react';
import { Download, X, Lock, CheckCircle2, Copy, Check, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  connectionsCount: number;
}

export const ExportConnectionsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  connectionsCount,
}) => {
  const [includePasswords, setIncludePasswords] = useState(true);
  const [isEncrypted, setIsEncrypted] = useState(true);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleClose = () => {
    setSavedPath(null);
    setCopied(false);
    setError(null);
    setPassphrase('');
    setConfirmPassphrase('');
    onClose();
  };

  const handleExport = async () => {
    if (connectionsCount === 0) return;
    setError(null);

    if (isEncrypted) {
      if (!passphrase) {
        setError('Please enter a passphrase to encrypt your backup.');
        return;
      }
      if (passphrase.length < 4) {
        setError('Passphrase must be at least 4 characters long.');
        return;
      }
      if (passphrase !== confirmPassphrase) {
        setError('Passphrase and confirmation do not match.');
        return;
      }
    }

    setIsExporting(true);
    try {
      const filePath = await ConnectionHandler.ExportConnectionsEncryptedToFile(
        isEncrypted ? passphrase : '',
        includePasswords
      );
      if (filePath) {
        setSavedPath(filePath);
      }
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyPath = () => {
    if (!savedPath) return;
    navigator.clipboard.writeText(savedPath);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div
        className="w-full max-w-md bg-white dark:bg-[#181b1f] border border-slate-200 dark:border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-md ${savedPath ? 'bg-emerald-600 shadow-emerald-500/20' : 'bg-blue-600 shadow-blue-500/20'}`}>
              {savedPath ? <CheckCircle2 className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {savedPath ? 'Export Complete' : 'Export Connections'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">
                {connectionsCount} connection(s)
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
          {savedPath ? (
            <div className="space-y-3">
              <div className="flex items-center space-x-2 text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>Connections successfully exported!</span>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-500 dark:text-gray-400 font-medium block">
                  File location:
                </span>
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-[#131518] border border-slate-200 dark:border-[#2c313a] text-slate-800 dark:text-gray-200 font-mono text-[11px] break-all select-all flex items-start justify-between gap-2">
                  <span>{savedPath}</span>
                  <button
                    onClick={handleCopyPath}
                    title="Copy Path"
                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:text-gray-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-[#282c34] flex-shrink-0 transition"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {isEncrypted && (
                <div className="flex items-center space-x-2 text-[11px] text-emerald-600 dark:text-emerald-400 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                  <ShieldCheck className="w-4 h-4 flex-shrink-0" />
                  <span>File is protected with AES-256-GCM encryption.</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {error && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 text-xs font-medium">
                  {error}
                </div>
              )}

              {/* Security encryption toggle */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] space-y-3">
                <label className="flex items-start space-x-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isEncrypted}
                    onChange={e => setIsEncrypted(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-[#3e4451] text-blue-600 focus:ring-0 focus:outline-none"
                  />
                  <div className="space-y-0.5">
                    <span className="font-semibold text-slate-800 dark:text-gray-200 flex items-center space-x-1.5">
                      <span>Encrypt Backup with Passphrase</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        AES-256
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-gray-400 block leading-normal">
                      Protects passwords, SSH private keys, and server configs against unauthorized access.
                    </span>
                  </div>
                </label>

                {isEncrypted && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-[#2c313a]">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-gray-400">
                        Passphrase
                      </label>
                      <div className="relative">
                        <input
                          type={showPassphrase ? 'text' : 'password'}
                          placeholder="Enter a secure passphrase..."
                          value={passphrase}
                          onChange={e => setPassphrase(e.target.value)}
                          className="w-full px-3 py-1.5 pr-8 rounded-lg bg-white dark:bg-[#1a1d22] border border-slate-300 dark:border-[#3e4451] text-xs text-slate-800 dark:text-gray-100 focus:outline-none focus:border-blue-500"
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

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-gray-400">
                        Confirm Passphrase
                      </label>
                      <input
                        type={showPassphrase ? 'text' : 'password'}
                        placeholder="Re-enter passphrase..."
                        value={confirmPassphrase}
                        onChange={e => setConfirmPassphrase(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#1a1d22] border border-slate-300 dark:border-[#3e4451] text-xs text-slate-800 dark:text-gray-100 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Password inclusion toggle */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619]">
                <label className="flex items-start space-x-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includePasswords}
                    onChange={e => setIncludePasswords(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-[#3e4451] text-blue-600 focus:ring-0 focus:outline-none"
                  />
                  <div className="space-y-0.5">
                    <span className="font-semibold text-slate-800 dark:text-gray-200 block">
                      Include database & SSH passwords
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-gray-400 block leading-normal">
                      Stored securely in ciphertext. If unchecked, passwords will be blank upon import.
                    </span>
                  </div>
                </label>
              </div>
            </>
          )}
        </div>

        {/* Actions */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-[#2c313a] bg-slate-50 dark:bg-[#141619] flex items-center justify-end space-x-2">
          {savedPath ? (
            <button
              onClick={handleClose}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition shadow-sm"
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
              <button
                onClick={handleExport}
                disabled={isExporting || connectionsCount === 0}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition shadow-sm flex items-center space-x-1.5 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isExporting ? 'Exporting...' : 'Export Backup...'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
