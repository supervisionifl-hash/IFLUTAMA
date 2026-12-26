import type { RelationshipRole } from './types';

export interface SampleMemberSeed {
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

// Kode akses acak berformat XXXX-XXXX-XXXX dibuat secara dinamis oleh seedSampleDataForPeriod.
export const SAMPLE_MEMBERS: SampleMemberSeed[] = [
  {
    nama: 'Nadia Pramudita',
    jabatan: 'Executive Director',
    departemen: 'Board of Directors',
    divisi: 'Executive',
    email: 'nadia.contoh@ifl.local',
  },
  {
    nama: 'Raka Mahendra',
    jabatan: 'Head of HRD',
    departemen: 'Human Resources',
    divisi: 'Supervision & Recruitment',
    email: 'raka.contoh@ifl.local',
  },
  {
    nama: 'Alya Kusuma',
    jabatan: 'Staff S&R',
    departemen: 'Human Resources',
    divisi: 'Supervision & Recruitment',
    email: 'alya.contoh@ifl.local',
  },
  {
    nama: 'Bagas Prakoso',
    jabatan: 'Head of Program',
    departemen: 'Program',
    divisi: 'Education',
    email: 'bagas.contoh@ifl.local',
  },
  {
    nama: 'Citra Maharani',
    jabatan: 'Staff Program',
    departemen: 'Program',
    divisi: 'Community',
    email: 'citra.contoh@ifl.local',
  },
  {
    nama: 'Dimas Saputra',
    jabatan: 'Head of Media',
    departemen: 'Media & Brand',
    divisi: 'Creative',
    email: 'dimas.contoh@ifl.local',
  },
];

export const SAMPLE_ASSIGNMENTS: SampleAssignmentSeed[] = [
  // Nadia menilai 4 orang
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Raka Mahendra', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Dimas Saputra', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Nadia Pramudita', nama_dinilai: 'Alya Kusuma', peran_yang_dinilai: 'Bawahan' },

  // Raka menilai 3 orang
  { nama_penilai: 'Raka Mahendra', nama_dinilai: 'Nadia Pramudita', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Raka Mahendra', nama_dinilai: 'Alya Kusuma', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Raka Mahendra', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Teman Sebaya' },

  // Alya menilai 3 orang
  { nama_penilai: 'Alya Kusuma', nama_dinilai: 'Raka Mahendra', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Alya Kusuma', nama_dinilai: 'Citra Maharani', peran_yang_dinilai: 'Teman Sebaya' },
  { nama_penilai: 'Alya Kusuma', nama_dinilai: 'Dimas Saputra', peran_yang_dinilai: 'Teman Sebaya' },

  // Bagas menilai 3 orang
  { nama_penilai: 'Bagas Prakoso', nama_dinilai: 'Nadia Pramudita', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Bagas Prakoso', nama_dinilai: 'Citra Maharani', peran_yang_dinilai: 'Bawahan' },
  { nama_penilai: 'Bagas Prakoso', nama_dinilai: 'Dimas Saputra', peran_yang_dinilai: 'Teman Sebaya' },

  // Citra menilai 2 orang
  { nama_penilai: 'Citra Maharani', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Citra Maharani', nama_dinilai: 'Alya Kusuma', peran_yang_dinilai: 'Teman Sebaya' },

  // Dimas menilai 2 orang
  { nama_penilai: 'Dimas Saputra', nama_dinilai: 'Nadia Pramudita', peran_yang_dinilai: 'Atasan' },
  { nama_penilai: 'Dimas Saputra', nama_dinilai: 'Bagas Prakoso', peran_yang_dinilai: 'Teman Sebaya' },
];
