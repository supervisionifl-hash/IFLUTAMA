import {
  getMeetingParticipants,
  normalizeMemberCategoryInput,
  truncate2Num,
} from './attendanceUtils';
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceEventType,
  AttendanceMeeting,
  MeetingRequirement,
  MeetingStatus,
  MeetingType,
  ParsedAssignmentRow,
  ParsedEventCsvRow,
  ParsedMeetingCsvRow,
  ParsedMeetingListCsvRow,
  ParsedMemberRow,
} from './types';
import {
  isValid5DigitCode,
  isValidWhatsapp,
  normalizeCodeString,
  normalizeRelationship,
  normalizeWhatsapp,
  parseCsvMatrix,
} from './utils';

function pickColumn(row: string[], headers: string[], aliases: string[]): string {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1 && idx < row.length) {
      return row[idx] ?? '';
    }
  }
  return '';
}

export interface MemberCsvPreview {
  rows: ParsedMemberRow[];
  errorCount: number;
  warningCount: number;
  headerError: string | null;
}

export function parseAndValidateMembersCsv(
  rawText: string,
  existingMembers: AdminMember[] = [],
  replaceExisting = false,
  events: AttendanceEvent[] = []
): MemberCsvPreview {
  const { headers, rows } = parseCsvMatrix(rawText);
  if (headers.length === 0) {
    return { rows: [], errorCount: 0, warningCount: 0, headerError: 'File CSV kosong atau tidak dapat dibaca.' };
  }

  const hasKode = headers.some((h) => ['kode', 'code', 'kode_unik', 'pin'].includes(h));
  const hasNama = headers.some((h) => ['nama', 'name', 'nama_lengkap'].includes(h));
  if (!hasKode || !hasNama) {
    return {
      rows: [],
      errorCount: 1,
      warningCount: 0,
      headerError:
        'Kolom wajib tidak lengkap. Pastikan baris header memuat minimal: kode, nama, jabatan, departemen, divisi, email.',
    };
  }

  const seenCodes = new Map<string, number>();
  const seenNames = new Map<string, number>();

  if (!replaceExisting) {
    for (const m of existingMembers) {
      seenCodes.set(m.code, -1);
      seenNames.set(m.name.trim().toLowerCase(), -1);
    }
  }

  const eventByNameLower = new Map<string, AttendanceEvent>();
  for (const ev of events) {
    eventByNameLower.set(ev.name.trim().toLowerCase(), ev);
  }

  const parsed: ParsedMemberRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((rawRow, idx) => {
    const kode = normalizeCodeString(pickColumn(rawRow, headers, ['kode', 'code', 'kode_unik', 'pin']));
    const nama = pickColumn(rawRow, headers, ['nama', 'name', 'nama_lengkap']).trim();
    const jabatan = pickColumn(rawRow, headers, ['jabatan', 'role', 'posisi', 'position']).trim();
    const departemen = pickColumn(rawRow, headers, ['departemen', 'department', 'dept']).trim();
    const divisi = pickColumn(rawRow, headers, ['divisi', 'division', 'div']).trim();
    const email = pickColumn(rawRow, headers, ['email', 'e-mail', 'mail']).trim();
    const rawWa = pickColumn(rawRow, headers, ['whatsapp', 'wa', 'no_wa', 'nomor_wa', 'no._wa', 'hp', 'no_hp']).trim();
    const whatsapp = normalizeWhatsapp(rawWa);
    const kategoriRaw = pickColumn(rawRow, headers, ['kategori', 'category', 'tipe']).trim();
    const eventRaw = pickColumn(rawRow, headers, ['event', 'events', 'program_projek', 'kegiatan']).trim();

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!nama) {
      errors.push('Nama kosong.');
    } else if (nama.length > 160) {
      errors.push('Nama melebihi 160 karakter.');
    }

    if (!kode) {
      errors.push('Kode kosong.');
    } else if (!isValid5DigitCode(kode)) {
      errors.push(`Kode "${kode}" harus tepat 5 digit angka (angka 0 di depan dipertahankan).`);
    } else if (seenCodes.has(kode)) {
      const prev = seenCodes.get(kode);
      errors.push(
        prev === -1
          ? `Kode "${kode}" kembar dengan anggota yang sudah tersimpan.`
          : `Kode "${kode}" kembar dengan baris ${prev}.`
      );
    } else {
      seenCodes.set(kode, idx + 2);
    }

    const nameKey = nama.toLowerCase();
    if (nama && seenNames.has(nameKey)) {
      const prev = seenNames.get(nameKey);
      warnings.push(
        prev === -1
          ? `Nama "${nama}" sudah ada di data tersimpan.`
          : `Nama "${nama}" duplikat dengan baris ${prev}.`
      );
    } else if (nama) {
      seenNames.set(nameKey, idx + 2);
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      warnings.push(`Format email "${email}" perlu diperiksa.`);
    }

    if (rawWa && !isValidWhatsapp(whatsapp)) {
      warnings.push(`Nomor WA "${rawWa}" tidak valid (gunakan format 08xx / 628xx).`);
    }

    if (!departemen) {
      warnings.push('Departemen kosong.');
    }

    // Kategori validation
    const normalizedKat = normalizeMemberCategoryInput(kategoriRaw);
    const kategori = normalizedKat ?? 'staf';
    if (kategoriRaw && !normalizedKat) {
      errors.push(
        `Kategori "${kategoriRaw}" tidak dikenal. Gunakan: staf, dirman, atau tidak_dinilai.`
      );
    }

    // Event validation (separated by "|")
    const eventTokens = eventRaw
      ? eventRaw
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const resolvedEventIds: string[] = [];
    const resolvedEventNames: string[] = [];
    const unknownEvents: string[] = [];

    if (eventTokens.length > 0) {
      if (kategori === 'dirman') {
        errors.push('Direktur/Manajer (dirman) tidak boleh diisi event.');
      } else if (kategori === 'tidak_dinilai') {
        warnings.push('Kategori "tidak_dinilai" tidak mengikuti penilaian Kehadiran & Keaktifan (event akan diabaikan).');
      } else {
        for (const token of eventTokens) {
          const matched = eventByNameLower.get(token.toLowerCase());
          if (!matched) {
            unknownEvents.push(token);
          } else if (!resolvedEventIds.includes(matched.id)) {
            resolvedEventIds.push(matched.id);
            resolvedEventNames.push(matched.name);
          }
        }
        if (unknownEvents.length > 0) {
          errors.push(`Nama event tidak dikenal: ${unknownEvents.join(', ')}.`);
        }
      }
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex: idx + 2,
      kode,
      nama,
      jabatan,
      departemen,
      divisi,
      email,
      whatsapp: rawWa && !isValidWhatsapp(whatsapp) ? rawWa : whatsapp,
      kategori,
      kategoriRaw,
      eventRaw,
      eventIds: kategori === 'staf' ? resolvedEventIds : [],
      eventNames: kategori === 'staf' ? resolvedEventNames : [],
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount, headerError: null };
}

export interface AssignmentCsvPreview {
  rows: ParsedAssignmentRow[];
  errorCount: number;
  warningCount: number;
  headerError: string | null;
}

export function parseAndValidateAssignmentsCsv(
  rawText: string,
  members: AdminMember[]
): AssignmentCsvPreview {
  const { headers, rows } = parseCsvMatrix(rawText);
  if (headers.length === 0) {
    return { rows: [], errorCount: 0, warningCount: 0, headerError: 'File CSV kosong atau tidak dapat dibaca.' };
  }

  const hasPenilai = headers.some((h) => ['nama_penilai', 'penilai', 'evaluator'].includes(h));
  const hasDinilai = headers.some((h) => ['nama_dinilai', 'dinilai', 'evaluatee'].includes(h));
  const hasPeran = headers.some((h) => ['peran_yang_dinilai', 'peran', 'relasi', 'relationship', 'role'].includes(h));

  if (!hasPenilai || !hasDinilai || !hasPeran) {
    return {
      rows: [],
      errorCount: 1,
      warningCount: 0,
      headerError:
        'Kolom wajib tidak lengkap. Pastikan baris header memuat: nama_penilai, nama_dinilai, peran_yang_dinilai.',
    };
  }

  const memberByName = new Map<string, AdminMember>();
  for (const m of members) {
    memberByName.set(m.name.trim().toLowerCase(), m);
  }

  const seenPairs = new Map<string, number>();
  const parsed: ParsedAssignmentRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((rawRow, idx) => {
    const nama_penilai = pickColumn(rawRow, headers, ['nama_penilai', 'penilai', 'evaluator']).trim();
    const nama_dinilai = pickColumn(rawRow, headers, ['nama_dinilai', 'dinilai', 'evaluatee']).trim();
    const peran_yang_dinilai = pickColumn(rawRow, headers, [
      'peran_yang_dinilai',
      'peran',
      'relasi',
      'relationship',
      'role',
    ]).trim();

    const errors: string[] = [];
    const warnings: string[] = [];

    const evaluator = memberByName.get(nama_penilai.toLowerCase());
    const evaluatee = memberByName.get(nama_dinilai.toLowerCase());
    const normalizedRole = normalizeRelationship(peran_yang_dinilai);

    if (!nama_penilai) {
      errors.push('Nama penilai kosong.');
    } else if (!evaluator) {
      errors.push(`Nama penilai "${nama_penilai}" tidak cocok dengan data anggota.`);
    }

    if (!nama_dinilai) {
      errors.push('Nama dinilai kosong.');
    } else if (!evaluatee) {
      errors.push(`Nama dinilai "${nama_dinilai}" tidak cocok dengan data anggota.`);
    }

    if (!normalizedRole) {
      errors.push(`Peran "${peran_yang_dinilai}" tidak valid. Gunakan: Atasan, Teman Sebaya, atau Bawahan.`);
    }

    if (evaluator && evaluatee) {
      if (evaluator.id === evaluatee.id) {
        errors.push('Penilai dan yang dinilai adalah orang yang sama.');
      } else {
        const pairKey = `${evaluator.id}::${evaluatee.id}`;
        if (seenPairs.has(pairKey)) {
          errors.push(`Pasangan ganda dengan baris ${seenPairs.get(pairKey)}.`);
        } else {
          seenPairs.set(pairKey, idx + 2);
        }
      }
      if (!evaluator.active) {
        warnings.push(`Penilai "${evaluator.name}" berstatus nonaktif.`);
      }
      if (!evaluatee.active) {
        warnings.push(`Yang dinilai "${evaluatee.name}" berstatus nonaktif.`);
      }
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex: idx + 2,
      nama_penilai,
      nama_dinilai,
      peran_yang_dinilai,
      normalizedRole,
      evaluatorId: evaluator?.id,
      evaluateeId: evaluatee?.id,
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount, headerError: null };
}

export interface MeetingCsvPreview {
  rows: ParsedMeetingCsvRow[];
  errorCount: number;
  warningCount: number;
  headerError: string | null;
}

function parseScoreCell(raw: string): { value: number | null; error: string | null } {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return { value: null, error: null };
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { value: null, error: `Nilai "${raw.trim()}" bukan angka yang valid.` };
  }
  if (num < 0 || num > 100) {
    return { value: null, error: `Nilai ${raw.trim()} harus di antara 0–100.` };
  }
  return { value: truncate2Num(num), error: null };
}

export function parseAndValidateMeetingCsv(
  rawText: string,
  meeting: AttendanceMeeting,
  allMembers: AdminMember[]
): MeetingCsvPreview {
  const { headers, rows } = parseCsvMatrix(rawText);
  if (headers.length === 0) {
    return {
      rows: [],
      errorCount: 0,
      warningCount: 0,
      headerError: 'File CSV kosong atau tidak dapat dibaca.',
    };
  }

  const hasKode = headers.some((h) => ['kode', 'kode_unik', 'kode unik', 'code'].includes(h));
  if (!hasKode) {
    return {
      rows: [],
      errorCount: 0,
      warningCount: 0,
      headerError: 'Header wajib memuat kolom "kode". Unduh template CSV dari pertemuan ini terlebih dahulu.',
    };
  }

  if (meeting.sifat === 'wajib') {
    const hasAtt = headers.some((h) => ['nilai_kehadiran', 'kehadiran', 'attendance'].includes(h));
    const hasAct = headers.some((h) => ['nilai_keaktifan', 'keaktifan', 'activeness'].includes(h));
    if (!hasAtt || !hasAct) {
      return {
        rows: [],
        errorCount: 0,
        warningCount: 0,
        headerError:
          'Header pertemuan wajib harus memuat kolom: kode, nama, nilai_kehadiran, nilai_keaktifan.',
      };
    }
  } else {
    const hasHadir = headers.some((h) => ['hadir', 'kehadiran', 'present'].includes(h));
    if (!hasHadir) {
      return {
        rows: [],
        errorCount: 0,
        warningCount: 0,
        headerError:
          'Header pertemuan tidak wajib harus memuat kolom: kode, nama, hadir (diisi "ya" atau kosong).',
      };
    }
  }

  const memberByCode = new Map<string, AdminMember>();
  for (const m of allMembers) {
    memberByCode.set(normalizeCodeString(m.code), m);
  }
  const participants = getMeetingParticipants(allMembers, meeting);
  const participantIdSet = new Set(participants.map((p) => p.id));

  const seenCodes = new Map<string, number>();
  const parsed: ParsedMeetingCsvRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((row, idx) => {
    const rowIndex = idx + 2;
    const errors: string[] = [];
    const warnings: string[] = [];

    const rawCode = pickColumn(row, headers, ['kode', 'kode_unik', 'kode unik', 'code']);
    const kode = normalizeCodeString(rawCode);
    const nama = pickColumn(row, headers, ['nama', 'nama_lengkap', 'name']).trim();

    if (!kode) {
      errors.push('Kolom kode wajib diisi.');
    } else if (!isValid5DigitCode(kode)) {
      errors.push(`Kode "${rawCode.trim()}" harus 5 digit angka.`);
    }

    const member = kode ? memberByCode.get(kode) : undefined;
    if (kode && isValid5DigitCode(kode)) {
      if (seenCodes.has(kode)) {
        errors.push(`Kode ${kode} duplikat dengan baris ${seenCodes.get(kode)}.`);
      } else {
        seenCodes.set(kode, rowIndex);
      }

      if (!member) {
        errors.push(`Kode ${kode} tidak ditemukan di daftar anggota periode ini.`);
      } else if (!participantIdSet.has(member.id)) {
        errors.push(`${member.name} (${kode}) bukan peserta pertemuan ini.`);
      }
    }

    let attendance: number | null = null;
    let activeness: number | null = null;
    let present: boolean | null = null;
    let rawAtt = '';
    let rawAct = '';
    let rawHadir = '';

    if (meeting.sifat === 'wajib') {
      rawAtt = pickColumn(row, headers, ['nilai_kehadiran', 'kehadiran', 'attendance']);
      rawAct = pickColumn(row, headers, ['nilai_keaktifan', 'keaktifan', 'activeness']);
      const parsedAtt = parseScoreCell(rawAtt);
      const parsedAct = parseScoreCell(rawAct);
      attendance = parsedAtt.value;
      activeness = parsedAct.value;
      if (parsedAtt.error) errors.push(`Kehadiran: ${parsedAtt.error}`);
      if (parsedAct.error) errors.push(`Keaktifan: ${parsedAct.error}`);
      if (!parsedAtt.error && attendance === null) {
        warnings.push('Nilai kehadiran kosong — disimpan null dan dihitung 0 (0*).');
      }
      if (!parsedAct.error && activeness === null) {
        warnings.push('Nilai keaktifan kosong — disimpan null dan dihitung 0 (0*).');
      }
    } else {
      rawHadir = pickColumn(row, headers, ['hadir', 'kehadiran', 'present']).trim();
      const lowerHadir = rawHadir.toLowerCase();
      if (lowerHadir === '') {
        present = false;
      } else if (lowerHadir === 'ya') {
        present = true;
      } else {
        errors.push(`Kolom "hadir" hanya boleh diisi "ya" atau dikosongkan (ditemukan "${rawHadir}").`);
        present = null;
      }
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex,
      kode,
      nama: member?.name || nama,
      memberId: member?.id,
      rawAtt,
      rawAct,
      rawHadir,
      attendance,
      activeness,
      present,
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount, headerError: null };
}

export interface EventCsvPreview {
  rows: ParsedEventCsvRow[];
  errorCount: number;
  warningCount: number;
  headerError: string | null;
}

export function parseAndValidateEventsCsv(
  rawText: string,
  existingEvents: AttendanceEvent[] = []
): EventCsvPreview {
  const { headers, rows } = parseCsvMatrix(rawText);
  if (headers.length === 0) {
    return { rows: [], errorCount: 0, warningCount: 0, headerError: 'File CSV kosong atau tidak dapat dibaca.' };
  }

  const hasNama = headers.some((h) => ['nama', 'nama_event', 'name', 'event'].includes(h));
  const hasJenis = headers.some((h) => ['jenis', 'tipe', 'type', 'kategori'].includes(h));
  if (!hasNama || !hasJenis) {
    return {
      rows: [],
      errorCount: 1,
      warningCount: 0,
      headerError: 'Header wajib memuat kolom: nama, jenis (program atau projek). Kolom urutan bersifat opsional.',
    };
  }

  const existingByName = new Map<string, AttendanceEvent>();
  let maxProgramOrder = 0;
  let maxProjekOrder = 0;
  for (const ev of existingEvents) {
    existingByName.set(ev.name.trim().toLowerCase(), ev);
    if (ev.type === 'program') maxProgramOrder = Math.max(maxProgramOrder, ev.order || 0);
    if (ev.type === 'projek') maxProjekOrder = Math.max(maxProjekOrder, ev.order || 0);
  }

  const seenNames = new Map<string, number>();
  const parsed: ParsedEventCsvRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((row, idx) => {
    const rowIndex = idx + 2;
    const errors: string[] = [];
    const warnings: string[] = [];

    const name = pickColumn(row, headers, ['nama', 'nama_event', 'name', 'event']).trim();
    const typeRaw = pickColumn(row, headers, ['jenis', 'tipe', 'type', 'kategori']).trim();
    const orderRaw = pickColumn(row, headers, ['urutan', 'order', 'no']).trim();

    if (!name) {
      errors.push('Nama event wajib diisi.');
    } else if (name.length > 120) {
      errors.push('Nama event melebihi 120 karakter.');
    } else {
      const key = name.toLowerCase();
      if (seenNames.has(key)) {
        errors.push(`Nama event "${name}" duplikat dengan baris ${seenNames.get(key)}.`);
      } else {
        seenNames.set(key, rowIndex);
      }
    }

    const typeLower = typeRaw.toLowerCase();
    let type: AttendanceEventType = 'program';
    if (typeLower === 'program') {
      type = 'program';
    } else if (typeLower === 'projek' || typeLower === 'project') {
      type = 'projek';
    } else {
      errors.push(`Jenis "${typeRaw || '(kosong)'}" harus "program" atau "projek".`);
    }

    const existing = name ? existingByName.get(name.toLowerCase()) : undefined;
    let order = 1;
    if (orderRaw) {
      const num = Number(orderRaw);
      if (!Number.isInteger(num) || num < 0 || num > 10000) {
        errors.push(`Urutan "${orderRaw}" harus bilangan bulat 0–10000.`);
      } else {
        order = num;
      }
    } else if (existing) {
      order = existing.order || 1;
    } else if (type === 'program') {
      maxProgramOrder += 1;
      order = maxProgramOrder;
    } else {
      maxProjekOrder += 1;
      order = maxProjekOrder;
    }

    let action: 'create' | 'update' = 'create';
    if (existing) {
      action = 'update';
      warnings.push('Event sudah ada — akan memperbarui jenis/urutan tanpa menghapus anggota atau pertemuan.');
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex,
      name,
      typeRaw,
      type,
      order,
      action,
      matchedEventId: existing?.id,
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount, headerError: null };
}

export interface MeetingListCsvPreview {
  rows: ParsedMeetingListCsvRow[];
  errorCount: number;
  warningCount: number;
  headerError: string | null;
}

function normalizeCsvDate(raw: string): { date: string; error: string | null } {
  const s = raw.trim();
  if (!s) return { date: '', error: null };
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return { date: s, error: null };
    }
    return { date: s, error: `Tanggal "${s}" tidak valid.` };
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return {
        date: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        error: null,
      };
    }
    return { date: s, error: `Tanggal "${s}" tidak valid.` };
  }
  return { date: s.slice(0, 32), error: `Format tanggal "${s}" tidak dikenali (gunakan YYYY-MM-DD atau DD/MM/YYYY).` };
}

export function parseAndValidateMeetingsListCsv(
  rawText: string,
  events: AttendanceEvent[],
  existingMeetings: AttendanceMeeting[] = []
): MeetingListCsvPreview {
  const { headers, rows } = parseCsvMatrix(rawText);
  if (headers.length === 0) {
    return { rows: [], errorCount: 0, warningCount: 0, headerError: 'File CSV kosong atau tidak dapat dibaca.' };
  }

  const hasNama = headers.some((h) => ['nama', 'nama_pertemuan', 'pertemuan', 'name'].includes(h));
  const hasJenis = headers.some((h) => ['jenis', 'tipe', 'type'].includes(h));
  if (!hasNama || !hasJenis) {
    return {
      rows: [],
      errorCount: 1,
      warningCount: 0,
      headerError:
        'Header wajib memuat minimal kolom: nama, jenis (event | bersama | dirman). Kolom lainnya: tanggal, urutan, event, sifat, dirman_ikut, status.',
    };
  }

  const eventByNameLower = new Map<string, AttendanceEvent>();
  for (const ev of events) {
    eventByNameLower.set(ev.name.trim().toLowerCase(), ev);
  }

  const existingByKey = new Map<string, AttendanceMeeting>();
  let maxOrder = 0;
  for (const mt of existingMeetings) {
    existingByKey.set(`${mt.name.trim().toLowerCase()}::${mt.jenis}`, mt);
    maxOrder = Math.max(maxOrder, mt.order || 0);
  }

  const seenKeys = new Map<string, number>();
  const parsed: ParsedMeetingListCsvRow[] = [];
  let errorCount = 0;
  let warningCount = 0;

  rows.forEach((row, idx) => {
    const rowIndex = idx + 2;
    const errors: string[] = [];
    const warnings: string[] = [];

    const name = pickColumn(row, headers, ['nama', 'nama_pertemuan', 'pertemuan', 'name']).trim();
    const dateRaw = pickColumn(row, headers, ['tanggal', 'date', 'tgl']).trim();
    const orderRaw = pickColumn(row, headers, ['urutan', 'order', 'no']).trim();
    const jenisRaw = pickColumn(row, headers, ['jenis', 'tipe', 'type']).trim();
    const eventRaw = pickColumn(row, headers, ['event', 'events', 'nama_event', 'program_projek']).trim();
    const sifatRaw = pickColumn(row, headers, ['sifat', 'requirement', 'wajib']).trim();
    const includeDirmanRaw = pickColumn(row, headers, ['dirman_ikut', 'include_dirman', 'dirman', 'ikut_dirman']).trim();
    const statusRaw = pickColumn(row, headers, ['status']).trim();

    if (!name) {
      errors.push('Nama pertemuan wajib diisi.');
    } else if (name.length > 160) {
      errors.push('Nama pertemuan melebihi 160 karakter.');
    }

    const jenisLower = jenisRaw.toLowerCase();
    let jenis: MeetingType = 'event';
    let validJenis = true;
    if (jenisLower === 'event') {
      jenis = 'event';
    } else if (jenisLower === 'bersama' || jenisLower === 'event bersama' || jenisLower === 'event_bersama') {
      jenis = 'bersama';
    } else if (jenisLower === 'dirman' || jenisLower === 'direktur & manajer' || jenisLower === 'direktur/manajer') {
      jenis = 'dirman';
    } else {
      validJenis = false;
      errors.push(`Jenis "${jenisRaw || '(kosong)'}" harus salah satu dari: event, bersama, dirman.`);
    }

    const key = `${name.toLowerCase()}::${jenis}`;
    if (name && validJenis) {
      if (seenKeys.has(key)) {
        errors.push(`Pertemuan "${name}" (${jenis}) duplikat dengan baris ${seenKeys.get(key)}.`);
      } else {
        seenKeys.set(key, rowIndex);
      }
    }

    const dateParsed = normalizeCsvDate(dateRaw);
    if (dateParsed.error) errors.push(dateParsed.error);

    const existing = name && validJenis ? existingByKey.get(key) : undefined;
    let order = 1;
    if (orderRaw) {
      const num = Number(orderRaw);
      if (!Number.isInteger(num) || num < 0 || num > 10000) {
        errors.push(`Urutan "${orderRaw}" harus bilangan bulat 0–10000.`);
      } else {
        order = num;
      }
    } else if (existing) {
      order = existing.order || 1;
    } else {
      maxOrder += 1;
      order = maxOrder;
    }

    const eventIds: string[] = [];
    const eventNames: string[] = [];
    if (validJenis && jenis === 'event') {
      if (!eventRaw) {
        errors.push('Kolom "event" wajib diisi untuk pertemuan jenis "event" (pisahkan beberapa event dengan "|").');
      } else {
        const parts = eventRaw
          .split('|')
          .map((p) => p.trim())
          .filter(Boolean);
        const seenEvIds = new Set<string>();
        const unknown: string[] = [];
        for (const p of parts) {
          const ev = eventByNameLower.get(p.toLowerCase());
          if (!ev) {
            unknown.push(p);
          } else if (!seenEvIds.has(ev.id)) {
            seenEvIds.add(ev.id);
            eventIds.push(ev.id);
            eventNames.push(ev.name);
          }
        }
        if (unknown.length > 0) {
          errors.push(`Event tidak dikenal: ${unknown.join(', ')}. Impor atau tambahkan event terlebih dahulu.`);
        }
      }
    } else if (validJenis && eventRaw) {
      warnings.push(`Kolom "event" diabaikan untuk jenis "${jenis}".`);
    }

    let sifat: MeetingRequirement = 'wajib';
    const sifatLower = sifatRaw.toLowerCase().replace(/\s+/g, '_');
    if (sifatLower === '' || sifatLower === 'wajib' || sifatLower === 'ya') {
      sifat = 'wajib';
    } else if (sifatLower === 'tidak_wajib' || sifatLower === 'opsional' || sifatLower === 'tidak') {
      if (validJenis && jenis === 'bersama') {
        sifat = 'tidak_wajib';
      } else {
        sifat = 'wajib';
        warnings.push(`Pertemuan jenis "${jenis}" selalu Wajib (nilai "${sifatRaw}" disesuaikan).`);
      }
    } else {
      errors.push(`Sifat "${sifatRaw}" tidak valid (gunakan "wajib" atau "tidak wajib").`);
    }

    let includeDirman = false;
    const dirmanLower = includeDirmanRaw.toLowerCase();
    if (dirmanLower === '' || dirmanLower === 'tidak' || dirmanLower === 'false' || dirmanLower === '0' || dirmanLower === 'no') {
      includeDirman = false;
    } else if (dirmanLower === 'ya' || dirmanLower === 'true' || dirmanLower === '1' || dirmanLower === 'yes') {
      if (validJenis && jenis === 'bersama') {
        includeDirman = true;
      } else {
        includeDirman = false;
        warnings.push(`Opsi "dirman_ikut" hanya berlaku untuk jenis "bersama" (diabaikan).`);
      }
    } else {
      errors.push(`Kolom "dirman_ikut" harus diisi "ya", "tidak", atau dikosongkan (ditemukan "${includeDirmanRaw}").`);
    }

    let status: MeetingStatus = 'draf';
    const statusLower = statusRaw.toLowerCase();
    if (statusLower === '' || statusLower === 'draf' || statusLower === 'draft') {
      status = 'draf';
    } else if (statusLower === 'selesai' || statusLower === 'done' || statusLower === 'final') {
      status = 'selesai';
    } else {
      errors.push(`Status "${statusRaw}" harus "draf" atau "selesai".`);
    }

    let action: 'create' | 'update' = 'create';
    if (existing) {
      action = 'update';
      warnings.push('Pertemuan sudah ada — memperbarui pengaturan tanpa menghapus nilai presensi yang sudah tersimpan.');
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex,
      name,
      dateRaw,
      date: dateParsed.date,
      order,
      jenisRaw,
      jenis,
      eventRaw,
      eventIds,
      eventNames,
      sifatRaw,
      sifat,
      includeDirmanRaw,
      includeDirman,
      statusRaw,
      status,
      action,
      matchedMeetingId: existing?.id,
      errors,
      warnings,
    });
  });

  return { rows: parsed, errorCount, warningCount, headerError: null };
}

