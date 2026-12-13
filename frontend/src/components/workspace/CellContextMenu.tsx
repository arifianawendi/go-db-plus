import React, { useEffect, useRef } from 'react';
import {
  Sparkles,
  Copy,
  Clock,
  Key,
  Check,
  Ban,
  FileCode,
  Hash
} from 'lucide-react';

export interface ContextMenuPosition {
  x: number;
  y: number;
  rowIdx: number;
  colName: string;
  currentValue: any;
  dataType?: string;
}

interface Props {
  menu: ContextMenuPosition | null;
  onClose: () => void;
  onSetValue: (rowIdx: number, colName: string, value: any) => void;
}

export const CellContextMenu: React.FC<Props> = ({ menu, onClose, onSetValue }) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  if (!menu) return null;

  // Generate UUID v4
  const generateUUID = () => {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  // Generate UUID v7 (RFC 9562 time-ordered UUID)
  const generateUUIDv7 = () => {
    const now = Date.now();
    const timestampHex = now.toString(16).padStart(12, '0');
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i++) {
        bytes[i] = (Math.random() * 256) | 0;
      }
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x70; // version 7
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant RFC 4122

    const b0 = timestampHex.slice(0, 2);
    const b1 = timestampHex.slice(2, 4);
    const b2 = timestampHex.slice(4, 6);
    const b3 = timestampHex.slice(6, 8);
    const b4 = timestampHex.slice(8, 10);
    const b5 = timestampHex.slice(10, 12);
    const hex = (b: number) => b.toString(16).padStart(2, '0');

    return `${b0}${b1}${b2}${b3}-${b4}${b5}-${hex(bytes[6])}${hex(bytes[7])}-${hex(bytes[8])}${hex(bytes[9])}-${hex(bytes[10])}${hex(bytes[11])}${hex(bytes[12])}${hex(bytes[13])}${hex(bytes[14])}${hex(bytes[15])}`;
  };

  // Get current timestamp formatted
  const getCurrentTimestamp = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  };

  const handleCopy = (asJSON: boolean = false) => {
    const text = asJSON
      ? JSON.stringify(menu.currentValue, null, 2)
      : String(menu.currentValue ?? '');
    navigator.clipboard.writeText(text);
    onClose();
  };

  const handleSet = (val: any) => {
    onSetValue(menu.rowIdx, menu.colName, val);
    onClose();
  };

  // Adjust position if overflowing window edges
  const posX = Math.min(menu.x, window.innerWidth - 220);
  const posY = Math.min(menu.y, window.innerHeight - 340);

  return (
    <div
      ref={menuRef}
      style={{ top: `${posY}px`, left: `${posX}px` }}
      className="fixed z-50 w-52 bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl py-1 text-xs select-none text-gray-200 animate-in fade-in zoom-in-95 duration-100"
    >
      <div className="px-3 py-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-[#2c313a]/50 flex items-center justify-between">
        <span className="truncate max-w-[120px]">{menu.colName}</span>
        {menu.dataType && <span className="font-mono text-[9px] text-blue-400">{menu.dataType}</span>}
      </div>

      {/* Set Value Options */}
      <div className="py-1">
        <button
          onClick={() => handleSet(null)}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-rose-300 transition"
        >
          <Ban className="w-3.5 h-3.5" />
          <span>Set NULL</span>
        </button>

        <button
          onClick={() => handleSet('')}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 transition"
        >
          <Sparkles className="w-3.5 h-3.5 text-gray-400" />
          <span>Set Empty String ("")</span>
        </button>

        <button
          onClick={() => handleSet(generateUUIDv7())}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-cyan-300 transition"
        >
          <Key className="w-3.5 h-3.5" />
          <span>Generate UUID v7 (Time-sorted)</span>
        </button>

        <button
          onClick={() => handleSet(generateUUID())}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-amber-300 transition"
        >
          <Key className="w-3.5 h-3.5" />
          <span>Generate UUID v4</span>
        </button>

        <button
          onClick={() => handleSet(getCurrentTimestamp())}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-emerald-300 transition"
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Set Current Timestamp</span>
        </button>

        <div className="h-[1px] bg-[#2c313a] my-1" />

        <div className="grid grid-cols-2 gap-1 px-2 py-0.5">
          <button
            onClick={() => handleSet(true)}
            className="px-2 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-center font-mono text-[11px] text-blue-400 border border-[#2c313a]"
          >
            TRUE
          </button>
          <button
            onClick={() => handleSet(false)}
            className="px-2 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-center font-mono text-[11px] text-gray-400 border border-[#2c313a]"
          >
            FALSE
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 px-2 py-0.5">
          <button
            onClick={() => handleSet(0)}
            className="px-2 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-center font-mono text-[11px] text-gray-300 border border-[#2c313a]"
          >
            0
          </button>
          <button
            onClick={() => handleSet(1)}
            className="px-2 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-center font-mono text-[11px] text-gray-300 border border-[#2c313a]"
          >
            1
          </button>
        </div>
      </div>

      <div className="h-[1px] bg-[#2c313a] my-1" />

      {/* Copy Options */}
      <div className="py-0.5">
        <button
          onClick={() => handleCopy(false)}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-gray-300 transition"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Copy Value</span>
        </button>

        <button
          onClick={() => handleCopy(true)}
          className="w-full px-3 py-1.5 text-left hover:bg-[#282c34] flex items-center space-x-2 text-gray-300 transition"
        >
          <FileCode className="w-3.5 h-3.5" />
          <span>Copy as JSON</span>
        </button>
      </div>

    </div>
  );
};
