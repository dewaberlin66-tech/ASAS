import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Submission } from '../types.ts';

function xmlEscape(val: string | number): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(index: number): string {
  let s = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export async function exportSubmissionsToExcel(
  submissions: Submission[],
  schoolName = 'SMP Negeri 10 Paguyaman'
): Promise<void> {
  const headers = [
    'No',
    'Nama Peserta',
    'NIS / NISN',
    'Kelas',
    'Sekolah',
    'Paket Ujian',
    'Mata Pelajaran',
    'Nilai Otomatis',
    'Nilai Manual',
    'Nilai Akhir',
    'Skor Maksimal',
    'Persentase (%)',
    'Pelanggaran',
    'Status',
    'Waktu Selesai',
  ];

  const rows: (string | number)[][] = [
    [`Rekap Nilai Ujian ASAS — ${schoolName}`],
    headers,
    ...submissions.map((s, idx) => [
      idx + 1,
      s.studentName,
      s.nis,
      s.className,
      s.schoolName,
      s.examTitle || '-',
      s.subject,
      s.autoScore,
      s.manualScore,
      s.totalScore,
      s.maxScore,
      s.percentage,
      s.violationCount,
      s.status === 'needs_review' ? 'Perlu Koreksi Essay' : 'Selesai Dinilai',
      new Date(s.submittedAt).toLocaleString('id-ID'),
    ]),
  ];

  const sheetRowsXml = rows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((cell, cIdx) => {
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          if (typeof cell === 'number') {
            return `<c r="${ref}"><v>${cell}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(cell)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join('');

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Hasil Ujian ASAS" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`
  );

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Hasil-Ujian-ASAS-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSubmissionsToPdf(
  submissions: Submission[],
  schoolName = 'SMP Negeri 10 Paguyaman'
): void {
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFontSize(14);
  doc.text(`Laporan Hasil Ujian ASAS — ${schoolName}`, 14, 15);
  doc.setFontSize(9);
  doc.text(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`, 14, 21);

  autoTable(doc, {
    startY: 26,
    head: [
      [
        'No',
        'Nama Peserta',
        'NIS/NISN',
        'Kelas',
        'Mata Pelajaran',
        'Nilai Akhir',
        'Persen',
        'Pelanggaran',
        'Status',
      ],
    ],
    body: submissions.map((s, i) => [
      i + 1,
      s.studentName,
      s.nis,
      s.className,
      s.subject,
      `${s.totalScore} / ${s.maxScore}`,
      `${s.percentage}%`,
      s.violationCount,
      s.status === 'needs_review' ? 'Perlu Koreksi' : 'Selesai',
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [29, 78, 216] },
  });

  doc.save(`Laporan-Nilai-ASAS-${new Date().toISOString().slice(0, 10)}.pdf`);
}
