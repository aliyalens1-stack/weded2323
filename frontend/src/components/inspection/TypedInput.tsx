/**
 * UX-3B — TypedInput
 *
 * Renders a polymorphic editor for typed checklist items (panel_map,
 * per_corner, fluid_level, enum, date, number, bool, text). Backend stores
 * the result in `item.value`; status is auto-derived server-side from value
 * unless inspector overrides.
 *
 * Designed to be dropped into the existing inspection screen between the
 * item header and the status buttons.
 */
import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView } from 'react-native';

type Props = {
  inputType: string;
  inputSpec?: any;
  value?: any;
  colors: any;
  onCommit: (next: any) => void;
};

export default function TypedInput({ inputType, inputSpec, value, colors, onCommit }: Props) {
  const spec = inputSpec || {};

  // ── enum ───────────────────────────────────────────────────────────────
  if (inputType === 'enum') {
    const opts: { id: string; label: string }[] = spec.options || [];
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6, marginBottom: 8 }}>
        {opts.map((opt) => {
          const active = value === opt.id;
          return (
            <TouchableOpacity
              key={opt.id}
              onPress={() => onCommit(opt.id)}
              testID={`typed-enum-${opt.id}`}
              style={{
                paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14,
                borderWidth: 1,
                backgroundColor: active ? colors.primary + '20' : 'transparent',
                borderColor: active ? colors.primary : colors.border,
              }}
            >
              <Text style={{ color: active ? colors.primary : colors.text, fontSize: 12, fontWeight: '500' }}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  // ── bool ───────────────────────────────────────────────────────────────
  if (inputType === 'bool') {
    return (
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 8 }}>
        {[true, false].map((v) => {
          const active = value === v;
          return (
            <TouchableOpacity
              key={String(v)}
              onPress={() => onCommit(v)}
              testID={`typed-bool-${v}`}
              style={{
                flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1,
                alignItems: 'center',
                backgroundColor: active ? colors.primary + '20' : 'transparent',
                borderColor: active ? colors.primary : colors.border,
              }}
            >
              <Text style={{ color: active ? colors.primary : colors.text, fontSize: 13, fontWeight: '600' }}>
                {v ? 'YES' : 'NO'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  // ── date ───────────────────────────────────────────────────────────────
  if (inputType === 'date') {
    return (
      <DebouncedText
        placeholder="YYYY-MM-DD"
        value={value ? String(value) : ''}
        onCommit={(t) => onCommit(t || null)}
        colors={colors}
        testID="typed-date"
      />
    );
  }

  // ── number ─────────────────────────────────────────────────────────────
  if (inputType === 'number') {
    return (
      <DebouncedText
        placeholder={spec.unit ? `Number (${spec.unit})` : 'Number'}
        keyboardType="numeric"
        value={value !== undefined && value !== null ? String(value) : ''}
        onCommit={(t) => {
          const n = parseFloat(t);
          onCommit(Number.isFinite(n) ? n : null);
        }}
        colors={colors}
        testID="typed-number"
      />
    );
  }

  // ── text ───────────────────────────────────────────────────────────────
  if (inputType === 'text') {
    return (
      <DebouncedText
        placeholder={spec.placeholder || ''}
        multiline={!!spec.multiline}
        value={value ? String(value) : ''}
        onCommit={(t) => onCommit(t || null)}
        colors={colors}
        testID="typed-text"
      />
    );
  }

  // ── panel_map ──────────────────────────────────────────────────────────
  if (inputType === 'panel_map') {
    const panels: { id: string; label: string }[] = spec.panels || [];
    const unit = spec.unit || 'µm';
    return (
      <View style={{ marginTop: 6, marginBottom: 8 }}>
        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 6 }}>
          Lackdicke pro Panel ({unit}) · warn &gt; {spec.warn_above || 250}
        </Text>
        {panels.map((p) => {
          const v = (value || {})[p.id];
          return (
            <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <Text style={{ flex: 1, fontSize: 12, color: colors.text }} numberOfLines={1}>{p.label}</Text>
              <DebouncedText
                placeholder="—"
                keyboardType="numeric"
                value={v !== undefined && v !== null ? String(v) : ''}
                onCommit={(t) => {
                  const n = parseFloat(t);
                  const next = { ...(value || {}) };
                  if (Number.isFinite(n)) next[p.id] = n; else delete next[p.id];
                  onCommit(next);
                }}
                colors={colors}
                compact
                testID={`typed-panel-${p.id}`}
              />
            </View>
          );
        })}
      </View>
    );
  }

  // ── per_corner ─────────────────────────────────────────────────────────
  if (inputType === 'per_corner') {
    const corners: { id: string; label: string }[] = spec.corners || [];
    const field = spec.field || 'value';
    const unit = spec.unit || '';
    return (
      <View style={{ marginTop: 6, marginBottom: 8 }}>
        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 6 }}>
          {field}{unit ? ` (${unit})` : ''}
          {spec.warn_below ? ` · warn < ${spec.warn_below}` : ''}
          {spec.critical_below ? ` · crit < ${spec.critical_below}` : ''}
        </Text>
        {corners.map((c) => {
          const cv = (value || {})[c.id];
          const raw = cv && typeof cv === 'object' ? cv[field] : cv;
          return (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <Text style={{ flex: 1, fontSize: 12, color: colors.text }} numberOfLines={1}>{c.label}</Text>
              <DebouncedText
                placeholder="—"
                keyboardType={field === 'dot_code' ? 'default' : 'numeric'}
                value={raw !== undefined && raw !== null ? String(raw) : ''}
                onCommit={(t) => {
                  const next = { ...(value || {}) };
                  let parsed: any = t;
                  if (field !== 'dot_code') {
                    const n = parseFloat(t);
                    parsed = Number.isFinite(n) ? n : null;
                  } else {
                    parsed = t || null;
                  }
                  if (parsed === null || parsed === '') delete next[c.id];
                  else next[c.id] = { [field]: parsed };
                  onCommit(next);
                }}
                colors={colors}
                compact
                testID={`typed-corner-${c.id}`}
              />
            </View>
          );
        })}
      </View>
    );
  }

  // ── fluid_level ────────────────────────────────────────────────────────
  if (inputType === 'fluid_level') {
    const fluids: { id: string; label: string }[] = spec.fluids || [];
    const levels: string[] = spec.levels || ['min', 'mid', 'max'];
    return (
      <View style={{ marginTop: 6, marginBottom: 8 }}>
        {fluids.map((f) => {
          const cur = (value || {})[f.id];
          return (
            <View key={f.id} style={{ marginBottom: 6 }}>
              <Text style={{ fontSize: 12, color: colors.text, marginBottom: 4 }}>{f.label}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {levels.map((lvl) => {
                  const active = cur === lvl;
                  const tone = lvl === 'min' ? '#ef4444' : lvl === 'mid' ? '#3b82f6' : '#22c55e';
                  return (
                    <TouchableOpacity
                      key={lvl}
                      onPress={() => onCommit({ ...(value || {}), [f.id]: lvl })}
                      testID={`typed-fluid-${f.id}-${lvl}`}
                      style={{
                        flex: 1, paddingVertical: 6, borderRadius: 6, borderWidth: 1,
                        alignItems: 'center',
                        backgroundColor: active ? tone + '20' : 'transparent',
                        borderColor: active ? tone : colors.border,
                      }}
                    >
                      <Text style={{ color: active ? tone : colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                        {lvl.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          );
        })}
      </View>
    );
  }

  return null;
}

// Debounced text input with commit on blur, doesn't refire on every keystroke.
function DebouncedText({
  value, onCommit, placeholder, keyboardType, multiline, colors, compact, testID,
}: any) {
  const [local, setLocal] = useState(value);
  useEffect(() => { setLocal(value); }, [value]);
  return (
    <TextInput
      testID={testID}
      value={local}
      onChangeText={setLocal}
      onEndEditing={(e) => onCommit(e.nativeEvent.text)}
      placeholder={placeholder}
      keyboardType={keyboardType || 'default'}
      multiline={!!multiline}
      placeholderTextColor={colors.textMuted}
      style={{
        backgroundColor: colors.background,
        color: colors.text,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 6,
        paddingHorizontal: 8,
        paddingVertical: compact ? 4 : 8,
        fontSize: 13,
        minWidth: compact ? 80 : undefined,
        textAlign: compact ? 'right' : 'left',
        minHeight: multiline ? 60 : undefined,
        flex: compact ? 0 : 1,
      }}
    />
  );
}
