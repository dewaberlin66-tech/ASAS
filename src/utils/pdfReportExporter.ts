import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Exam, Question, SchoolProfile, Submission } from '../types.ts';
import {
  classifySubmissionItem,
  computeSubmissionCounts,
  formatCorrectKeyText,
  formatElapsedSeconds,
  formatStudentAnswerText,
  sortSubmissionsAlphabetically,
} from './submissionStats.ts';

let cachedLogoDataUrl: string | null | undefined = undefined;

async function loadSchoolLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) return cachedLogoDataUrl;
  try {
    const res = await fetch('/assets/aistudio/IMG-20261201-WA0020_7e2f9517.jpg');
    if (!res.ok) {
      cachedLogoDataUrl = null;
      return null;
    }
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    cachedLogoDataUrl = null;
    return null;
  }
}

export interface PdfReportParams {
  schoolProfile: SchoolProfile;
  exam: Exam;
  questions: Question[];
  submissions: Submission[];
  semesterOverride?: string;
  academicYearOverride?: string;
  classFilterLabel?: string;
  teacherSignerName?: string;
}

export interface GeneratedPdfResult {
  blob: Blob;
  blobUrl: string;
  filename: string;
  pageCount: number;
  studentCount: number;
}

function drawKopSekolah(
  doc: jsPDF,
  schoolProfile: SchoolProfile,
  logoDataUrl: string | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', marginX, 11, 16, 16);
    } catch {
      // Abaikan jika format logo tidak terbaca
    }
  }

  const textStartX = logoDataUrl ? marginX + 20 : pageWidth / 2;
  const alignOpt = logoDataUrl ? ('left' as const) : ('center' as const);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(schoolProfile.schoolName.toUpperCase(), textStartX, 16, { align: alignOpt });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const subLines: string[] = [];
  if (schoolProfile.schoolAddress) subLines.push(schoolProfile.schoolAddress);
  const contactParts: string[] = [];
  if (schoolProfile.schoolNpsn) contactParts.push(`NPSN: ${schoolProfile.schoolNpsn}`);
  if (schoolProfile.schoolPhone) contactParts.push(`Telp: ${schoolProfile.schoolPhone}`);
  if (contactParts.length > 0) subLines.push(contactParts.join(' · '));
  if (subLines.length === 0) subLines.push('Sistem Asesmen Sekolah Digital (ASAS)');

  subLines.forEach((line, idx) => {
    doc.text(line, textStartX, 21 + idx * 4, { align: alignOpt });
  });

  const lineY = 30;
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.7);
  doc.line(marginX, lineY, pageWidth - marginX, lineY);
  doc.setLineWidth(0.2);
  doc.line(marginX, lineY + 1, pageWidth - marginX, lineY + 1);

  return lineY + 6;
}

export async function generateStudentAnswersPdfReport(
  params: PdfReportParams
): Promise<GeneratedPdfResult> {
  const {
    schoolProfile,
    exam,
    questions,
    submissions,
    semesterOverride,
    academicYearOverride,
    teacherSignerName,
  } = params;

  const sortedSubmissions = sortSubmissionsAlphabetically(submissions);
  const logoDataUrl = await loadSchoolLogoDataUrl();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const questionById = new Map<string, Question>();
  for (const q of questions) {
    questionById.set(q.id, q);
    if (q.clientId) questionById.set(q.clientId, q);
  }

  const semesterLabel = semesterOverride || exam.semester || 'Ganjil';
  const academicYearLabel = academicYearOverride || exam.academicYear || '2026/2027';
  const signerName = teacherSignerName || exam.teacherName || 'Guru Mata Pelajaran';

  if (sortedSubmissions.length === 0) {
    let cursorY = drawKopSekolah(doc, schoolProfile, logoDataUrl);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('LAPORAN HASIL JAWABAN SISWA', pageWidth / 2, cursorY + 4, { align: 'center' });
    cursorY += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text('Belum ada data jawaban siswa yang sesuai dengan filter ekspor.', marginX, cursorY);
  }

  sortedSubmissions.forEach((sub, studentIdx) => {
    if (studentIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    let y = drawKopSekolah(doc, schoolProfile, logoDataUrl);

    // Judul Laporan Dinamis
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text('LAPORAN HASIL JAWABAN SISWA', pageWidth / 2, y, { align: 'center' });
    y += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `${exam.subject} · ${exam.title} · Semester ${semesterLabel} ${academicYearLabel}`,
      pageWidth / 2,
      y,
      { align: 'center', maxWidth: contentWidth }
    );
    y += 6;

    // Identitas Siswa & Ringkasan Hasil
    const counts = computeSubmissionCounts(sub);
    const submittedDateStr = new Date(sub.submittedAt).toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        fontSize: 8.5,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
      },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 32 },
        1: { cellWidth: 59 },
        2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 34 },
        3: { cellWidth: 57 },
      },
      body: [
        ['Nama Siswa', sub.studentName, 'Mata Pelajaran', exam.subject],
        ['NIS / NISN', sub.nis, 'Nama Ujian', exam.title],
        ['Kelas', sub.className, 'Semester / TA', `${semesterLabel} · ${academicYearLabel}`],
        ['Waktu Selesai', submittedDateStr, 'Durasi Pengerjaan', formatElapsedSeconds(sub.elapsedSeconds)],
        [
          'Ringkasan Soal',
          `Benar: ${counts.correctCount} · Salah: ${counts.wrongCount} · Kosong: ${counts.unansweredCount}`,
          'Nilai Akhir',
          `${sub.percentage}% (${sub.totalScore} / ${sub.maxScore})`,
        ],
      ],
    });

    y = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 32;
    y += 5;

    // Pisahkan Soal Objektif (PG, PG Kompleks, BS, Menjodohkan, Isian) & Essay
    const orderedBreakdown = [...(sub.questionBreakdown || [])].sort((a, b) => {
      const qa = questionById.get(a.questionId);
      const qb = questionById.get(b.questionId);
      return (qa?.orderIndex ?? 0) - (qb?.orderIndex ?? 0);
    });

    const objectiveItems = orderedBreakdown
      .map((item, idx) => ({ item, number: idx + 1 }))
      .filter(({ item }) => item.type !== 'essay');

    const essayItems = orderedBreakdown
      .map((item, idx) => ({ item, number: idx + 1 }))
      .filter(({ item }) => item.type === 'essay');

    if (objectiveItems.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text('A. Rincian Jawaban Soal Objektif', marginX, y);
      y += 2;

      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX, bottom: 18 },
        theme: 'grid',
        styles: {
          fontSize: 8,
          cellPadding: 2.2,
          overflow: 'linebreak',
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          valign: 'top',
        },
        headStyles: {
          fillColor: [29, 78, 216],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 9, halign: 'center' },
          1: { cellWidth: 67 },
          2: { cellWidth: 36 },
          3: { cellWidth: 34 },
          4: { cellWidth: 21, halign: 'center', fontStyle: 'bold' },
          5: { cellWidth: 15, halign: 'center' },
        },
        head: [['No', 'Pertanyaan & Pilihan', 'Jawaban Siswa', 'Kunci Jawaban', 'Status', 'Skor']],
        body: objectiveItems.map(({ item, number }) => {
          const q = questionById.get(item.questionId);
          let promptWithOpts = item.prompt;
          if ((item.type === 'pg' || item.type === 'pg_kompleks') && q?.options?.length) {
            const optsText = q.options.map((o) => `${o.label}. ${o.text}`).join('\n');
            promptWithOpts = `${item.prompt}\n${optsText}`;
          }
          const studentAnsText = formatStudentAnswerText(item, q);
          const keyText = formatCorrectKeyText(item, q);
          const classified = classifySubmissionItem(item);

          return [
            String(number),
            promptWithOpts,
            studentAnsText,
            keyText,
            classified.label,
            `${item.finalPoints}/${item.maxPoints}`,
          ];
        }),
        didParseCell(data) {
          if (data.section === 'body' && data.column.index === 4) {
            const entry = objectiveItems[data.row.index];
            if (!entry) return;
            const { outcome } = classifySubmissionItem(entry.item);
            if (outcome === 'correct') {
              data.cell.styles.fillColor = [220, 252, 231];
              data.cell.styles.textColor = [22, 101, 52];
            } else if (outcome === 'wrong') {
              data.cell.styles.fillColor = [254, 226, 226];
              data.cell.styles.textColor = [153, 27, 27];
            } else {
              data.cell.styles.fillColor = [241, 245, 249];
              data.cell.styles.textColor = [71, 85, 105];
            }
          }
        },
      });

      y = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 20;
      y += 6;
    }

    if (essayItems.length > 0) {
      if (y > pageHeight - 55) {
        doc.addPage('a4', 'portrait');
        y = 18;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text('B. Rincian Jawaban Soal Essay / Uraian (Jawaban Utuh Siswa)', marginX, y);
      y += 2;

      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX, bottom: 18 },
        theme: 'grid',
        styles: {
          fontSize: 8,
          cellPadding: 2.5,
          overflow: 'linebreak',
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          valign: 'top',
        },
        headStyles: {
          fillColor: [30, 41, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center' },
          1: { cellWidth: 44 },
          2: { cellWidth: 64 },
          3: { cellWidth: 46 },
          4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
        },
        head: [['No', 'Pertanyaan Essay', 'Jawaban Asli Siswa', 'Pedoman & Catatan Guru', 'Nilai']],
        body: essayItems.map(({ item, number }) => {
          const q = questionById.get(item.questionId);
          const rawEssayAnswer =
            typeof item.answer === 'string' && item.answer.trim().length > 0
              ? item.answer
              : '(Tidak dijawab)';
          const guidelineText = formatCorrectKeyText(item, q);
          const notePart = item.teacherNote?.trim()
            ? `\n\nCatatan Guru:\n${item.teacherNote.trim()}`
            : '';

          return [
            String(number),
            item.prompt,
            rawEssayAnswer,
            `${guidelineText}${notePart}`,
            `${item.finalPoints}/${item.maxPoints}`,
          ];
        }),
      });

      y = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 20;
      y += 6;
    }

    // Tanda Tangan Guru di akhir laporan siswa
    if (y > pageHeight - 40) {
      doc.addPage('a4', 'portrait');
      y = 20;
    }

    const todayText = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);

    if (schoolProfile.headmasterName) {
      doc.text('Mengetahui,', marginX, y + 4);
      doc.text('Kepala Sekolah', marginX, y + 8.5);
      doc.setFont('helvetica', 'bold');
      doc.text(schoolProfile.headmasterName, marginX, y + 24);
      doc.setFont('helvetica', 'normal');
    }

    const rightSigX = pageWidth - marginX - 55;
    doc.text(`Paguyaman, ${todayText}`, rightSigX, y + 4);
    doc.text(`Guru Mata Pelajaran ${exam.subject}`, rightSigX, y + 8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(signerName, rightSigX, y + 24);
  });

  // Nomor halaman di setiap halaman
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${schoolProfile.schoolName} · ASAS Digital`,
      marginX,
      pageHeight - 8
    );
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 8,
      { align: 'right' }
    );
  }

  const safeSubject = exam.subject.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeStudent =
    sortedSubmissions.length === 1
      ? sortedSubmissions[0].studentName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 28)
      : 'Semua_Siswa_A-Z';
  const filename = `Laporan-Jawaban-${safeSubject}-${safeStudent}-${new Date().toISOString().slice(0, 10)}.pdf`;

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return {
    blob,
    blobUrl,
    filename,
    pageCount: totalPages,
    studentCount: sortedSubmissions.length,
  };
}
