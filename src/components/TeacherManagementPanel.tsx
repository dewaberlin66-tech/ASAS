import React, { useEffect, useState } from 'react';
import { Edit3, Plus, Trash2, UserCheck, X } from 'lucide-react';
import { SUBJECT_NAMES } from '../constants/subjects.ts';
import type { TeacherAccount } from '../types.ts';
import {
  removeOfflineTeacherVerifier,
  saveOfflineTeacherVerifier,
} from '../utils/offlineAdminStore.ts';

interface TeacherManagementPanelProps {
  token: string | null;
}

export const TeacherManagementPanel: React.FC<TeacherManagementPanelProps> = ({ token }) => {
  const [teachers, setTeachers] = useState<TeacherAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<TeacherAccount | null>(null);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [passcode, setPasscode] = useState('');
  const [allowedSubjects, setAllowedSubjects] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadTeachers = async () => {
    if (!token || !navigator.onLine) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/teachers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { teachers: TeacherAccount[] };
        setTeachers(data.teachers || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const openCreateModal = () => {
    setEditingTeacher(null);
    setName('');
    setUsername('');
    setPasscode('');
    setAllowedSubjects([]);
    setIsActive(true);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (t: TeacherAccount) => {
    setEditingTeacher(t);
    setName(t.name);
    setUsername(t.username);
    setPasscode('');
    setAllowedSubjects(t.allowedSubjects);
    setIsActive(t.isActive);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const toggleSubject = (subj: string) => {
    setAllowedSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      const url = editingTeacher
        ? `/api/admin/teachers/${encodeURIComponent(editingTeacher.id)}`
        : '/api/admin/teachers';
      const res = await fetch(url, {
        method: editingTeacher ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          passcode: passcode.trim() || undefined,
          allowedSubjects,
          isActive,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        teacher?: TeacherAccount;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menyimpan akun guru.');
        return;
      }
      if (data.teacher) {
        const cleanPass = passcode.trim();
        if (!data.teacher.isActive) {
          await removeOfflineTeacherVerifier(data.teacher.username);
        } else if (cleanPass) {
          await saveOfflineTeacherVerifier(data.teacher.username, cleanPass, {
            role: 'teacher',
            userId: data.teacher.id,
            username: data.teacher.username,
            displayName: data.teacher.name,
            allowedSubjects: data.teacher.allowedSubjects,
          });
        }
      }
      setModalOpen(false);
      await loadTeachers();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTeacher = async (id: string) => {
    if (!token) return;
    const target = teachers.find((t) => t.id === id);
    const res = await fetch(`/api/admin/teachers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      if (target) {
        await removeOfflineTeacherVerifier(target.username);
      }
      await loadTeachers();
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <UserCheck className="h-5 w-5 text-blue-700" />
            Hak Akses Guru Mata Pelajaran
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Setiap guru hanya dapat melihat, membuat, dan mengelola ujian, soal, serta hasil siswa
            sesuai mata pelajaran yang ditugaskan. Administrator tetap dapat mengelola seluruh paket.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Tambah Akun Guru
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">Nama Guru</th>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">Hak Akses Mata Pelajaran</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {teachers.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-semibold text-slate-900">{t.name}</td>
                <td className="px-4 py-3 text-xs font-mono text-slate-700">{t.username}</td>
                <td className="px-4 py-3 text-xs text-slate-700">
                  {t.allowedSubjects.join(' · ')}
                </td>
                <td className="px-4 py-3 text-xs font-semibold">
                  {t.isActive ? (
                    <span className="text-emerald-700">Aktif</span>
                  ) : (
                    <span className="text-slate-500">Nonaktif</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(t)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-700 cursor-pointer"
                      title="Edit Guru"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTeacher(t.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      title="Hapus Guru"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {teachers.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                  {loading
                    ? 'Memuat daftar akun guru...'
                    : 'Belum ada akun guru mata pelajaran. Tambahkan akun guru untuk membatasi akses per mata pelajaran.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingTeacher ? 'Edit Akun Guru' : 'Tambah Akun Guru Mata Pelajaran'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTeacher} className="mt-4 space-y-4">
              {errorMsg && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Lengkap Guru
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Ni Wayan Sari, S.Pd"
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Username Login Guru
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: guru.hindu"
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {editingTeacher
                    ? 'Sandi Baru (Kosongkan jika tidak diubah)'
                    : 'Sandi Login Guru (Minimal 6 karakter)'}
                </label>
                <input
                  type="password"
                  required={!editingTeacher}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Pilih Mata Pelajaran yang Diampu ({allowedSubjects.length} dipilih)
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {SUBJECT_NAMES.map((subj) => {
                    const checked = allowedSubjects.includes(subj);
                    return (
                      <label
                        key={subj}
                        className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSubject(subj)}
                          className="h-4 w-4 rounded"
                        />
                        <span>{subj}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {editingTeacher && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  Akun Guru Aktif
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Akun Guru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
