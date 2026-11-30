"""
Simulasi Script Python IoT untuk Satpam Digital
Script ini mencontohkan bagaimana PC / Raspberry Pi / Kamera AI mengirimkan hasil
deteksi objek ke REST API Laragon (api.php) dan secara opsional menembak aktuator ESP32 langsung.
Menggunakan library bawaan Python (urllib).
"""

import json
import time
import random
from urllib import request, error

# URL endpoint REST API Laragon
API_URL = "http://localhost/satpam-digital/api.php"

# (Opsional) IP ESP32 jika ingin mentrigger hardware secara instan via Wi-Fi lokal
# Ganti dengan IP yang muncul di Serial Monitor ESP32 Anda, misal: "http://192.168.0.200/trigger"
ESP32_TRIGGER_URL = None  # Contoh: "http://192.168.0.200/trigger"

# Daftar objek pengujian
OBJECT_SAMPLES = [
    {"jenis_objek": "Tikus", "confidence_range": (0.85, 0.98), "status": "TRIGGERED"},
    {"jenis_objek": "Ular", "confidence_range": (0.80, 0.95), "status": "TRIGGERED"},
    {"jenis_objek": "Manusia", "confidence_range": (0.90, 0.99), "status": "SAFE"},
    {"jenis_objek": "Ayam", "confidence_range": (0.75, 0.92), "status": "SAFE"},
]

def send_detection(jenis_objek, confidence, foto_filename, status_aktuator):
    payload = {
        "jenis_objek": jenis_objek,
        "nilai_confidence": round(confidence, 2),
        "foto_capture": foto_filename,
        "status_aktuator": status_aktuator
    }
    
    data = json.dumps(payload).encode("utf-8")
    req = request.Request(
        API_URL,
        data=data,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST"
    )

    try:
        with request.urlopen(req) as response:
            res_body = response.read().decode("utf-8")
            res_json = json.loads(res_body)
            print(f"[SUCCESS] Deteksi '{jenis_objek}' terkirim ke api.php! (Akurasi: {confidence*100:.1f}%, Status: {status_aktuator})")
            print(f"          Log ID #{res_json.get('data', {}).get('id')} tersimpan di MySQL.")
            
            # Jika ada IP ESP32 dan objek terdeteksi adalah hama, tembak ESP32 langsung
            if ESP32_TRIGGER_URL and status_aktuator == "TRIGGERED":
                trigger_esp32_direct("TRIGGERED", duration=5)

            return True
    except error.HTTPError as e:
        print(f"[ERROR HTTP] {e.code}: {e.read().decode('utf-8')}")
    except error.URLError as e:
        print(f"[ERROR KONEKSI] Tidak dapat terhubung ke {API_URL}: {e.reason}")
    except Exception as e:
        print(f"[ERROR] {e}")
    return False

def trigger_esp32_direct(status="TRIGGERED", duration=5):
    """Menembak endpoint HTTP ESP32 secara instan"""
    try:
        url = f"{ESP32_TRIGGER_URL}?status={status}&duration={duration}"
        req = request.Request(url, method="GET")
        with request.urlopen(req, timeout=2) as res:
            print(f"[ESP32 DIRECT] Berhasil mentrigger hardware ESP32! Response: {res.read().decode('utf-8')}")
    except Exception as e:
        print(f"[ESP32 DIRECT WARNING] Gagal kontak ESP32 langsung: {e}")

if __name__ == "__main__":
    print("==========================================================")
    print("🛰️  SATPAM DIGITAL - SIMULATOR PENGIRIMAN DATA IOT PYTHON")
    print(f"Target API     : {API_URL}")
    print(f"Target ESP32   : {ESP32_TRIGGER_URL if ESP32_TRIGGER_URL else '(Mode Polling aktif di ESP32)'}")
    print("Tekan CTRL+C untuk menghentikan simulasi.")
    print("==========================================================")

    count = 1
    try:
        while True:
            sample = random.choice(OBJECT_SAMPLES)
            conf = random.uniform(*sample["confidence_range"])
            filename = f"snap_{sample['jenis_objek'].lower()}_{int(time.time())}.jpg"
            
            print(f"\n[Event #{count}] Mengirimkan data deteksi...")
            send_detection(
                jenis_objek=sample["jenis_objek"],
                confidence=conf,
                foto_filename=filename,
                status_aktuator=sample["status"]
            )
            
            count += 1
            sleep_sec = 5
            print(f"Menunggu {sleep_sec} detik untuk siklus berikutnya...")
            time.sleep(sleep_sec)
    except KeyboardInterrupt:
        print("\n[INFO] Simulasi dihentikan oleh pengguna.")
