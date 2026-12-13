import React from 'react';
import { Database, X, ExternalLink, ShieldCheck, Cpu, Code2 } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<Props> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div
        className="w-full max-w-md bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl overflow-hidden text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2c313a] bg-[#141619]">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-white flex items-center space-x-2">
                <span>GoDBPlus</span>
                <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 font-semibold">Pro</span>
              </div>
              <div className="text-[11px] text-gray-400 font-mono">v1.6.0 (Darwin arm64)</div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 text-xs">
          {/* Overview */}
          <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-[#131518] border border-slate-200 dark:border-[#2c313a]/70 text-slate-700 dark:text-gray-300 leading-relaxed font-normal">
            A lightweight, high-performance native database management tool designed for MySQL and PostgreSQL. Built with native Go runtime for instant startup, minimal memory footprint, and secure SSH tunneling.
          </div>

          {/* Metadata Cards */}
          <div className="space-y-2">
            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-[#141619] border border-slate-200 dark:border-[#2c313a]/50">
              <span className="text-slate-500 dark:text-gray-400 flex items-center space-x-2">
                <Code2 className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
                <span>Developer</span>
              </span>
              <span className="font-semibold text-slate-900 dark:text-white">Wendi Arifiana</span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-[#141619] border border-slate-200 dark:border-[#2c313a]/50">
              <span className="text-slate-500 dark:text-gray-400 flex items-center space-x-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                <span>Contact / Email</span>
              </span>
              <a
                href="mailto:wendi.arifiana27@gmail.com"
                className="font-mono text-blue-600 dark:text-blue-400 hover:underline hover:text-blue-700 dark:hover:text-blue-300"
              >
                wendi.arifiana27@gmail.com
              </a>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-[#141619] border border-slate-200 dark:border-[#2c313a]/50">
              <span className="text-slate-500 dark:text-gray-400 flex items-center space-x-2">
                <Cpu className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />
                <span>Core Engine</span>
              </span>
              <span className="font-mono text-slate-700 dark:text-gray-300">Go 1.24 + Wails v2 + React 18</span>
            </div>
          </div>

          {/* Footer Note */}
          <div className="text-center pt-2 text-[11px] text-slate-500 dark:text-gray-400 font-mono">
            Engineered for speed, security, and developer productivity.
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="px-5 py-3 border-t border-[#2c313a] bg-[#141619] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-200 text-xs font-medium transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
