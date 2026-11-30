#!/bin/bash
# ==============================================================================
#  SATPAM DIGITAL - AUTO SETUP & RUN SCRIPT FOR RASPBERRY PI
# ==============================================================================

echo "========================================================"
echo "  🚀 MEMULAI SETUP OTOMATIS SATPAM DIGITAL (RASPBERRY PI)"
echo "========================================================"

# 1. Pindahkan file dari partisi boot ke folder kerja jika belum
mkdir -p ~/SatpamDigital
if [ -d "/boot/firmware/satpam_files" ]; then
    cp -ru /boot/firmware/satpam_files/* ~/SatpamDigital/
elif [ -d "/boot/satpam_files" ]; then
    cp -ru /boot/satpam_files/* ~/SatpamDigital/
fi

cd ~/SatpamDigital

# 2. Optimalisasi Swap Memori (2048 MB / 2 GB agar AI tidak OOM/Crash)
echo "[1/3] Mengatur Swap Memori ke 2GB..."
if grep -q "CONF_SWAPSIZE=100" /etc/dphys-swapfile 2>/dev/null; then
    sudo dphys-swapfile swapoff
    sudo sed -i 's/CONF_SWAPSIZE=100/CONF_SWAPSIZE=2048/g' /etc/dphys-swapfile
    sudo dphys-swapfile setup
    sudo dphys-swapfile swapon
    echo "✅ Swap memori berhasil dinaikkan ke 2GB."
else
    echo "ℹ️ Swap memori sudah diatur."
fi

# 3. Instalasi Paket AI Pendukung
echo "[2/3] Memeriksa & menginstall library AI (Ultralytics, OpenCV, RPi.GPIO)..."
pip install --break-system-packages ultralytics opencv-python-headless RPi.GPIO

# 4. Jalankan AI Vision Satpam Digital
echo "[3/3] Menjalankan Satpam Digital AI Vision..."
echo "========================================================"
echo "  🛰️ LIVE STREAM AKTIF DI PORT 5000 & CLOUD HOSTINGER"
echo "  Buka https://satpamdigital.id di browser Anda!"
echo "========================================================"
python3 deteksi_kamera.py
