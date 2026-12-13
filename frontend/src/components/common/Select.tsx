import React, { forwardRef, SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  sizeVariant?: 'sm' | 'md';
  wrapperClassName?: string;
  options?: SelectOption[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(({
  label,
  error,
  sizeVariant = 'md',
  wrapperClassName = '',
  className = '',
  options,
  children,
  disabled,
  ...props
}, ref) => {
  const isSm = sizeVariant === 'sm';

  const baseStyles = isSm
    ? 'h-7 pl-2.5 pr-7 py-0.5 text-[11px] rounded'
    : 'h-9 pl-3 pr-8 py-1.5 text-xs rounded-lg';

  const themeStyles = `
    w-full
    bg-white dark:bg-[#121417]
    border border-slate-300 dark:border-[#2c313a]
    text-slate-800 dark:text-white
    font-mono
    appearance-none
    cursor-pointer
    focus:outline-none
    focus:border-blue-500
    dark:focus:border-blue-500
    disabled:opacity-50
    disabled:cursor-not-allowed
    transition
    shadow-sm
    [&>option]:bg-white
    [&>option]:text-slate-900
    dark:[&>option]:bg-[#181b1f]
    dark:[&>option]:text-white
  `;

  const errorStyles = error ? 'border-rose-500 dark:border-rose-500 focus:border-rose-500' : '';

  return (
    <div className={`flex flex-col space-y-1 ${wrapperClassName}`}>
      {label && (
        <label className="block text-slate-700 dark:text-gray-300 font-semibold text-xs mb-0.5">
          {label}
        </label>
      )}
      <div className="relative w-full">
        <select
          ref={ref}
          disabled={disabled}
          className={`${baseStyles} ${themeStyles} ${errorStyles} ${className}`.trim().replace(/\s+/g, ' ')}
          {...props}
        >
          {options
            ? options.map(opt => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <ChevronDown
          className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-400 ${
            isSm ? 'w-3 h-3' : 'w-3.5 h-3.5'
          }`}
        />
      </div>
      {error && (
        <span className="text-[11px] text-rose-500 font-medium">{error}</span>
      )}
    </div>
  );
});

Select.displayName = 'Select';
