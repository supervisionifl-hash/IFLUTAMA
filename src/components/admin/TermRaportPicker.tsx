import { useState, useEffect } from 'react';
import {
  coverageLabel,
  currentTermRaport,
  parsePeriodName,
  periodNameFor,
  type RaportNo,
} from '../../lib/termRaport';

/** Pilih masa jabatan (tahun mulai bebas) & raport; hasilnya mengisi nama periode (tetap bisa diketik manual). */
export function TermRaportPicker({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const current = currentTermRaport();
  const selected = parsePeriodName(value);
  const [yearInput, setYearInput] = useState(String(selected?.startYear ?? current.startYear));
  const [raportNo, setRaportNo] = useState<RaportNo>(selected?.no ?? current.no);

  useEffect(() => {
    if (selected) {
      setYearInput(String(selected.startYear));
      setRaportNo(selected.no);
    }
  }, [selected?.startYear, selected?.no]);

  const parsedYear = Number(yearInput);
  const validYear = Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 9999;

  const applySelection = (y: number, no: RaportNo) => {
    if (!Number.isInteger(y) || y < 1900 || y > 9999) return;
    onChange(periodNameFor(y, no));
  };

  return (
    <div className="mb-2 flex flex-col sm:flex-row gap-2">
      <div className="flex items-center gap-2 shrink-0">
        <label className="text-xs font-semibold text-[#334E68] whitespace-nowrap">
          Masa Jabatan
        </label>
        <input
          type="number"
          min={1900}
          max={9999}
          step={1}
          aria-label="Tahun mulai masa jabatan"
          value={yearInput}
          onChange={(e) => {
            const raw = e.target.value;
            setYearInput(raw);
            const y = Number(raw);
            if (raw.length === 4 && Number.isInteger(y) && y >= 1900 && y <= 9999) {
              applySelection(y, raportNo);
            }
          }}
          className="w-24 min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono text-[#0F2544]"
        />
        <span className="text-xs font-mono text-[#52637A] whitespace-nowrap">
          / {validYear ? parsedYear + 1 : '—'}
        </span>
      </div>

      <select
        aria-label="Pilih masa jabatan dan raport"
        value={selected ? `${selected.no}` : ''}
        onChange={(e) => {
          const no = Number(e.target.value) as RaportNo;
          if (no !== 1 && no !== 2) return;
          setRaportNo(no);
          if (validYear) applySelection(parsedYear, no);
        }}
        className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#0F2544]"
      >
        <option value="">Pilih raport masa jabatan…</option>
        <option value="1">
          Raport 1 ({validYear ? coverageLabel(parsedYear, 1) : 'Okt – Feb'})
        </option>
        <option value="2">
          Raport 2 ({validYear ? coverageLabel(parsedYear, 2) : 'Mar – Jul'})
        </option>
      </select>
    </div>
  );
}
