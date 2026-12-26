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
  EventAttendanceCsvCell,
  EventAttendanceCsvColumn,
  MeetingRequirement,
  MeetingStatus,
  MeetingType,
  ParsedAssignmentRow,
  ParsedEventAttendanceCsvRow,
  ParsedEventCsvRow,
  ParsedMeetingCsvRow,
  ParsedMeetingListCsvRow,
  ParsedMemberRow,
} from './types';
import {
  formatCodeDisplay,
  isValidLegacyCode,
  isValidLoginOrCsvCode,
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
      seenCodes.set(normalizeCodeString(m.code), -1);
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
    const rawKode = pickColumn(rawRow, headers, ['kode', 'code', 'kode_unik', 'pin']);
    const kodeNorm = normalizeCodeString(rawKode);
    const kode = kodeNorm ? formatCodeDisplay(kodeNorm) : '';
    const nama = pickColumn(rawRow, headers, ['nama', 'name', 'nama_lengkap']).trim();
    const jabatan = pickColumn(rawRow, headers, ['jabatan', 'role', 'posisi', 'position']).trim();
    const departemen = pickColumn(rawRow, headers, ['departemen', 'department', 'dept']).trim();
    const divisi = pickColumn(rawRow, headers, ['divisi', 'division', 'div']).trim();
    const email = pickColumn(rawRow, headers, ['email', 'e-mail', 'mail']).trim();
    const rawWa = pickColumn(rawRow, headers, ['whatsapp', 'wa', 'no_wa', 'nomor_wa', 'no._wa', 'hp', 'no_hp']).trim();
    const whatsapp = normalizeWhatsapp(rawWa);
    const kategoriRaw = pickColumn(rawRow, headers, ['kategori', 'category', 'tipe']).trim();
    const eventRaw = pickColumn(rawRow, headers, ['event', 'events', 'program_projek', 'kegiatan']).trim();
    const joinDateRaw = pickColumn(rawRow, headers, [
      'tanggal_bergabung',
      'tgl_bergabung',
      'tanggal_masuk',
      'join_date',
      'joindate',
    ]).trim();

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!nama) {
      errors.push('Nama kosong.');
    } else if (nama.length > 160) {
      errors.push('Nama melebihi 160 karakter.');
    }

    if (!kodeNorm) {
      errors.push('Kode kosong.');
    } else if (!isValidLoginOrCsvCode(kodeNorm)) {
      errors.push(`Kode "${rawKode.trim()}" harus berformat XXXX-XXXX-XXXX (12 karakter) atau kode lama 5 digit.`);
    } else if (seenCodes.has(kodeNorm)) {
      const prev = seenCodes.get(kodeNorm);
      errors.push(
        prev === -1
          ? `Kode "${kode}" kembar dengan anggota yang sudah tersimpan.`
          : `Kode "${kode}" kembar dengan baris ${prev}.`
      );
    } else {
      seenCodes.set(kodeNorm, idx + 2);
      if (isValidLegacyCode(kodeNorm)) {
        warnings.push('Kode lama 5 digit terdeteksi. Disarankan migrasi ke format XXXX-XXXX-XXXX.');
      }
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

    // Tanggal bergabung validation (C1, optional)
    let joinDate = '';
    if (joinDateRaw) {
      const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(joinDateRaw);
      const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(joinDateRaw);
      if (isoMatch) {
        joinDate = joinDateRaw;
      } else if (dmyMatch) {
        const [, d, m, y] = dmyMatch;
        joinDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      } else {
        errors.push(`Tanggal bergabung "${joinDateRaw}" tidak valid. Gunakan format YYYY-MM-DD (mis. 2026-08-15).`);
      }
      if (joinDate) {
        const dt = new Date(`${joinDate}T00:00:00Z`);
        if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== joinDate) {
          errors.push(`Tanggal bergabung "${joinDateRaw}" bukan tanggal yang valid.`);
          joinDate = '';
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
      joinDate,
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
    } else if (!isValidLoginOrCsvCode(kode)) {
      errors.push(`Kode "${rawCode.trim()}" harus berformat XXXX-XXXX-XXXX atau kode lama 5 digit.`);
    }

    const member = kode ? memberByCode.get(kode) : undefined;
    if (kode && isValidLoginOrCsvCode(kode)) {
      if (seenCodes.has(kode)) {
        errors.push(`Kode ${formatCodeDisplay(kode)} duplikat dengan baris ${seenCodes.get(kode)}.`);
      } else {
        seenCodes.set(kode, rowIndex);
      }

      if (!member) {
        errors.push(`Kode ${formatCodeDisplay(kode)} tidak ditemukan di daftar anggota periode ini.`);
      } else if (!participantIdSet.has(member.id)) {
        errors.push(`${member.name} (${formatCodeDisplay(kode)}) bukan peserta pertemuan ini.`);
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

export interface EventAttendanceCsvPreview {
  columns: EventAttendanceCsvColumn[];
  rows: ParsedEventAttendanceCsvRow[];
  errorCount: number;
  warningCount: number;
  matchedMeetingsCount: number;
  headerError: string | null;
}

function normalizeHeaderToken(raw: string): string {
  return raw.toLowerCase().trim().replace(/\s+/g, '_');
}

export function getDisambiguatedMeetingLabels(meetings: AttendanceMeeting[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const mt of meetings) {
    const k = mt.name.trim().toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const seenIdx = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const mt of meetings) {
    const clean = mt.name.trim();
    const k = clean.toLowerCase();
    if ((counts.get(k) ?? 0) > 1) {
      const n = (seenIdx.get(k) ?? 0) + 1;
      seenIdx.set(k, n);
      labels.set(mt.id, `${clean} (#${mt.order || n})`);
    } else {
      labels.set(mt.id, clean);
    }
  }
  // Ensure uniqueness even if order numbers also collide
  const used = new Map<string, number>();
  for (const mt of meetings) {
    const cur = labels.get(mt.id) ?? mt.name.trim();
    const key = cur.toLowerCase();
    const prev = used.get(key) ?? 0;
    if (prev > 0) {
      labels.set(mt.id, `${cur} (${mt.id.slice(-4)})`);
    }
    used.set(key, prev + 1);
  }
  return labels;
}

export function buildEventAttendanceCsvTemplate(
  scopeMeetings: AttendanceMeeting[],
  allMembers: AdminMember[]
): { headers: string[]; rows: (string | number | boolean)[][]; participantCount: number } {
  const labels = getDisambiguatedMeetingLabels(scopeMeetings);
  const headers: string[] = ['kode', 'nama'];
  const meetingParticipantSets = new Map<string, Set<string>>();
  const unionMembersMap = new Map<string, AdminMember>();

  for (const mt of scopeMeetings) {
    const label = labels.get(mt.id) ?? mt.name.trim();
    if (mt.sifat === 'wajib') {
      headers.push(`${label} | Kehadiran`);
      headers.push(`${label} | Keaktifan`);
    } else {
      headers.push(`${label} | Hadir`);
    }
    const pts = getMeetingParticipants(allMembers, mt);
    meetingParticipantSets.set(mt.id, new Set(pts.map((p) => p.id)));
    for (const p of pts) {
      unionMembersMap.set(p.id, p);
    }
  }

  const unionMembers = Array.from(unionMembersMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'id')
  );

  const rows: (string | number | boolean)[][] = unionMembers.map((m) => {
    const r: (string | number | boolean)[] = [m.code, m.name];
    for (const mt of scopeMeetings) {
      const isParticipant = meetingParticipantSets.get(mt.id)?.has(m.id) ?? false;
      if (!isParticipant) {
        if (mt.sifat === 'wajib') {
          r.push('-', '-');
        } else {
          r.push('-');
        }
        continue;
      }
      const entry = mt.entries?.[m.id];
      if (mt.sifat === 'wajib') {
        r.push(
          entry?.attendance !== null && entry?.attendance !== undefined ? entry.attendance : '',
          entry?.activeness !== null && entry?.activeness !== undefined ? entry.activeness : ''
        );
      } else {
        r.push(entry?.present === true ? 'ya' : '');
      }
    }
    return r;
  });

  return { headers, rows, participantCount: unionMembers.length };
}

function findMeetingColumnIndex(
  headers: string[],
  label: string,
  suffix: 'kehadiran' | 'keaktifan' | 'hadir'
): number {
  const candidates = [
    `${label} | ${suffix}`,
    `${label}|${suffix}`,
    `${label} - ${suffix}`,
    `${label}-${suffix}`,
    `${label} [${suffix}]`,
    `${label} (${suffix})`,
    `${label}_${suffix}`,
  ].map(normalizeHeaderToken);

  for (const cand of candidates) {
    const idx = headers.indexOf(cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseAndValidateEventAttendanceCsv(
  rawText: string,
  scopeMeetings: AttendanceMeeting[],
  allMembers: AdminMember[]
): EventAttendanceCsvPreview {
  const { headers, rows } = parseCsvMatrix(rawText);
  if (headers.length === 0) {
    return {
      columns: [],
      rows: [],
      errorCount: 0,
      warningCount: 0,
      matchedMeetingsCount: 0,
      headerError: 'File CSV kosong atau tidak dapat dibaca.',
    };
  }

  const hasKode = headers.some((h) => ['kode', 'kode_unik', 'kode unik', 'code'].includes(h));
  if (!hasKode) {
    return {
      columns: [],
      rows: [],
      errorCount: 1,
      warningCount: 0,
      matchedMeetingsCount: 0,
      headerError: 'Header wajib memuat kolom "kode". Unduh template CSV event terlebih dahulu.',
    };
  }

  if (scopeMeetings.length === 0) {
    return {
      columns: [],
      rows: [],
      errorCount: 1,
      warningCount: 0,
      matchedMeetingsCount: 0,
      headerError: 'Event ini belum memiliki pertemuan. Tambahkan pertemuan terlebih dahulu.',
    };
  }

  const labels = getDisambiguatedMeetingLabels(scopeMeetings);
  const columns: EventAttendanceCsvColumn[] = [];
  let matchedMeetingsCount = 0;

  for (const mt of scopeMeetings) {
    const label = labels.get(mt.id) ?? mt.name.trim();
    const rawName = mt.name.trim();
    if (mt.sifat === 'wajib') {
      let attIdx = findMeetingColumnIndex(headers, label, 'kehadiran');
      if (attIdx === -1 && label !== rawName) {
        attIdx = findMeetingColumnIndex(headers, rawName, 'kehadiran');
      }
      let actIdx = findMeetingColumnIndex(headers, label, 'keaktifan');
      if (actIdx === -1 && label !== rawName) {
        actIdx = findMeetingColumnIndex(headers, rawName, 'keaktifan');
      }
      if (attIdx !== -1 || actIdx !== -1) {
        matchedMeetingsCount++;
        columns.push({
          meetingId: mt.id,
          meetingName: label,
          sifat: 'wajib',
          attendanceHeader: attIdx !== -1 ? headers[attIdx] : undefined,
          activenessHeader: actIdx !== -1 ? headers[actIdx] : undefined,
          attendanceColIdx: attIdx,
          activenessColIdx: actIdx,
          presentColIdx: -1,
        });
      }
    } else {
      let presentIdx = findMeetingColumnIndex(headers, label, 'hadir');
      if (presentIdx === -1 && label !== rawName) {
        presentIdx = findMeetingColumnIndex(headers, rawName, 'hadir');
      }
      if (presentIdx !== -1) {
        matchedMeetingsCount++;
        columns.push({
          meetingId: mt.id,
          meetingName: label,
          sifat: 'tidak_wajib',
          presentHeader: headers[presentIdx],
          attendanceColIdx: -1,
          activenessColIdx: -1,
          presentColIdx: presentIdx,
        });
      }
    }
  }

  if (matchedMeetingsCount === 0) {
    return {
      columns: [],
      rows: [],
      errorCount: 1,
      warningCount: 0,
      matchedMeetingsCount: 0,
      headerError:
        'Tidak ada kolom pertemuan yang cocok dengan event ini. Unduh template CSV event agar nama header sesuai (format: "Nama Pertemuan | Kehadiran", "Nama Pertemuan | Keaktifan", atau "Nama Pertemuan | Hadir").',
    };
  }

  const memberByCode = new Map<string, AdminMember>();
  for (const m of allMembers) {
    memberByCode.set(normalizeCodeString(m.code), m);
  }
  const participantSets = new Map<string, Set<string>>();
  for (const mt of scopeMeetings) {
    participantSets.set(mt.id, new Set(getMeetingParticipants(allMembers, mt).map((p) => p.id)));
  }

  const seenCodes = new Map<string, number>();
  const parsed: ParsedEventAttendanceCsvRow[] = [];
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
    } else if (!isValidLoginOrCsvCode(kode)) {
      errors.push(`Kode "${rawCode.trim()}" harus berformat XXXX-XXXX-XXXX atau kode lama 5 digit.`);
    }

    const member = kode ? memberByCode.get(kode) : undefined;
    if (kode && isValidLoginOrCsvCode(kode)) {
      if (seenCodes.has(kode)) {
        errors.push(`Kode ${formatCodeDisplay(kode)} duplikat dengan baris ${seenCodes.get(kode)}.`);
      } else {
        seenCodes.set(kode, rowIndex);
      }
      if (!member) {
        errors.push(`Kode ${formatCodeDisplay(kode)} tidak ditemukan di daftar anggota periode ini.`);
      }
    }

    const cells: Record<string, EventAttendanceCsvCell> = {};
    let isParticipantInAny = false;

    for (const col of columns) {
      const isParticipant = member ? (participantSets.get(col.meetingId)?.has(member.id) ?? false) : false;
      if (isParticipant) isParticipantInAny = true;

      if (col.sifat === 'wajib') {
        const rawAtt = col.attendanceColIdx !== -1 ? (row[col.attendanceColIdx] ?? '').trim() : '';
        const rawAct = col.activenessColIdx !== -1 ? (row[col.activenessColIdx] ?? '').trim() : '';
        const isDashAtt = rawAtt === '-' || rawAtt === '—';
        const isDashAct = rawAct === '-' || rawAct === '—';

        if (!isParticipant) {
          if ((rawAtt !== '' && !isDashAtt) || (rawAct !== '' && !isDashAct)) {
            errors.push(`${col.meetingName}: bukan peserta pertemuan ini (kosongkan atau isi "-").`);
          }
          cells[col.meetingId] = {
            meetingId: col.meetingId,
            isParticipant: false,
            skipped: true,
            rawAtt,
            rawAct,
            rawHadir: '',
            attendance: null,
            activeness: null,
            present: null,
          };
          continue;
        }

        const pAtt = isDashAtt ? { value: null, error: null } : parseScoreCell(rawAtt);
        const pAct = isDashAct ? { value: null, error: null } : parseScoreCell(rawAct);
        if (pAtt.error) errors.push(`${col.meetingName} (Kehadiran): ${pAtt.error}`);
        if (pAct.error) errors.push(`${col.meetingName} (Keaktifan): ${pAct.error}`);

        if (col.attendanceColIdx !== -1 && !pAtt.error && pAtt.value === null) {
          warnings.push(`${col.meetingName}: Kehadiran kosong (dihitung 0*).`);
        }
        if (col.activenessColIdx !== -1 && !pAct.error && pAct.value === null) {
          warnings.push(`${col.meetingName}: Keaktifan kosong (dihitung 0*).`);
        }

        cells[col.meetingId] = {
          meetingId: col.meetingId,
          isParticipant: true,
          skipped: false,
          rawAtt,
          rawAct,
          rawHadir: '',
          attendance: pAtt.value,
          activeness: pAct.value,
          present: null,
        };
      } else {
        const rawHadir = col.presentColIdx !== -1 ? (row[col.presentColIdx] ?? '').trim() : '';
        const isDash = rawHadir === '-' || rawHadir === '—';

        if (!isParticipant) {
          if (rawHadir !== '' && !isDash) {
            errors.push(`${col.meetingName}: bukan peserta pertemuan ini (kosongkan atau isi "-").`);
          }
          cells[col.meetingId] = {
            meetingId: col.meetingId,
            isParticipant: false,
            skipped: true,
            rawAtt: '',
            rawAct: '',
            rawHadir,
            attendance: null,
            activeness: null,
            present: null,
          };
          continue;
        }

        const lower = rawHadir.toLowerCase();
        let present: boolean | null = false;
        if (lower === '' || isDash) {
          present = false;
        } else if (lower === 'ya') {
          present = true;
        } else {
          errors.push(`${col.meetingName}: kolom "Hadir" hanya boleh diisi "ya" atau kosong (ditemukan "${rawHadir}").`);
          present = null;
        }

        cells[col.meetingId] = {
          meetingId: col.meetingId,
          isParticipant: true,
          skipped: false,
          rawAtt: '',
          rawAct: '',
          rawHadir,
          attendance: null,
          activeness: null,
          present,
        };
      }
    }

    if (member && !isParticipantInAny) {
      errors.push(`${member.name} (${kode}) bukan peserta di pertemuan mana pun pada event ini.`);
    }

    if (errors.length > 0) errorCount++;
    if (warnings.length > 0) warningCount++;

    parsed.push({
      rowIndex,
      kode,
      nama: member?.name || nama,
      memberId: member?.id,
      cells,
      errors,
      warnings,
    });
  });

  return {
    columns,
    rows: parsed,
    errorCount,
    warningCount,
    matchedMeetingsCount,
    headerError: null,
  };
}

