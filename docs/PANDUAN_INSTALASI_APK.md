# Panduan Instalasi Aplikasi Android & PWA ASAS

## Opsi A: Instalasi Langsung sebagai Aplikasi (PWA) di Android / Chrome
1. Buka alamat server ASAS menggunakan Google Chrome di HP Android siswa.
2. Ketuk tombol **Pasang Aplikasi (Install)** di bagian atas layar, atau ketuk menu titik tiga Chrome lalu pilih **Tambahkan ke layar utama / Install App**.
3. Aplikasi akan terpasang dengan ikon resmi **SMP Negeri 10 Paguyaman — ASAS** dan tetap bisa membuka soal maupun menyimpan data saat koneksi terputus.

## Opsi B: Build APK Native Android (Kotlin + Kiosk Mode)
1. Unduh arsip kode sumber **ASAS-Android-Kiosk-Project.zip** dari menu **Panduan & APK Android**.
2. Ekstrak folder `android-app` dan buka di **Android Studio (Ladybug / Koala atau lebih baru)**.
3. Buka file `app/build.gradle.kts`, ubah `ASAS_URL` ke alamat HTTPS/IP server sekolah Anda.
4. Pilih menu **Build > Build Bundle(s) / APK(s) > Build APK(s)** untuk menghasilkan file `.apk` siap sebar ke HP siswa.
