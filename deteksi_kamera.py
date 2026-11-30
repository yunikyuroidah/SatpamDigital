"""
========================================================================================
  SATPAM DIGITAL - RASPBERRY PI AI VISION, TELEGRAM NOTIFICATION & STREAM SERVER
========================================================================================
Sistem Satpam Digital berbasis Raspberry Pi & USB Webcam:
1. Deteksi Hama: Tikus & Ular -> Memicu Aktuator Fisik Raspberry Pi:
   - Buzzer: GPIO 13 (BCM 13 / Pin 33 Fisik)
   - Lampu : GPIO 27 (BCM 27 / Pin 13 Fisik)
2. Notifikasi Alert Telegram: Mengirim spam pesan peringatan 3x otomatis ke bot Telegram
3. Live Video Stream: Menyediakan HTTP MJPEG video stream di port 5000 untuk Website Dashboard
4. Database & Web Sync: Mengirim log deteksi ke Cloud Hostinger API (api.php) & MySQL
========================================================================================
"""

import cv2
import numpy as np
import json
import time
import os
import shutil
import socket
import subprocess
import threading
import base64
from datetime import datetime
from urllib import request, parse, error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ultralytics import YOLO

def _load_local_env():
    env_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if os.path.exists(env_file):
        with open(env_file, "r", encoding="utf-8") as fh:
            for raw in fh:
                line = raw.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

_load_local_env()

# ==============================================================================
# 1. KONFIGURASI TELEGRAM BOT & NOTIFIKASI (dimuat dari berkas .env / environment)
# ==============================================================================
TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
TELEGRAM_CHAT_ID = os.environ.get("TELEGRAM_CHAT_ID", "")

# ==============================================================================
# 2. KONFIGURASI SISTEM & HARDWARE RASPBERRY PI + WEBCAM
# ==============================================================================
# Endpoint REST API Cloud (dapat diatur pada berkas .env)
API_URL = os.environ.get("API_URL", "https://satpamdigital.id/api.php")

# Sumber Video Kamera: Default USB Webcam (Index 0 atau /dev/video0)
# Dapat dioverride lewat Environment Variable CAMERA_SOURCE (contoh: CAMERA_SOURCE=0)
CAMERA_SOURCE = os.environ.get("CAMERA_SOURCE", "0")
if str(CAMERA_SOURCE).isdigit():
    CAMERA_SOURCE = int(CAMERA_SOURCE)

# Konfigurasi Pin GPIO Raspberry Pi (BCM Numbering):
# - Buzzer : GPIO 27 (Pin 13 Fisik) -> Active-HIGH via pinctrl (dl=0V Diam, dh=3.3V Bunyi)
# - Lampu  : GPIO 17 (Pin 11 Fisik) -> LED Active-HIGH (dl=0V Mati, dh=3.3V Nyala)
# - GND    : Ground (Pin 14 Fisik)  -> Kaki (-) Modul Buzzer & Katoda LED
# - VCC    : 3.3V (Pin 1 Fisik)     -> Kaki (+) Modul Buzzer
PIN_BUZZER = 27
PIN_LAMPU = 17
BUZZER_ACTIVE_LOW = False  # False: Standby=LOW (dl / 0V Diam), Alarm=HIGH (dh / 3.3V Bunyi)
ACTUATOR_STATUS = "STANDBY"
GPIO_BACKEND = "SIMULATOR"
IS_RASPBERRY = False
_RPI_GPIO_MOD = None

def _init_gpio():
    """Inisialisasi GPIO multi-backend agar 100% jalan di Raspberry Pi OS Bookworm/Bullseye & Virtualenv"""
    global IS_RASPBERRY, GPIO_BACKEND, _RPI_GPIO_MOD
    buzzer_standby_high = True if BUZZER_ACTIVE_LOW else False

    # Backend 1: 'pinctrl' (Bawaan resmi Raspberry Pi OS Bookworm - bebas konflik virtualenv/kernel 6.6)
    if shutil.which("pinctrl"):
        bz_lvl = "dh" if buzzer_standby_high else "dl"
        r1 = subprocess.run(["pinctrl", "set", str(PIN_BUZZER), "op", bz_lvl], capture_output=True)
        r2 = subprocess.run(["pinctrl", "set", str(PIN_LAMPU), "op", "dl"], capture_output=True)
        if r1.returncode == 0 and r2.returncode == 0:
            IS_RASPBERRY = True
            GPIO_BACKEND = "pinctrl"
            return

    # Backend 2: 'raspi-gpio' (Bawaan resmi Raspberry Pi OS Bullseye)
    if shutil.which("raspi-gpio"):
        bz_lvl = "dh" if buzzer_standby_high else "dl"
        r1 = subprocess.run(["raspi-gpio", "set", str(PIN_BUZZER), "op", bz_lvl], capture_output=True)
        r2 = subprocess.run(["raspi-gpio", "set", str(PIN_LAMPU), "op", "dl"], capture_output=True)
        if r1.returncode == 0 and r2.returncode == 0:
            IS_RASPBERRY = True
            GPIO_BACKEND = "raspi-gpio"
            return

    # Backend 3: Library Python RPi.GPIO / rpi-lgpio
    try:
        import RPi.GPIO as GPIO
        GPIO.setwarnings(False)
        GPIO.setmode(GPIO.BCM)
        GPIO.setup(PIN_BUZZER, GPIO.OUT, initial=(GPIO.HIGH if buzzer_standby_high else GPIO.LOW))
        GPIO.setup(PIN_LAMPU, GPIO.OUT, initial=GPIO.LOW)
        _RPI_GPIO_MOD = GPIO
        IS_RASPBERRY = True
        GPIO_BACKEND = "RPi.GPIO"
        return
    except Exception as e:
        print(f"⚠️ [GPIO INIT INFO] RPi.GPIO tidak aktif ({e})")

def _write_pin(pin, drive_high):
    """Mengubah level tegangan pin fisik: drive_high=True (3.3V) / False (0V)"""
    lvl = "dh" if drive_high else "dl"
    if GPIO_BACKEND == "pinctrl":
        subprocess.run(["pinctrl", "set", str(pin), "op", lvl], capture_output=True)
    elif GPIO_BACKEND == "raspi-gpio":
        subprocess.run(["raspi-gpio", "set", str(pin), "op", lvl], capture_output=True)
    elif GPIO_BACKEND == "RPi.GPIO" and _RPI_GPIO_MOD is not None:
        _RPI_GPIO_MOD.output(pin, _RPI_GPIO_MOD.HIGH if drive_high else _RPI_GPIO_MOD.LOW)

def set_buzzer(turn_on):
    """turn_on=True -> Buzzer BUNYI, turn_on=False -> Buzzer DIAM"""
    drive_high = (not turn_on) if BUZZER_ACTIVE_LOW else bool(turn_on)
    _write_pin(PIN_BUZZER, drive_high)

def set_lampu(turn_on):
    """turn_on=True -> Lampu NYALA, turn_on=False -> Lampu MATI"""
    _write_pin(PIN_LAMPU, bool(turn_on))

_init_gpio()
if IS_RASPBERRY:
    print(f"🍓 [HARDWARE] Raspberry Pi GPIO Aktif via [{GPIO_BACKEND}]:")
    print(f"   - Buzzer : GPIO {PIN_BUZZER} (Pin 13 Fisik) -> Standby {'HIGH (3.3V Diam)' if BUZZER_ACTIVE_LOW else 'LOW (0V Diam)'}")
    print(f"   - Lampu  : GPIO {PIN_LAMPU} (Pin 11 Fisik) -> Standby LOW (0V Mati)")
else:
    print("💻 [HARDWARE SIMULATOR] Berjalan di Laptop/PC (Mode Emulasi GPIO Aktif)")

# Lokasi Model AI Spesialis Hama & Objek (best.pt) - YOLOv8 Classification
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "best.pt")
if not os.path.exists(MODEL_PATH):
    MODEL_PATH = "best.pt"
if not os.path.exists(MODEL_PATH):
    MODEL_PATH = "D:/SatpamDigital/best.pt"

print(f"Memuat Model AI Utama: {MODEL_PATH} ...")
model_pest = YOLO(MODEL_PATH)
print("✅ Model AI best.pt Berhasil Dimuat (Murni Single-Model Original)!")
print(f"📋 [KELAS TARGET] {model_pest.names}")

# Gerbang Open-Set (MaxLogit + Mahalanobis) -> objek di luar 4 kelas otomatis "Tidak Berlabel"
# TANPA menambah kelas ke-5. Hook selalu aktif membaca raw pre-Softmax logit & fitur 1280-D.
OOD_GATE = None
_LAST_FEAT = {}
MIN_LOGIT_PEST = 4.2   # Hama (Tikus/Ular) wajib punya raw logit kuat (cegah Softmax membesar-besarkan skor rendah)
MIN_LOGIT_SAFE = 2.6   # Manusia/Ayam ambang raw logit minimum

def _linear_hook(module, inp, out):
    _LAST_FEAT["f"] = inp[0][0].detach().cpu().numpy().astype(np.float64)
    _LAST_FEAT["l"] = out[0].detach().cpu().numpy().astype(np.float64)

try:
    model_pest.model.model[-1].linear.register_forward_hook(_linear_hook)
    _gate_path = os.path.join(BASE_DIR, "ood_gate.npz")
    if os.path.exists(_gate_path):
        _g = np.load(_gate_path, allow_pickle=True)
        OOD_GATE = {"means": _g["means"].astype(np.float64), "prec": _g["prec"].astype(np.float64), "thr": float(_g["thr"])}
        print(f"🛡️ [OPEN-SET GATE] MaxLogit (>= {MIN_LOGIT_PEST}) + ood_gate.npz aktif (Mahalanobis <= {OOD_GATE['thr']:.1f})")
    else:
        print(f"🛡️ [OPEN-SET GATE] MaxLogit Gate aktif (Hama >= {MIN_LOGIT_PEST}, Aman >= {MIN_LOGIT_SAFE})")
except Exception as _e:
    OOD_GATE = None
    print(f"⚠️ [OPEN-SET GATE] gagal inisialisasi: {_e}")

def ood_distance():
    """Jarak Mahalanobis minimum fitur frame ke pusat 4 kelas (besar = asing / bukan 4 kelas)"""
    f = _LAST_FEAT.get("f")
    if OOD_GATE is None or f is None:
        return 0.0
    d = f[None, :] - OOD_GATE["means"]
    return float(np.min(np.einsum("ij,jk,ik->i", d, OOD_GATE["prec"], d)))

def max_raw_logit():
    """Skor logit mentah tertinggi sebelum Softmax; kecil = model tidak benar-benar mengenali objek"""
    l = _LAST_FEAT.get("l")
    return float(np.max(l)) if l is not None else 99.0

# Frame global untuk MJPEG Live Stream ke Website
LATEST_FRAME_JPEG = None
FRAME_LOCK = threading.Lock()

# Filter Anti-False-Alarm & Parameter Kalibrasi Virtual (Real-Time Sync dari Web)
PEST_CONSECUTIVE_COUNT = 0
MIN_CONSECUTIVE_FRAMES = 4
PEST_CONFIDENCE_THRESHOLD = 0.72
CALIB_MIN_BRIGHTNESS = 32.0
CALIB_FLAT_PCT = 68.0
CALIB_IS_ACTIVE = False
LAST_CALIB_PULSE_ID = None

# Jeda pengiriman Telegram agar tidak membanjiri pesan setiap milidetik
LAST_TELEGRAM_TIME = 0
TELEGRAM_COOLDOWN = 12  # Jeda minimal 12 detik sebelum mengirim spam 3x berikutnya

LAST_DB_TIME = 0
DB_INTERVAL = 2.0       # Simpan ke database maksimal 1x tiap 2 detik

# ==============================================================================
# 3. FUNGSI TELEGRAM BOT (AUTO CHAT ID & SPAM 3X)
# ==============================================================================
def get_telegram_chat_id():
    """Mengambil Chat ID otomatis dari pesan terbaru yang dikirim user ke bot"""
    global TELEGRAM_CHAT_ID
    if TELEGRAM_CHAT_ID:
        return TELEGRAM_CHAT_ID

    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/getUpdates"
    try:
        req = request.Request(url, method="GET")
        with request.urlopen(req, timeout=3) as res:
            data = json.loads(res.read().decode("utf-8"))
            results = data.get("result", [])
            if results:
                # Ambil chat id dari pengirim terakhir
                latest_chat = results[-1].get("message", {}).get("chat", {})
                chat_id = latest_chat.get("id")
                if chat_id:
                    TELEGRAM_CHAT_ID = chat_id
                    print(f"✅ Chat ID Telegram terdeteksi otomatis: {TELEGRAM_CHAT_ID}")
                    return TELEGRAM_CHAT_ID
    except Exception as e:
        print(f"[TELEGRAM INIT WARNING] Belum bisa mendeteksi Chat ID: {e}")
    return None

def send_telegram_photo(chat_id, photo_path, caption="", photo_bytes=None, use_markdown=True):
    """Mengirim foto capture biner ke Telegram menggunakan endpoint sendPhoto (Multipart/Form-Data)"""
    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendPhoto"
    boundary = f"----SatpamDigitalBoundary{int(time.time()*1000)}"

    if photo_bytes is None:
        with open(photo_path, "rb") as f:
            photo_bytes = f.read()
    if not photo_bytes:
        raise ValueError("Data foto kosong (0 bytes)")

    filename = os.path.basename(photo_path) if photo_path else "capture.jpg"

    parts = []
    # Field: chat_id
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n{chat_id}\r\n".encode("utf-8"))

    # Field: caption
    if caption:
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"caption\"\r\n\r\n{caption}\r\n".encode("utf-8"))
        if use_markdown:
            parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"parse_mode\"\r\n\r\nMarkdown\r\n".encode("utf-8"))

    # Field: photo binary
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"{filename}\"\r\nContent-Type: image/jpeg\r\n\r\n".encode("utf-8"))
    parts.append(photo_bytes)
    parts.append(b"\r\n")

    # End boundary
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))

    body = b"".join(parts)
    req = request.Request(
        url,
        data=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "SatpamDigital-Telegram/1.0"
        },
        method="POST"
    )
    with request.urlopen(req, timeout=20) as res:
        return json.loads(res.read().decode("utf-8"))

def send_telegram_alert_3x(objek, confidence, foto_path, photo_bytes=None):
    """Mengirim pesan alert peringatan spam sebanyak 3x ke Telegram menyertakan foto capture bukti"""
    chat_id = get_telegram_chat_id()
    if not chat_id:
        print("⚠️ [TELEGRAM] Buka bot t.me/SatpamDigital01_bot di Telegram lalu klik START atau ketik 'halo' agar bot mengenali chat ID Anda!")
        return

    waktu_str = datetime.now().strftime("%H:%M:%S")

    # Format pesan persis sesuai dokumen referensi user
    pesan = (
        "🚨 *TELEGRAM – PERINGATAN DETEKSI HAMA/PREDATOR*\n\n"
        f"*Status:* 🔴 HEWAN LIAR / HAMA TERDETEKSI ({objek.upper()} - {confidence*100:.1f}%)\n"
        f"*Lokasi:* Lorong B, Kandang Utama (Kamera Satpam Digital)\n"
        f"*Waktu:* {waktu_str} (WIB)\n"
        f"*Keterangan:* Objek hama {objek} terdeteksi di area lorong kandang! "
        f"Sistem telah mengaktifkan sirine buzzer (GPIO {PIN_BUZZER}) dan lampu sorot (GPIO {PIN_LAMPU}) pada Raspberry Pi secara otomatis "
        f"untuk mengusir hama tersebut. Mohon lakukan pengecekan lapangan segera!"
    )

    url_send_text = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"

    print(f"\n📲 [TELEGRAM] Mengirim notifikasi alert 3x + Foto Capture ke Telegram (@SatpamDigital01_bot)...")
    
    # Pesan #1: Kirim Foto Capture Bukti Hama disertai Caption Alert Lengkap
    photo_sent = False
    has_photo = bool(photo_bytes) or (bool(foto_path) and os.path.exists(foto_path))
    if has_photo:
        caption_1 = f"📸 *[ALERT #1/3 – BUKTI TANGKAPAN KAMERA]*\n\n" + pesan
        if len(caption_1) > 1024:
            caption_1 = caption_1[:1020] + "..."
        for use_md in (True, False):
            try:
                cap_try = caption_1 if use_md else caption_1.replace("*", "")
                send_telegram_photo(chat_id, foto_path, cap_try, photo_bytes=photo_bytes, use_markdown=use_md)
                print(f"   [Telegram #1/3] ✅ FOTO CAPTURE ({os.path.basename(foto_path)}) + Caption berhasil terkirim.")
                photo_sent = True
                break
            except error.HTTPError as e:
                err_body = ""
                try:
                    err_body = e.read().decode("utf-8", errors="ignore")
                except Exception:
                    pass
                print(f"   [Telegram #1/3] Gagal kirim foto (HTTP {e.code}, md={use_md}): {err_body or e}")
            except Exception as e:
                print(f"   [Telegram #1/3] Gagal kirim foto (md={use_md}): {e}")
                break

    if not photo_sent:
        try:
            payload = parse.urlencode({
                "chat_id": chat_id,
                "text": "⚠️ [ALERT #1/3]\n" + pesan,
                "parse_mode": "Markdown"
            }).encode("utf-8")
            req = request.Request(url_send_text, data=payload, method="POST")
            request.urlopen(req, timeout=4)
            print("   [Telegram #1/3] Berhasil terkirim (Text).")
        except Exception as e:
            print(f"   [Telegram #1/3] Gagal: {e}")

    time.sleep(0.5)

    # Pesan #2: Peringatan Pengusiran Aktuator Aktif
    try:
        pesan_2 = (
            f"⚡ *[ALERT #2/3 – MODUL AKTUATOR AKTIF]*\n"
            f"🔴 Sirine Buzzer (GPIO {PIN_BUZZER}) & Lampu Sorot (GPIO {PIN_LAMPU}) AKTIF mengusir {objek.upper()}!\n"
            f"Waktu: {waktu_str} WIB • Zona Kandang Utama."
        )
        payload = parse.urlencode({
            "chat_id": chat_id,
            "text": pesan_2,
            "parse_mode": "Markdown"
        }).encode("utf-8")
        req = request.Request(url_send_text, data=payload, method="POST")
        request.urlopen(req, timeout=4)
        print("   [Telegram #2/3] Berhasil terkirim.")
    except Exception as e:
        print(f"   [Telegram #2/3] Gagal: {e}")

    time.sleep(0.5)

    # Pesan #3: Peringatan Tindak Lanjut Petugas
    try:
        pesan_3 = (
            f"🚨 *[ALERT #3/3 – TINDAK LANJUT SEGERA]*\n"
            f"Petugas jaga dimohon segera mengecek Lorong B Kandang untuk memastikan hama {objek.upper()} telah diusir!\n"
            f"🌐 Live Monitoring: https://satpamdigital.id"
        )
        payload = parse.urlencode({
            "chat_id": chat_id,
            "text": pesan_3,
            "parse_mode": "Markdown"
        }).encode("utf-8")
        req = request.Request(url_send_text, data=payload, method="POST")
        request.urlopen(req, timeout=4)
        print("   [Telegram #3/3] Berhasil terkirim.")
    except Exception as e:
        print(f"   [Telegram #3/3] Gagal: {e}")

# ==============================================================================
# 4. KONTROL HARDWARE FISIK RASPBERRY PI & DATABASE CLOUD
# ==============================================================================
HARDWARE_LOCK = threading.Lock()
ALARM_UNTIL = 0.0
IS_ALARM_THREAD_RUNNING = False

def _alarm_worker():
    global ACTUATOR_STATUS, IS_ALARM_THREAD_RUNNING
    ACTUATOR_STATUS = "TRIGGERED"
    if IS_RASPBERRY:
        try:
            set_buzzer(True)
            set_lampu(True)
            print(f"⚡ [RASPBERRY PI GPIO:{GPIO_BACKEND}] Buzzer (GPIO {PIN_BUZZER}) & Lampu (GPIO {PIN_LAMPU}) -> ALARM AKTIF!")
            while time.time() < ALARM_UNTIL:
                time.sleep(0.15)
            set_buzzer(False)
            set_lampu(False)
            print(f"💤 [RASPBERRY PI GPIO:{GPIO_BACKEND}] Buzzer & Lampu -> STANDBY (MATI)")
        except Exception as e:
            print(f"[GPIO ERROR] {e}")
    else:
        print(f"⚡ [SIMULATOR GPIO] Buzzer (GPIO {PIN_BUZZER}) & Lampu (GPIO {PIN_LAMPU}) AKTIF!")
        while time.time() < ALARM_UNTIL:
            time.sleep(0.15)
        print("💤 [SIMULATOR GPIO] Buzzer & Lampu kembali STANDBY.")

    with HARDWARE_LOCK:
        ACTUATOR_STATUS = "STANDBY"
        IS_ALARM_THREAD_RUNNING = False

def trigger_hardware(duration=4):
    """Mengaktifkan Buzzer (GPIO 27) dan Lampu (GPIO 17) secara thread-safe tanpa tumpang tindih"""
    global ALARM_UNTIL, IS_ALARM_THREAD_RUNNING
    with HARDWARE_LOCK:
        ALARM_UNTIL = max(ALARM_UNTIL, time.time() + duration)
        if not IS_ALARM_THREAD_RUNNING:
            IS_ALARM_THREAD_RUNNING = True
            threading.Thread(target=_alarm_worker, daemon=True).start()

def kirim_ke_database(objek, confidence, foto_name, status, frame_bytes=None):
    """Mengirim log kejadian dan mengunggah foto capture ke Cloud Hostinger"""
    data_dict = {
        "jenis_objek": objek,
        "nilai_confidence": round(confidence, 2),
        "foto_capture": foto_name,
        "status_aktuator": status
    }
    if frame_bytes is not None:
        data_dict["foto_base64"] = base64.b64encode(frame_bytes).decode("utf-8")
        
    payload = json.dumps(data_dict).encode("utf-8")
    req = request.Request(
        API_URL, 
        data=payload, 
        headers={"Content-Type": "application/json", "User-Agent": "SatpamDigital-AI/1.0"}, 
        method="POST"
    )
    try:
        with request.urlopen(req, timeout=5) as res:
            res_json = json.loads(res.read().decode("utf-8"))
            print(f"💾 [HOSTINGER CLOUD] Log #{res_json.get('data', {}).get('id')} & Foto disimpan | {objek} ({confidence*100:.1f}%) -> {status}")
    except Exception as e:
        print(f"[DB ERROR] Gagal kirim ke Hostinger: {e}")

# ==============================================================================
# 5. HTTP MJPEG STREAM & CONTROL SERVER UNTUK WEBSITE (PORT 5000)
# ==============================================================================
class StreamHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        parsed = parse.urlparse(self.path)
        path = parsed.path
        query = parse.parse_qs(parsed.query)

        if path == '/video_feed':
            self.send_response(200)
            self.send_header('Content-Type', 'multipart/x-mixed-replace; boundary=frame')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            while True:
                with FRAME_LOCK:
                    if LATEST_FRAME_JPEG is None:
                        continue
                    frame_data = LATEST_FRAME_JPEG
                
                try:
                    self.wfile.write(b'--frame\r\n')
                    self.send_header('Content-Type', 'image/jpeg')
                    self.send_header('Content-Length', str(len(frame_data)))
                    self.end_headers()
                    self.wfile.write(frame_data)
                    self.wfile.write(b'\r\n')
                    time.sleep(0.04) # ~25 FPS
                except Exception:
                    break

        elif path == '/trigger':
            dur = int(query.get('duration', [3])[0])
            threading.Thread(target=trigger_hardware, args=(dur,), daemon=True).start()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({
                "status": "TRIGGERED",
                "hardware": "Raspberry Pi",
                "pins": {"buzzer": PIN_BUZZER, "lampu": PIN_LAMPU},
                "duration": dur
            }).encode('utf-8'))

        elif path == '/status':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({
                "status": "ONLINE",
                "system": "Raspberry Pi - Satpam Digital",
                "actuator": ACTUATOR_STATUS,
                "pins": {"buzzer": PIN_BUZZER, "lampu": PIN_LAMPU},
                "is_raspberry": IS_RASPBERRY
            }).encode('utf-8'))

        else:
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({
                "status": "active",
                "system": "Satpam Digital Live AI (Raspberry Pi)"
            }).encode('utf-8'))

    def log_message(self, format, *args):
        return # Matikan logging akses http agar terminal tetap bersih

def start_stream_server():
    server = ThreadingHTTPServer(('0.0.0.0', 5000), StreamHandler)
    print("🌐 [STREAM SERVER] Live Video Streaming aktif di: http://localhost:5000/video_feed")
    server.serve_forever()

# Jalankan server stream video di background thread
stream_thread = threading.Thread(target=start_stream_server, daemon=True)
stream_thread.start()

def _get_local_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return ""

def push_live_cloud_worker():
    """Mengunggah live snapshot kamera ke Hostinger setiap ~300ms sekaligus menerima sinkronisasi Kalibrasi Virtual"""
    global PEST_CONFIDENCE_THRESHOLD, MIN_CONSECUTIVE_FRAMES, CALIB_MIN_BRIGHTNESS, CALIB_FLAT_PCT, CALIB_IS_ACTIVE, LAST_CALIB_PULSE_ID
    last_push = 0
    cached_ip = ""
    last_ip_check = 0
    while True:
        time.sleep(0.04)
        now = time.time()
        if now - last_ip_check >= 15.0:
            cached_ip = _get_local_lan_ip()
            last_ip_check = now
        if now - last_push >= 0.28:  # Target ~3.5 FPS
            with FRAME_LOCK:
                frame_data = LATEST_FRAME_JPEG
            if frame_data is not None:
                try:
                    payload = json.dumps({
                        "is_live_stream_frame": True,
                        "pi_local_ip": cached_ip,
                        "foto_base64": base64.b64encode(frame_data).decode("utf-8")
                    }).encode("utf-8")
                    req = request.Request(
                        f"{API_URL}?action=push_live",
                        data=payload,
                        headers={"Content-Type": "application/json", "User-Agent": "SatpamDigital-Live/2.0"},
                        method="POST"
                    )
                    with request.urlopen(req, timeout=1.2) as res:
                        last_push = now
                        resp_raw = res.read().decode("utf-8", errors="ignore")
                        resp_json = json.loads(resp_raw)
                        cal = resp_json.get("calibration")
                        if isinstance(cal, dict):
                            PEST_CONFIDENCE_THRESHOLD = float(cal.get("pest_conf_threshold", 0.72))
                            MIN_CONSECUTIVE_FRAMES = int(cal.get("min_consecutive_frames", 4))
                            CALIB_MIN_BRIGHTNESS = float(cal.get("min_brightness", 32.0))
                            CALIB_FLAT_PCT = float(cal.get("flat_pct_threshold", 68.0))
                            CALIB_IS_ACTIVE = bool(cal.get("is_calibrated", False))
                            pulse_id = int(cal.get("test_pulse_id", 0))
                            if LAST_CALIB_PULSE_ID is None:
                                LAST_CALIB_PULSE_ID = pulse_id
                            elif pulse_id > LAST_CALIB_PULSE_ID:
                                LAST_CALIB_PULSE_ID = pulse_id
                                print("🔧 [KALIBRASI VIRTUAL] Sinyal uji aktuator diterima dari Web! Kedip & Tit 0.4s...")
                                trigger_hardware(duration=0.4)
                except Exception:
                    pass

cloud_live_thread = threading.Thread(target=push_live_cloud_worker, daemon=True)
cloud_live_thread.start()
print("☁️ [HOSTINGER CLOUD] Auto-Sync Live Camera ke https://satpamdigital.id (Mode 3 FPS Zero-Lag) AKTIF")

# ==============================================================================
# 6. LOOP UTAMA AI VISION
# ==============================================================================
def open_usb_camera():
    """Membuka USB webcam secara otomatis (mendukung cabut-colok / pindah /dev/video0..3)"""
    candidates = []
    for idx in [CAMERA_SOURCE, 0, 1, 2, 3]:
        if idx not in candidates:
            candidates.append(idx)
    for idx in candidates:
        c = cv2.VideoCapture(idx)
        if c.isOpened():
            c.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
            c.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            c.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            c.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            ok, test_frame = c.read()
            if ok and test_frame is not None:
                print(f"✅ USB Webcam berhasil terhubung pada index {idx}!")
                return c
            c.release()
    return None

print(f"\nMenghubungkan ke USB Webcam ({CAMERA_SOURCE})...")
cap = None
while cap is None:
    cap = open_usb_camera()
    if cap is None:
        print("⏳ Menunggu USB Webcam terpasang... (coba lagi dalam 1 detik)")
        time.sleep(1.0)

# Cek Chat ID Telegram awal (non-blocking agar tidak menunda stream awal)
threading.Thread(target=get_telegram_chat_id, daemon=True).start()

print("================================================================================")
print("  🛰️ SATPAM DIGITAL - AI VISION RUNNING (RASPBERRY PI & USB WEBCAM)")
print(f"  - Sumber Video Kamera      : USB Webcam (Auto-Reconnect Hotplug Aktif)")
print("  - Mode Streaming Cloud     : 3 FPS Zero-Queue Latency (~300ms)")
print("  - Bot Telegram Alert       : @SatpamDigital01_bot (Spam 3x jika Hama)")
print(f"  - Hardware Raspberry Pi    : Buzzer (GPIO {PIN_BUZZER}), Lampu (GPIO {PIN_LAMPU})")
print("  - Tekan 'q' pada jendela video untuk keluar (atau Ctrl+C jika headless).")
print("================================================================================\n")

read_fail_count = 0
while True:
    # Flush hardware buffer kamera agar selalu membaca frame detik ini
    if cap is not None and cap.isOpened():
        cap.grab()
        ret, frame = cap.read()
        if not ret:
            ret, frame = cap.read()
    else:
        ret, frame = False, None

    if not ret or frame is None:
        read_fail_count += 1
        if read_fail_count >= 10:
            print("⚠️ [HOTPLUG] Koneksi USB Webcam terputus! Mencari ulang kamera...")
            try:
                if cap is not None:
                    cap.release()
            except Exception:
                pass
            time.sleep(0.5)
            cap = open_usb_camera()
            if cap is not None:
                read_fail_count = 0
            else:
                time.sleep(0.5)
        else:
            time.sleep(0.03)
        continue

    read_fail_count = 0

    # ==========================================================
    # LOGIKA & METODE PREDIKSI MURNI (ORIGINAL best.pt SINGLE-MODEL)
    # ==========================================================
    if frame.shape[1] < 640 or frame.shape[0] < 480:
        frame = cv2.resize(frame, (640, 480))
    h, w, _ = frame.shape

    # 0. Filter Multi-Fitur Visual (Out-of-Distribution):
    # Menangkap Lensa Tertutup, Jari/Benda Buram Menempel Lensa, Dinding, & Plafon Kotak-kotak
    roi = frame[int(h*0.15):int(h*0.85), int(w*0.15):int(w*0.85)]
    roi_gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    roi_hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    mean_luma = float(np.mean(roi_gray))
    std_luma = float(np.std(roi_gray))
    med_luma = float(np.median(roi_gray))
    flat_pct = float(np.mean(np.abs(roi_gray.astype(np.float32) - med_luma) < 22.0) * 100.0)
    sat_mean = float(np.mean(roi_hsv[:, :, 1]))
    lap_var = float(cv2.Laplacian(roi_gray, cv2.CV_64F).var())
    edges = cv2.Canny(roi_gray, 40, 120)
    edge_pct = float(np.count_nonzero(edges) / edges.size * 100.0)

    is_lens_covered = (mean_luma < CALIB_MIN_BRIGHTNESS) or (mean_luma > 242.0)
    is_blurry_cover = (lap_var < 28.0 and edge_pct < 1.0)
    is_flat_wall = (flat_pct >= CALIB_FLAT_PCT) or (std_luma < 26.0) or (sat_mean < 16.0 and flat_pct >= 52.0)
    dark_pct = float(np.mean(roi_gray < 45) * 100.0)
    bright_pct = float(np.mean(roi_gray > 215) * 100.0)
    is_extreme_backlight = (dark_pct >= 33.0 and bright_pct >= 14.0)

    # 1. Jalankan Inferensi AI CNN Langsung pada Full Frame Kamera (Metode Asli)
    results = model_pest(frame, verbose=False)[0]
    probs = results.probs

    # 2. Ambil Probabilitas Murni 4 Kelas (Softmax)
    scores = {str(model_pest.names[i]).strip().lower(): float(probs.data[i]) for i in range(len(model_pest.names))}
    score_tikus = scores.get('tikus', 0.0)
    score_ular = scores.get('ular', 0.0)
    score_ayam = scores.get('ayam', 0.0)
    score_manusia = scores.get('manusia', 0.0)

    # 3. Prediksi Utama (Top-1) dari AI Model best.pt
    top1_index = probs.top1
    raw_label = model_pest.names[top1_index]
    conf = float(probs.top1conf)

    # 4. Gerbang Batasan Sistem (4 Kelas: Manusia, Ayam, Tikus, Ular vs Objek Tidak Berlabel)
    SAFE_CONF_THRESHOLD = 0.60
    PEST_CONF_MIN = PEST_CONFIDENCE_THRESHOLD  # 0.72
    req_conf = PEST_CONF_MIN if raw_label.lower() in ['tikus', 'ular'] else SAFE_CONF_THRESHOLD
    raw_logit = max_raw_logit()
    min_logit_req = MIN_LOGIT_PEST if raw_label.lower() in ['tikus', 'ular'] else MIN_LOGIT_SAFE
    is_unlabeled = False
    unlabeled_tag = ""

    if is_lens_covered:
        is_unlabeled = True
        unlabeled_tag = "TIDAK BERLABEL: LENSA TERTUTUP / GELAP"
        score_tikus = score_ular = score_ayam = score_manusia = 0.0
        label = "Tidak Berlabel"
        conf = 0.0
    elif is_blurry_cover:
        is_unlabeled = True
        unlabeled_tag = "TIDAK BERLABEL: KAMERA TERHALANG / BLUR"
        score_tikus = score_ular = score_ayam = score_manusia = 0.0
        label = "Tidak Berlabel"
        conf = 0.0
    elif is_flat_wall:
        is_unlabeled = True
        unlabeled_tag = "TIDAK BERLABEL: DINDING / PLAFON KOSONG"
        score_tikus = score_ular = score_ayam = score_manusia = 0.0
        label = "Tidak Berlabel"
        conf = 0.0
    elif raw_label.lower() in ['tikus', 'ular'] and is_extreme_backlight and raw_logit < 6.0:
        is_unlabeled = True
        unlabeled_tag = "TIDAK BERLABEL: SILUET BACKLIGHT / GELAP"
        label = "Tidak Berlabel"
    elif raw_logit < min_logit_req:
        is_unlabeled = True
        unlabeled_tag = "OBJEK TIDAK BERLABEL (Di Luar 4 Kelas)"
        label = "Tidak Berlabel"
    elif OOD_GATE is not None and ood_distance() > OOD_GATE["thr"]:
        is_unlabeled = True
        unlabeled_tag = "OBJEK TIDAK BERLABEL (Di Luar 4 Kelas)"
        label = "Tidak Berlabel"
    elif conf < req_conf:
        is_unlabeled = True
        unlabeled_tag = "OBJEK TIDAK BERLABEL (Di Luar 4 Kelas)"
        label = "Tidak Berlabel"
    else:
        label = raw_label

    # Logika Sistem Cerdas: HAMA vs OBJEK AMAN vs TIDAK BERLABEL
    if is_unlabeled or label.lower() in ['manusia', 'ayam']:
        is_pest = False
    elif label.lower() in ['tikus', 'ular'] and conf >= PEST_CONF_MIN:
        is_pest = True
    else:
        is_pest = False

    category_text = (
        "TIDAK BERLABEL" if is_unlabeled
        else (f"HAMA {label.upper()}" if is_pest else ("OBJEK AMAN" if label in ['Manusia', 'Ayam'] else "STANDBY"))
    )

    # Filter konsistensi: 4 frame berturut-turut untuk alarm fisik (anti glitch transisi tangan)
    if is_pest:
        PEST_CONSECUTIVE_COUNT += 1
        print(f"🚨 [HAMA TERDETEKSI] {label.upper()} ({conf*100:.1f}%) | Verifikasi: {PEST_CONSECUTIVE_COUNT}/{MIN_CONSECUTIVE_FRAMES}")
    else:
        PEST_CONSECUTIVE_COUNT = 0

    alarm_verified = PEST_CONSECUTIVE_COUNT >= MIN_CONSECUTIVE_FRAMES
    status = "TRIGGERED" if alarm_verified else "SAFE"

    # Warna visual HUD: Merah (Hama), Hijau (Manusia), Biru (Ayam), Abu-abu (Tidak Berlabel)
    if is_unlabeled:
        color = (175, 182, 195)
    elif is_pest:
        color = (0, 0, 255)
    elif label.lower() == "manusia":
        color = (0, 200, 0)
    else:
        color = (255, 140, 0)

    now = time.time()

    # JIKA HAMA TERDETEKSI KONSISTEN (VERIFIED)
    if alarm_verified:
        threading.Thread(target=trigger_hardware, daemon=True).start()

        need_tg = (now - LAST_TELEGRAM_TIME >= TELEGRAM_COOLDOWN)
        need_db = (now - LAST_DB_TIME >= DB_INTERVAL)
        if need_tg or need_db:
            filename = f"snap_{label.lower()}_{int(now)}.jpg"
            _, img_encoded = cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
            img_bytes = img_encoded.tobytes()
            if need_tg:
                LAST_TELEGRAM_TIME = now
                t_thread = threading.Thread(
                    target=send_telegram_alert_3x,
                    args=(label, conf, filename, img_bytes),
                    daemon=True,
                )
                t_thread.start()
            if need_db:
                LAST_DB_TIME = now
                cv2.imwrite(os.path.join(BASE_DIR, filename), frame)
                threading.Thread(target=kirim_ke_database, args=(label, conf, filename, status, img_bytes), daemon=True).start()

    elif not is_unlabeled and not is_pest and label in ['Manusia', 'Ayam']:
        if now - LAST_DB_TIME >= 4.0:
            LAST_DB_TIME = now
            filename = f"snap_{label.lower()}_{int(now)}.jpg"
            cv2.imwrite(filename, frame)
            _, img_encoded = cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
            threading.Thread(target=kirim_ke_database, args=(label, conf, filename, status, img_encoded.tobytes()), daemon=True).start()

    # ==========================================================
    # GAMBAR BOUNDING BOX (POSISI Y DISESUAIKAN AGAR 100% TERLIHAT
    # TIDAK TERTUTUP OVERLAY BAR ATAS/BAWAH DI SATPAMDIGITAL.ID)
    # ==========================================================
    bx1, by1, bx2, by2 = int(w*0.16), int(h*0.33), int(w*0.84), int(h*0.76)
    if is_unlabeled:
        cv2.rectangle(frame, (bx1, by1), (bx2, by2), (175, 182, 195), 2)
        badge_w = min(w - bx1 - 20, max(310, len(unlabeled_tag) * 9 + 18))
        cv2.rectangle(frame, (bx1, by1 - 26), (bx1 + badge_w, by1), (65, 72, 86), -1)
        cv2.putText(frame, unlabeled_tag, (bx1 + 7, by1 - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.46, (245, 247, 250), 1)
        sub_note = "Batasan Sistem: Hanya Manusia, Ayam, Tikus, Ular"
        cv2.rectangle(frame, (bx1, by2 - 24), (bx2, by2), (30, 35, 44), -1)
        cv2.putText(frame, sub_note, (bx1 + 8, by2 - 7), cv2.FONT_HERSHEY_SIMPLEX, 0.43, (200, 210, 225), 1)
    else:
        # A. Kotak Manusia (HIJAU) jika terdeteksi
        if label.lower() == 'manusia' or score_manusia >= SAFE_CONF_THRESHOLD:
            cv2.rectangle(frame, (int(w*0.18), by1), (int(w*0.82), by2), (0, 220, 0), 2)
            cv2.rectangle(frame, (int(w*0.18), by1 - 25), (int(w*0.18) + 165, by1), (0, 200, 0), -1)
            cv2.putText(frame, f"MANUSIA ({score_manusia*100:.0f}%)", (int(w*0.18) + 5, by1 - 7), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (0, 0, 0), 2)

        # B. Kotak Ayam / Unggas (BIRU) jika terdeteksi
        if label.lower() == 'ayam' or score_ayam >= SAFE_CONF_THRESHOLD:
            cv2.rectangle(frame, (int(w*0.20), by1 + 4), (int(w*0.80), by2 - 4), (255, 140, 0), 2)
            cv2.rectangle(frame, (int(w*0.20), by1 - 21), (int(w*0.20) + 145, by1 + 4), (255, 140, 0), -1)
            cv2.putText(frame, f"AYAM ({score_ayam*100:.0f}%)", (int(w*0.20) + 5, by1 - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 2)

        # C. Kotak Tikus (MERAH) jika terdeteksi
        if label.lower() == 'tikus' or score_tikus >= PEST_CONF_MIN:
            cv2.rectangle(frame, (int(w*0.15), by1 - 4), (int(w*0.85), by2 + 4), (0, 0, 255), 3)
            cv2.rectangle(frame, (int(w*0.15), by1 - 29), (int(w*0.15) + 165, by1 - 4), (0, 0, 255), -1)
            cv2.putText(frame, f"TIKUS ({score_tikus*100:.0f}%)", (int(w*0.15) + 6, by1 - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 2)

        # D. Kotak Ular (ORANGE) jika terdeteksi
        if label.lower() == 'ular' or score_ular >= PEST_CONF_MIN:
            cv2.rectangle(frame, (int(w*0.14), by1 - 6), (int(w*0.86), by2 + 6), (0, 140, 255), 3)
            cv2.rectangle(frame, (int(w*0.14), by1 - 31), (int(w*0.14) + 165, by1 - 6), (0, 140, 255), -1)
            cv2.putText(frame, f"ULAR ({score_ular*100:.0f}%)", (int(w*0.14) + 6, by1 - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 2)

    # ==========================================================
    # HEADER HUD: SATU BARIS TUNGGAL 4 OBJEK LENGKAP PERSENTASENYA
    # (Posisi y=104..134 agar tampil utuh di bawah bar atas satpamdigital.id & Tab Baru)
    # ==========================================================
    cv2.rectangle(frame, (20, 104), (w - 20, 134), (20, 24, 30), -1)
    hud_border = (0, 0, 255) if is_pest else ((0, 220, 0) if label.lower() == "manusia" else (120, 128, 140))
    cv2.rectangle(frame, (20, 104), (w - 20, 134), hud_border, 1)

    hud_text = f"Tikus: {score_tikus*100:.0f}%  |  Ular: {score_ular*100:.0f}%  |  Ayam: {score_ayam*100:.0f}%  |  Manusia: {score_manusia*100:.0f}%"
    cv2.putText(frame, hud_text, (32, 124), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1)

    # Indikator Verifikasi jika sedang menghitung frame hama
    if is_pest and not alarm_verified:
        verif_text = f"Verif: {PEST_CONSECUTIVE_COUNT}/{MIN_CONSECUTIVE_FRAMES}..."
        cv2.putText(frame, verif_text, (w - 145, 124), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 220, 255), 1)

    # Corner brackets CCTV
    corner_len = 30
    cv2.line(frame, (40, 85), (40 + corner_len, 85), color, 2)
    cv2.line(frame, (40, 85), (40, 85 + corner_len), color, 2)
    cv2.line(frame, (w - 40, 85), (w - 40 - corner_len, 85), color, 2)
    cv2.line(frame, (w - 40, 85), (w - 40, 85 + corner_len), color, 2)
    cv2.line(frame, (40, h - 60), (40 + corner_len, h - 60), color, 2)
    cv2.line(frame, (40, h - 60), (40, h - 60 - corner_len), color, 2)
    cv2.line(frame, (w - 40, h - 60), (w - 40 - corner_len, h - 60), color, 2)
    cv2.line(frame, (w - 40, h - 60), (w - 40, h - 60 - corner_len), color, 2)

    # Info Aktuator & Telegram bawah
    cv2.rectangle(frame, (20, h - 45), (w - 20, h - 15), (20, 24, 30), -1)
    cv2.rectangle(frame, (20, h - 45), (w - 20, h - 15), color, 1)
    cal_badge = " CAL" if CALIB_IS_ACTIVE else ""
    status_label = f"AKTUATOR: {status} (Buzzer:{PIN_BUZZER} Lampu:{PIN_LAMPU} [{GPIO_BACKEND} v3.4{cal_badge}]) | THR:{int(PEST_CONFIDENCE_THRESHOLD*100)}%"
    cv2.putText(frame, status_label, (35, h - 25), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)

    # Simpan JPEG untuk Web Streamer (Kualitas 65% optimal agar upload 3 FPS sangat ringan ~25KB)
    _, buffer = cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 65])
    with FRAME_LOCK:
        LATEST_FRAME_JPEG = buffer.tobytes()

    # Tampilkan jendela GUI jika environment mendukung (Windows / X11 desktop)
    # Di Raspberry Pi OS Lite headless (tanpa monitor GUI), ini otomatis diabaikan tanpa error
    if os.environ.get("DISPLAY") or os.name == 'nt':
        try:
            cv2.imshow("Satpam Digital - AI Vision & Live Stream", frame)
            if cv2.waitKey(1) & 0xFF == ord('q'):
                break
        except Exception:
            pass

cap.release()
cv2.destroyAllWindows()
