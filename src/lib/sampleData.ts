import type { RelationshipRole } from './types';

export interface SampleMemberSeed {
  kode: string;
  nama: string;
  jabatan: string;
  departemen: string;
  divisi: string;
  email: string;
}

export interface SampleAssignmentSeed {
  nama_penilai: string;
  nama_dinilai: string;
  peran_yang_dinilai: RelationshipRole;
}

// Note: Includes leading-zero codes (00101, 00205) specifically so admin can verify leading-zero login works.
export const SAMPLE_MEMBERS: SampleMemberSeed[] = [
  {
    kode: '00101',
    nama: 'Nadia Pramudita',
    jabatan: 'Executive Director',
    departemen: 'Board of Directors',
    divisi: 'Executive',
    email: 'nadia.contoh@ifl.local',
  },
  {
    kode: '00205',
    nama: 'Raka Mahendra',
    jabatan: 'Head of HRD',
    departemen: 'Human Resources',
    divisi: 'Supervision & Recruitment',
    email: 'raka.contoh@ifl.local',
  },
  {
    kode: '14032',
    nama: 'Alya Kusuma',
    jabatan: 'Staff S&R',
    departemen: 'Human Resources',
    divisi: 'Supervision & Recruitment',
    email: 'alya.contoh@ifl.local',
  },
  {
    kode: '28914',
    nama: 'Bagas Prakoso',
    jabatan: 'Head of Program',
    departemen: 'Program',
    divisi: 'Education',
    email: 'bagas.contoh@ifl.local',
  },
  {
    kode: '53721',
    nama: 'Citra Maharani',
    jabatan: 'Staff Program',
    departemen: 'Program',
    divisi: 'Community',
    email: 'citra.contoh@ifl.local',
  },
  {
    kode: '69408',
    nama: 'Dimas Saputra',
    jabatan: 'Head of Media',
    departemen: 'Media & Brand',
    divisi: 'Creative',
    email: 'dimas.contoh@ifl.local',
  },
];

export const SAMPLE_ASSIGNMENTS: SampleAssignmentSeed[] = [
  // Nadia (00101) menilai 4 orang
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Raka Mahendra', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Dimas Saputra', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Alya Kusuma', peran_yang_dinilai: 'Bawahan' },

  // Raka (00205) menilai 3 orang
  { nama_penilai: 'Raka Mahendra', nama_dinilai: 'Nadia Pramudita', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Raka Mahendra', nama_dinilai: 'Alya Kusuma', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Raka Mahendra', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Teman Sebaya' },

  // Alya (14032) menilai 3 orang
  { nama_penilai: 'Alya Kusuma', nama_dinilai: 'Raka Mahendra', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Alya Kusuma', nama_dinilai: 'Citra Maharani', peran_yang_dinilai: 'Teman Sebaya' },
  { nama_penilai: 'Alya Kusuma', nama_dinilai: 'Dimas Saputra', peran_yang_dinilai: 'Teman Sebaya' },

  // Bagas (28914) menilai 3 orang
  { nama_penilai: 'Bagas Prakoso', nama_dinilai: 'Nadia Pramudita', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Bagas Prakoso', nama_dinilai: 'Citra Maharani', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Bagas Prakoso', nama_dinilai: 'Dimas Saputra', peran_yang_dinilai: 'Teman Sebaya' },

  // Citra (53721) menilai 2 orang
  { nama_penilai: 'Citra Maharani', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Citra Maharani', nama_dinilai: 'Alya Kusuma', peran_yang_dinilai: 'Teman Sebaya' },

  // Dimas (69408) menilai 2 orang
  { nama_penilai: 'Dimas Saputra', nama_dinilai: 'Nadia Pramudita', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Dimas Saputra', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Teman Sebaya' },
];
