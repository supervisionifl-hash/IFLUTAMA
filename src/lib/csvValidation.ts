import {
  getMeetingParticipants,
  normalizeMemberCategoryInput,
  truncate2Num,
} from './attendanceUtils';
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceMeeting,
  ParsedAssignmentRow,
  ParsedMeetingCsvRow,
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

