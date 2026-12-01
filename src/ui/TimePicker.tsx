// SPDX-License-Identifier: MIT
import type { Ref } from 'preact';
import { useEffect, useState } from 'preact/hooks';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 24-hour time picker that matches the game's HUD: an hour and a minute
 * select. Phones show each one as a scroll wheel, so no keyboard (and no colon
 * key) is needed. The value is minutes after midnight, or null until both an
 * hour and a minute are chosen. Choosing an hour first fills in :00.
 */
export function TimePicker({
  label,
  value,
  onChange,
  hourRef,
  size = 'md',
}: {
  /** names the two selects for screen readers, e.g. "Time on your HUD" */
  label: string;
  value: number | null;
  onChange: (min: number | null) => void;
  hourRef?: Ref<HTMLSelectElement>;
  size?: 'sm' | 'md';
}) {
  const [h, setH] = useState(value == null ? '' : String(Math.floor(value / 60) % 24));
  const [m, setM] = useState(value == null ? '' : String(value % 60));

  // follow changes made from outside (a clock that was set or cleared)
  useEffect(() => {
    const local = h !== '' && m !== '' ? Number(h) * 60 + Number(m) : null;
    if (value === local) return;
    if (value == null) {
      if (local != null) { setH(''); setM(''); }
    } else {
      setH(String(Math.floor(value / 60) % 24));
      setM(String(value % 60));
    }
  }, [value]);

  const emit = (hh: string, mm: string) => onChange(hh !== '' && mm !== '' ? Number(hh) * 60 + Number(mm) : null);
  const pickHour = (hh: string) => {
    const mm = hh === '' ? '' : m === '' ? '0' : m;
    setH(hh);
    setM(mm);
    emit(hh, mm);
  };
  const pickMinute = (mm: string) => {
    setM(mm);
    emit(h, mm);
  };

  return (
    <span class={`time-picker time-picker-${size}`}>
      <select ref={hourRef} aria-label={`${label}, hour`} value={h} onChange={(e) => pickHour((e.target as HTMLSelectElement).value)}>
        <option value="">--</option>
        {HOURS.map((x) => (
          <option key={x} value={String(x)}>
            {pad(x)}
          </option>
        ))}
      </select>
      <span class="time-sep" aria-hidden="true">
        :
      </span>
      <select aria-label={`${label}, minute`} value={m} onChange={(e) => pickMinute((e.target as HTMLSelectElement).value)}>
        <option value="">--</option>
        {MINUTES.map((x) => (
          <option key={x} value={String(x)}>
            {pad(x)}
          </option>
        ))}
      </select>
    </span>
  );
}
