// Small reusable UI controls used by menus and overlays.
import type { ReactNode } from 'react';

export function Button(props: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  small?: boolean;
}) {
  const base = props.primary
    ? 'btn btn-primary'
    : props.active
      ? 'btn border border-amber-400/70 bg-amber-400/15 text-amber-200'
      : 'btn border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/10 hover:border-white/25';
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className={`${base} ${props.small ? 'px-3 py-1.5 text-xs' : 'px-5 py-2.5 text-sm'} rounded-lg font-semibold tracking-wide disabled:opacity-40 ${props.className ?? ''}`}
    >
      {props.children}
    </button>
  );
}

export function Toggle(props: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2">
      <span>
        <span className="block text-sm text-slate-200">{props.label}</span>
        {props.hint && <span className="block text-xs text-slate-500">{props.hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={props.value}
        onClick={() => props.onChange(!props.value)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${props.value ? 'bg-amber-400' : 'bg-white/15'}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${props.value ? 'left-[22px]' : 'left-0.5'}`}
        />
      </button>
    </label>
  );
}

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const fmt = props.format ?? ((v: number) => v.toFixed(2));
  return (
    <div className="py-2">
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="text-slate-200">{props.label}</span>
        <span className="tabular text-amber-300">{fmt(props.value)}</span>
      </div>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 0.01}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}

export function Select<T extends string | number>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-2">
      <span className="text-sm text-slate-200">{props.label}</span>
      <select
        value={String(props.value)}
        onChange={(e) => {
          const opt = props.options.find((o) => String(o.value) === e.target.value);
          if (opt) props.onChange(opt.value);
        }}
        className="rounded-md border border-white/15 bg-slate-900/80 px-2 py-1 text-sm text-slate-100 outline-none focus:border-amber-400"
      >
        {props.options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-amber-300/90">{props.title}</h3>
      <div className="divide-y divide-white/5">{props.children}</div>
    </section>
  );
}

export function Bar(props: { value: number; className?: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      <div className={`h-full rounded-full bg-gradient-to-r from-cyan-300 to-amber-400 ${props.className ?? ''}`} style={{ width: `${Math.max(0, Math.min(1, props.value)) * 100}%` }} />
    </div>
  );
}
