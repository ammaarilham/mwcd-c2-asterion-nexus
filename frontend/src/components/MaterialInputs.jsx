import React from 'react';

/**
 * Material-style Outlined Floating Label Input (Tailwind CSS peer pattern)
 */
export function FloatingInput({
  id,
  label,
  type = 'text',
  value,
  onChange,
  required = false,
  className = '',
  ...props
}) {
  return (
    <div className={`relative ${className}`}>
      <input
        id={id}
        type={type}
        value={value}
        onChange={onChange}
        required={required}
        placeholder=" "
        className="peer block w-full rounded-lg border border-zinc-300 bg-white px-3 pt-4 pb-1.5 text-sm text-zinc-950 focus:border-red-600 focus:outline-none focus:ring-1 focus:ring-red-600 transition-colors"
        {...props}
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-2.5 top-0 -translate-y-1/2 bg-white px-1 text-[11px] font-medium text-zinc-500 transition-all
          peer-placeholder-shown:top-1/2 peer-placeholder-shown:text-sm peer-placeholder-shown:font-normal peer-placeholder-shown:text-zinc-400
          peer-focus:top-0 peer-focus:text-[11px] peer-focus:font-medium peer-focus:text-red-600"
      >
        {label}
      </label>
    </div>
  );
}

/**
 * Material-style Outlined Floating Label Textarea
 */
export function FloatingTextarea({
  id,
  label,
  value,
  onChange,
  rows = 3,
  required = false,
  className = '',
  ...props
}) {
  return (
    <div className={`relative ${className}`}>
      <textarea
        id={id}
        rows={rows}
        value={value}
        onChange={onChange}
        required={required}
        placeholder=" "
        className="peer block w-full rounded-lg border border-zinc-300 bg-white px-3 pt-4 pb-2 text-sm text-zinc-950 focus:border-red-600 focus:outline-none focus:ring-1 focus:ring-red-600 transition-colors resize-none"
        {...props}
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-2.5 top-0 -translate-y-1/2 bg-white px-1 text-[11px] font-medium text-zinc-500 transition-all
          peer-placeholder-shown:top-4 peer-placeholder-shown:text-sm peer-placeholder-shown:font-normal peer-placeholder-shown:text-zinc-400
          peer-focus:top-0 peer-focus:text-[11px] peer-focus:font-medium peer-focus:text-red-600"
      >
        {label}
      </label>
    </div>
  );
}

/**
 * Material-style Outlined Floating Label Select
 */
export function FloatingSelect({
  id,
  label,
  value,
  onChange,
  children,
  className = '',
  ...props
}) {
  return (
    <div className={`relative ${className}`}>
      <select
        id={id}
        value={value}
        onChange={onChange}
        className="peer block w-full appearance-none rounded-lg border border-zinc-300 bg-white px-3 pt-4 pb-1.5 pr-8 text-sm text-zinc-950 focus:border-red-600 focus:outline-none focus:ring-1 focus:ring-red-600 transition-colors"
        {...props}
      >
        {children}
      </select>
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-2.5 top-0 -translate-y-1/2 bg-white px-1 text-[11px] font-medium text-zinc-500 peer-focus:text-red-600 transition-colors"
      >
        {label}
      </label>
      <svg
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
    </div>
  );
}
