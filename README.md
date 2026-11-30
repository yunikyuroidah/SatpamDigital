# 🛡️ Satpam Digital — Deteksi Hama Kandang Berbasis IoT & Computer Vision

Sistem pemantauan kandang otomatis berbasis **Raspberry Pi 4**, **USB Webcam**, dan model klasifikasi citra **YOLOv8s-cls** (`best.pt`) dengan gerbang **Open-Set (MaxLogit + Mahalanobis OOD)** untuk mengenali empat kelas sasaran (`Ayam`, `Manusia`, `Tikus`, `Ular`), memicu aktuator fisik (*buzzer* & lampu sorot LED), mengirimkan peringatan darurat via **Bot Telegram**, serta menyinkronkan bukti tangkapan layar ke **Dashboard Web React** dan **REST API PHP + MySQL**.

---

## 📁 Struktur Kode Repositori

```text
SatpamDigital/
├── deteksi_kamera.py      # Program utama Edge AI Raspberry Pi 4 (YOLOv8s-cls, Open-Set Gate, GPIO, Live Stream, Telegram)
├── latih_ulang_colab.py   # Skrip pelatihan model YOLOv8s-cls & pembangkit ambang Mahalanobis (ood_gate.npz)
├── best.pt                # Bobot model terlatih YOLOv8s-cls (4 kelas: Ayam, Manusia, Tikus, Ular)
├── ood_gate.npz           # Parameter pusat fitur & matriks presisi Mahalanobis OOD
├── api.php                # Backend REST API PHP Native (PDO MySQL, autentikasi, log, live stream, kalibrasi)
├── clear.php              # Utilitas manajemen / reset data uji pada server
├── setup_dan_run.sh       # Skrip instalasi & penjalanan layanan pada Raspberry Pi
├── test_aktuator.py       # Pengujian mandiri pin GPIO Buzzer (GPIO 27) & LED (GPIO 17)
├── test_iot_sim.py        # Simulator pengiriman kejadian IoT ke REST API
├── test_live_api.py       # Pengujian konektivitas endpoint REST API
├── requirements.txt       # Daftar pustaka Python utama
├── .env.example           # Contoh berkas konfigurasi environment (tanpa kredensial)
└── frontend/              # Antarmuka Dashboard Monitoring & Laporan (React 18 + Vite + Tailwind CSS)
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── main.jsx
        ├── index.css
        └── components/
            ├── Login.jsx      # Autentikasi Google Identity Services (OAuth 2.0)
            └── Dashboard.jsx  # Halaman Monitoring Live, Kalibrasi Virtual, Simulator & Laporan
```

---

## ⚙️ Konfigurasi Kredensial (`.env`)

Seluruh kredensial sensitif dikecualikan dari repositori ini. Sebelum menjalankan sistem:

1. **Edge AI Python & Backend:**
   Salin `.env.example` menjadi `.env` pada direktori utama, lalu isi nilai `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, dan `API_URL`. Untuk server produksi PHP, buat berkas `config.local.php` berisi variabel `$db_host`, `$db_name`, `$db_user`, dan `$db_pass` (atau atur melalui *environment variables*).
2. **Frontend Google OAuth:**
   Buat berkas `frontend/.env` berisi:
   ```env
   VITE_GOOGLE_CLIENT_ID=YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com
   ```

---

## 🚀 Cara Menjalankan

### 1. Edge AI pada Raspberry Pi 4
```bash
pip install -r requirements.txt
python deteksi_kamera.py
```

### 2. Backend REST API (PHP + MySQL)
Tempatkan `api.php` pada web server PHP (misalnya Laragon / Apache / Nginx) dengan ekstensi `pdo_mysql` aktif. Skema tabel akan diinisialisasi secara otomatis saat endpoint diakses.

### 3. Frontend Dashboard Web (React + Vite)
```bash
cd frontend
npm install
npm run dev
```
