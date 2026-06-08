/**
 * UX-3B — TypedInput (web-app / Vite version)
 *
 * Drop-in editor for polymorphic checklist items (panel_map, per_corner,
 * fluid_level, enum, date, number, bool, text). Mirrors the Expo component
 * at /app/frontend/src/components/inspection/TypedInput.tsx so the wire
 * protocol (value shape) is identical across surfaces.
 *
 * Wiring: import this and render inside ReportEditor.tsx wherever you
 * currently render a checklist item's status buttons + note input.
 *
 * Example:
 *   {item.inputType && item.inputType !== 'status_note' && (
 *     <TypedInput
 *       inputType={item.inputType}
 *       inputSpec={item.inputSpec}
 *       value={item.value}
 *       onCommit={(next) => patchItem(section, item.id, { value: next })}
 *     />
 *   )}
 */
import { useEffect, useState, ChangeEvent } from 'react';

type Props = {
  inputType: string;
  inputSpec?: any;
  value?: any;
  onCommit: (next: any) => void;
  className?: string;
};

export default function TypedInput({ inputType, inputSpec, value, onCommit, className = '' }: Props) {
  const spec = inputSpec || {};

  // ── enum ───────────────────────────────────────────────────────────────
  if (inputType === 'enum') {
    const opts: { id: string; label: string }[] = spec.options || [];
    return (
      <div className={`flex flex-wrap gap-2 my-2 ${className}`}>
        {opts.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`typed-enum-${opt.id}`}
              onClick={() => onCommit(opt.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                active ? 'bg-yellow-500/20 border-yellow-500 text-yellow-200' : 'bg-transparent border-slate-600 text-slate-300 hover:border-slate-400'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  // ── bool ───────────────────────────────────────────────────────────────
  if (inputType === 'bool') {
    return (
      <div className={`flex gap-2 my-2 ${className}`}>
        {[true, false].map((v) => {
          const active = value === v;
          return (
            <button
              key={String(v)}
              type="button"
              data-testid={`typed-bool-${v}`}
              onClick={() => onCommit(v)}
              className={`flex-1 py-2 rounded border text-sm font-semibold transition ${
                active ? 'bg-yellow-500/20 border-yellow-500 text-yellow-200' : 'border-slate-600 text-slate-300 hover:border-slate-400'
              }`}
            >
              {v ? 'YES' : 'NO'}
            </button>
          );
        })}
      </div>
    );
  }

  // ── date / number / text ───────────────────────────────────────────────
  if (inputType === 'date' || inputType === 'number' || inputType === 'text') {
    return (
      <DebouncedInput
        inputType={inputType}
        value={value}
        placeholder={spec.placeholder || (inputType === 'date' ? 'YYYY-MM-DD' : '')}
        multiline={!!spec.multiline}
        onCommit={onCommit}
        className={className}
      />
    );
  }

  // ── panel_map ──────────────────────────────────────────────────────────
  if (inputType === 'panel_map') {
    const panels: { id: string; label: string }[] = spec.panels || [];
    const unit = spec.unit || 'µm';
    return (
      <div className={`my-2 ${className}`}>
        <div className="text-xs text-slate-400 mb-2">
          Lackdicke pro Panel ({unit}) · warn &gt; {spec.warn_above || 250}
        </div>
        <div className="space-y-1">
          {panels.map((p) => {
            const v = (value || {})[p.id];
            return (
              <div key={p.id} className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300 flex-1">{p.label}</span>
                <DebouncedInput
                  inputType="number"
                  value={v}
                  compact
                  onCommit={(n) => {
                    const next = { ...(value || {}) };
                    if (n === null || n === undefined || n === '') delete next[p.id];
                    else next[p.id] = n;
                    onCommit(next);
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── per_corner ─────────────────────────────────────────────────────────
  if (inputType === 'per_corner') {
    const corners: { id: string; label: string }[] = spec.corners || [];
    const field = spec.field || 'value';
    const unit = spec.unit || '';
    return (
      <div className={`my-2 ${className}`}>
        <div className="text-xs text-slate-400 mb-2">
          {field}{unit ? ` (${unit})` : ''}
          {spec.warn_below ? ` · warn < ${spec.warn_below}` : ''}
          {spec.critical_below ? ` · crit < ${spec.critical_below}` : ''}
        </div>
        <div className="space-y-1">
          {corners.map((c) => {
            const cv = (value || {})[c.id];
            const raw = cv && typeof cv === 'object' ? cv[field] : cv;
            return (
              <div key={c.id} className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300 flex-1">{c.label}</span>
                <DebouncedInput
                  inputType={field === 'dot_code' ? 'text' : 'number'}
                  value={raw}
                  compact
                  onCommit={(parsed) => {
                    const next = { ...(value || {}) };
                    if (parsed === null || parsed === undefined || parsed === '') delete next[c.id];
                    else next[c.id] = { [field]: parsed };
                    onCommit(next);
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── fluid_level ────────────────────────────────────────────────────────
  if (inputType === 'fluid_level') {
    const fluids: { id: string; label: string }[] = spec.fluids || [];
    const levels: string[] = spec.levels || ['min', 'mid', 'max'];
    const tones: Record<string, string> = { min: 'text-red-400 border-red-500 bg-red-500/20', mid: 'text-blue-300 border-blue-400 bg-blue-400/20', max: 'text-green-300 border-green-400 bg-green-400/20' };
    return (
      <div className={`my-2 space-y-3 ${className}`}>
        {fluids.map((f) => {
          const cur = (value || {})[f.id];
          return (
            <div key={f.id}>
              <div className="text-xs text-slate-300 mb-1">{f.label}</div>
              <div className="flex gap-2">
                {levels.map((lvl) => {
                  const active = cur === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      data-testid={`typed-fluid-${f.id}-${lvl}`}
                      onClick={() => onCommit({ ...(value || {}), [f.id]: lvl })}
                      className={`flex-1 py-1.5 rounded border text-xs font-semibold transition ${
                        active ? tones[lvl] || 'bg-yellow-500/20 border-yellow-500 text-yellow-200' : 'border-slate-600 text-slate-400 hover:border-slate-400'
                      }`}
                    >
                      {lvl.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return null;
}

// ───────────────────────────────────────────────────────────────────────
function DebouncedInput({
  inputType, value, onCommit, placeholder, multiline, compact, className = '',
}: any) {
  const [local, setLocal] = useState<string>(value !== undefined && value !== null ? String(value) : '');
  useEffect(() => {
    setLocal(value !== undefined && value !== null ? String(value) : '');
  }, [value]);
  const commit = () => {
    if (inputType === 'number') {
      const n = parseFloat(local);
      onCommit(Number.isFinite(n) ? n : null);
    } else if (inputType === 'date') {
      onCommit(local || null);
    } else {
      onCommit(local || null);
    }
  };
  const baseClass = `bg-slate-900 border border-slate-700 rounded px-2 text-slate-100 text-sm focus:outline-none focus:border-yellow-500 ${
    compact ? 'py-1 w-24 text-right' : 'py-2 w-full'
  } ${className}`;
  if (multiline) {
    return (
      <textarea
        value={local}
        placeholder={placeholder}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setLocal(e.target.value)}
        onBlur={commit}
        rows={3}
        className={baseClass + ' resize-y min-h-[80px]'}
      />
    );
  }
  return (
    <input
      type={inputType === 'date' ? 'date' : inputType === 'number' ? 'number' : 'text'}
      value={local}
      placeholder={placeholder}
      onChange={(e: ChangeEvent<HTMLInputElement>) => setLocal(e.target.value)}
      onBlur={commit}
      className={baseClass}
    />
  );
}
