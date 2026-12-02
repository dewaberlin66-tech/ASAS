# Panduan Guru & Administrator ASAS

## 1. Login & Aktivasi Awal Administrator
- Pada penggunaan pertama, masukkan sandi administrator minimal 6 karakter untuk mengaktifkan akun Guru/Admin.
- Sandi disimpan secara terenkripsi (`scrypt`) di server, dan verifier offline aman disimpan di perangkat agar Anda tetap bisa masuk saat koneksi internet mati.

## 2. Membuat Ujian & Soal (Dukungan Online & Offline)
- Buka tab **Kelola Ujian & Soal**, buat paket ujian baru, lalu klik **Kelola Soal** -> **Tambah Soal Baru**.
- Mendukung 6 tipe soal: Pilihan Ganda Biasa, PG Kompleks, Benar-Salah, Menjodohkan, Isian Singkat (dengan variasi kunci), dan Essay/Uraian.
- **Tersimpan Meski Internet Mati**: Jika internet terputus saat Anda menambah atau mengedit soal (termasuk unggah gambar), soal langsung tersimpan aman di penyimpanan lokal perangkat dan **tetap tersedia meski aplikasi ditutup atau Anda login ulang**. Saat koneksi kembali pulih atau Anda login ulang secara online, seluruh soal otomatis disinkronkan ke server.

## 3. Bank Soal & Koreksi Nilai
- Gunakan tab **Bank Soal** untuk menyimpan dan menyalin soal ke paket ujian mana saja.
- Gunakan tab **Hasil & Koreksi** untuk memberi nilai soal Essay secara manual serta mengunduh rekap nilai dalam format **Excel (.xlsx)** dan **PDF**.

## 4. Mengganti Kode Akses Siswa
- Buka tab **Pengaturan**, masukkan kode akses siswa yang baru, lalu klik **Simpan Pengaturan** tanpa perlu mengkompilasi ulang aplikasi.
