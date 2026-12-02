# Panduan Kiosk Mode & Penguncian Ujian Android

Aplikasi Android ASAS dilengkapi perlindungan ganda selama ujian berlangsung:
1. **Anti Screenshot (`FLAG_SECURE`)**: Mencegah siswa mengambil tangkapan layar atau merekam soal.
2. **Screen Pinning / Lock Task Mode**: Mengunci layar pada aplikasi ujian sehingga tombol Home dan Recent Apps tidak dapat digunakan.
3. **Mode Device Owner (Untuk Tablet Inventaris Sekolah)**:
   Hubungkan tablet Android baru ke komputer via USB Debugging lalu jalankan perintah ADB:
   `adb shell dpm set-device-owner sch.id.smpn10paguyaman.asas/.KioskDeviceAdminReceiver`
4. **Pengawasan Web/PWA**: Jika siswa membuka lewat browser tanpa APK Kiosk, sistem otomatis mendeteksi perpindahan tab, keluar mode layar penuh, klik kanan, dan mencatat pelanggaran ke tab **Log Keamanan**.
