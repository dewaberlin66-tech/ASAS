export const SUBJECT_PACKAGES = [
  {
    id: 'agama-hindu',
    name: 'Agama Hindu',
    shortLabel: 'Agama Hindu',
    category: 'Pendidikan Agama',
    iconKey: 'sun',
  },
  {
    id: 'agama-kristen',
    name: 'Agama Kristen',
    shortLabel: 'Agama Kristen',
    category: 'Pendidikan Agama',
    iconKey: 'heart',
  },
  {
    id: 'agama-islam',
    name: 'Agama Islam',
    shortLabel: 'Agama Islam',
    category: 'Pendidikan Agama',
    iconKey: 'moon',
  },
  {
    id: 'bahasa-indonesia',
    name: 'Bahasa Indonesia',
    shortLabel: 'B. Indonesia',
    category: 'Bahasa & Sastra',
    iconKey: 'book-open',
  },
  {
    id: 'bahasa-inggris',
    name: 'Bahasa Inggris',
    shortLabel: 'B. Inggris',
    category: 'Bahasa & Sastra',
    iconKey: 'languages',
  },
  {
    id: 'ipa',
    name: 'IPA',
    shortLabel: 'IPA',
    category: 'Sains & Matematika',
    iconKey: 'flask',
  },
  {
    id: 'ips',
    name: 'IPS',
    shortLabel: 'IPS',
    category: 'Sosial & Kewarganegaraan',
    iconKey: 'globe',
  },
  {
    id: 'matematika',
    name: 'Matematika',
    shortLabel: 'Matematika',
    category: 'Sains & Matematika',
    iconKey: 'calculator',
  },
  {
    id: 'pkn',
    name: 'PKN',
    shortLabel: 'PKN',
    category: 'Sosial & Kewarganegaraan',
    iconKey: 'landmark',
  },
  {
    id: 'penjas',
    name: 'Penjas',
    shortLabel: 'Penjas',
    category: 'Olahraga & Kesehatan',
    iconKey: 'activity',
  },
  {
    id: 'prakarya',
    name: 'Prakarya',
    shortLabel: 'Prakarya',
    category: 'Keterampilan & Teknologi',
    iconKey: 'palette',
  },
  {
    id: 'informatika',
    name: 'Informatika',
    shortLabel: 'Informatika',
    category: 'Keterampilan & Teknologi',
    iconKey: 'cpu',
  },
  {
    id: 'kka',
    name: 'KKA',
    shortLabel: 'KKA',
    category: 'Muatan Lokal & Khusus',
    iconKey: 'compass',
  },
] as const;

export type SubjectPackageName = (typeof SUBJECT_PACKAGES)[number]['name'];

export const SUBJECT_NAMES: SubjectPackageName[] = SUBJECT_PACKAGES.map((s) => s.name);

const SUBJECT_ALIAS_MAP: Record<string, SubjectPackageName> = {
  'agama hindu': 'Agama Hindu',
  'pendidikan agama hindu': 'Agama Hindu',
  'pah': 'Agama Hindu',
  'agama kristen': 'Agama Kristen',
  'pendidikan agama kristen': 'Agama Kristen',
  'pak': 'Agama Kristen',
  'agama islam': 'Agama Islam',
  'pendidikan agama islam': 'Agama Islam',
  'pai': 'Agama Islam',
  'bahasa indonesia': 'Bahasa Indonesia',
  'b. indonesia': 'Bahasa Indonesia',
  'bind': 'Bahasa Indonesia',
  'bahasa inggris': 'Bahasa Inggris',
  'b. inggris': 'Bahasa Inggris',
  'bing': 'Bahasa Inggris',
  'ipa': 'IPA',
  'ilmu pengetahuan alam': 'IPA',
  'ilmu pengetahuan alam (ipa)': 'IPA',
  'ipa terpadu': 'IPA',
  'ips': 'IPS',
  'ilmu pengetahuan sosial': 'IPS',
  'ilmu pengetahuan sosial (ips)': 'IPS',
  'ips terpadu': 'IPS',
  'matematika': 'Matematika',
  'mtk': 'Matematika',
  'pkn': 'PKN',
  'ppkn': 'PKN',
  'pendidikan pancasila': 'PKN',
  'pendidikan kewarganegaraan': 'PKN',
  'penjas': 'Penjas',
  'pjok': 'Penjas',
  'penjaskes': 'Penjas',
  'pendidikan jasmani': 'Penjas',
  'prakarya': 'Prakarya',
  'seni budaya dan prakarya': 'Prakarya',
  'informatika': 'Informatika',
  'tik': 'Informatika',
  'kka': 'KKA',
  'keterampilan komputer dan aplikasi': 'KKA',
};

export function normalizeSubjectName(input: string | null | undefined): string {
  const cleaned = String(input || '').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (SUBJECT_ALIAS_MAP[lower]) {
    return SUBJECT_ALIAS_MAP[lower];
  }
  const exact = SUBJECT_PACKAGES.find((s) => s.name.toLowerCase() === lower);
  return exact ? exact.name : cleaned;
}

export function isOfficialSubjectPackage(input: string | null | undefined): boolean {
  const normalized = normalizeSubjectName(input);
  return SUBJECT_NAMES.includes(normalized as SubjectPackageName);
}

export const EXAM_TYPE_OPTIONS = [
  'Latihan',
  'Ulangan Harian',
  'PTS',
  'PAS',
  'Lainnya',
] as const;

export const SEMESTER_OPTIONS = ['Ganjil', 'Genap'] as const;

export const EXAM_STATUS_OPTIONS = ['Draft', 'Aktif', 'Selesai'] as const;
