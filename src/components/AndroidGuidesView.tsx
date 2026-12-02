import React, { useEffect, useState } from 'react';
import { BookOpen, Download, FileCode2, ShieldCheck, Smartphone } from 'lucide-react';

interface DocItem {
  slug: string;
  filename: string;
  content: string;
}

const DOC_TITLES: Record<string, string> = {
  PANDUAN_SISWA: 'Panduan Siswa',
  PANDUAN_GURU_ADMIN: 'Panduan Guru & Admin',
  PANDUAN_INSTALASI_APK: 'Cara Build & Instal APK',
  PANDUAN_KIOSK_MODE_ANDROID: 'Keamanan Kiosk Mode Android',
};

export const AndroidGuidesView: React.FC = () => {
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [activeSlug, setActiveSlug] = useState<string>('PANDUAN_INSTALASI_APK');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/docs')
      .then((res) => res.json())
      .then((data: { docs?: DocItem[] }) => {
        if (!active) return;
        const list = data.docs || [];
        setDocs(list);
        if (list.length > 0 && !list.some((d) => d.slug === activeSlug)) {
          setActiveSlug(list[0].slug);
        }
      })
      .catch(() => {
        if (!active) return;
        setDocs([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentDoc = docs.find((d) => d.slug === activeSlug) || docs[0];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-blue-700" />
              Proyek Native Android (Kotlin + Lock Task Kiosk) &amp; Panduan
            </h2>
            <p className="text-sm text-slate-600">
              Unduh paket proyek Android Studio siap build menjadi file APK dengan ikon resmi
              sekolah, anti tangkapan layar, dan penguncian layar ujian.
            </p>
          </div>
          <a
            href="/api/android-project.zip"
            download="ASAS-Android-Kiosk-Project.zip"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            Unduh Proyek Android (.ZIP)
          </a>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3 border-t border-slate-100 pt-5 text-sm">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-blue-700" />
              Anti Screenshot
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Menggunakan <code className="font-mono">FLAG_SECURE</code> agar layar ujian tidak
              dapat direkam atau di-screenshot siswa.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <FileCode2 className="h-4 w-4 text-blue-700" />
              Lock Task Mode
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Mengunci tombol Home &amp; Recent Apps secara otomatis saat siswa memulai ujian.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <BookOpen className="h-4 w-4 text-blue-700" />
              Siap Offline (PWA &amp; WebView)
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Mendukung penyimpanan soal &amp; jawaban lokal meski koneksi Wi-Fi kelas terputus.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
          {docs.map((doc) => (
            <button
              key={doc.slug}
              type="button"
              onClick={() => setActiveSlug(doc.slug)}
              className={`min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeSlug === doc.slug
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {DOC_TITLES[doc.slug] || doc.filename}
            </button>
          ))}
        </div>

        <div className="mt-5">
          {loading ? (
            <p className="text-sm text-slate-500">Memuat panduan...</p>
          ) : currentDoc ? (
            <div className="space-y-3">
              {currentDoc.content.split('\n').map((line, i) => {
                if (line.startsWith('# ')) {
                  return (
                    <h3 key={i} className="text-lg font-bold text-slate-900">
                      {line.replace(/^#\s+/, '')}
                    </h3>
                  );
                }
                if (line.startsWith('## ')) {
                  return (
                    <h4 key={i} className="pt-2 text-base font-bold text-slate-800">
                      {line.replace(/^##\s+/, '')}
                    </h4>
                  );
                }
                if (line.trim() === '') return <div key={i} className="h-1" />;
                return (
                  <p key={i} className="text-sm leading-relaxed text-slate-700">
                    {line}
                  </p>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              Dokumen panduan belum tersedia saat offline.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
