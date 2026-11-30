# ==============================================================================
# SATPAM DIGITAL - TRAINING ULANG v2 (1 CELL LENGKAP, Google Colab, YOLOv8s-cls)
# Upload dataset gabungan (.zip) ke panel Files Colab, lalu jalankan cell ini saja.
# Hasil: model_baru.zip (berisi best.pt + ood_gate.npz) -> terunduh otomatis.
# ==============================================================================
import os, re, sys, glob, shutil, random, zipfile, subprocess
import numpy as np
import cv2
import torch

WORK = os.environ.get("SATPAM_WORK", "/content")
CLASSES = ["Ayam", "Manusia", "Tikus", "Ular"]
IMG_EXT = (".jpg", ".jpeg", ".png", ".bmp", ".webp")
VID_EXT = (".mp4", ".mov", ".avi", ".mkv")
SEED = 42
VAL_FRAC = 0.15
CAP_SOURCES = {"Manusia": 1800}      # Manusia terlalu dominan -> dibatasi
MAX_SIDE = 384                       # simpan ringan (training pakai 224)
FIELD_REPEAT = 3                     # foto/video lapangan Ayam diulang di TRAIN (augmentasi acak)
MIN_AYAM_TRAIN = 1200                # Ayam di-oversample sampai minimal sebanyak ini (TRAIN saja)
VIDEO_STEP_SEC = 0.4

print("=" * 60)
if torch.cuda.is_available():
    print("GPU aktif:", torch.cuda.get_device_name(0))
else:
    print("PERINGATAN: GPU belum aktif! Runtime > Change runtime type > T4 GPU")
print("=" * 60)

# ---------------------------------------------------------------- 1. EKSTRAK ZIP
zips = [z for z in glob.glob(f"{WORK}/*.zip") if "model_baru" not in z]
assert zips, "Tidak ada file .zip di /content. Upload dataset gabungan dulu ke panel Files."
zip_path = max(zips, key=os.path.getsize)
raw = f"{WORK}/raw_data"
shutil.rmtree(raw, ignore_errors=True)
print("Mengekstrak:", zip_path)
with zipfile.ZipFile(zip_path) as z:
    z.extractall(raw)

# ---------------------------------------------------------------- 2. CARI FOLDER KELAS
# Nama folder cukup diawali nama kelas, mis. "Ayam", "AYAM NEW", "Tikus_baru"
class_dirs = {c: [] for c in CLASSES}
for root, dirs, _ in os.walk(raw):
    dirs[:] = [d for d in dirs if d != "__MACOSX"]
    for d in list(dirs):
        first = re.split(r"[^a-z]+", d.lower())[0]
        for c in CLASSES:
            if first == c.lower():
                class_dirs[c].append(os.path.join(root, d))
                dirs.remove(d)      # jangan turun lagi (anti dobel hitung)
                break
for c in CLASSES:
    assert class_dirs[c], f"Folder kelas '{c}' tidak ditemukan di zip!"
    print(f"  {c:8s}: {class_dirs[c]}")

def list_files(dirs_, exts):
    out = []
    for d in dirs_:
        for r, _, fs in os.walk(d):
            out += [os.path.join(r, f) for f in fs if f.lower().endswith(exts)]
    return sorted(out)

# ---------------------------------------------------------------- 3. SPLIT BERDASARKAN SUMBER (ANTI-KEBOCORAN)
def group_key(path):
    name = os.path.basename(path)
    base = re.split(r"\.rf\.", name)[0]            # versi augmentasi Roboflow -> 1 sumber
    base = os.path.splitext(base)[0]
    return re.sub(r"\(\d+\)$", "", base).strip()   # "IMG_x(1)" -> "IMG_x"

def is_field_photo(path, img):
    return max(img.shape[:2]) >= 1500 or re.match(r"IMG_\d{8}_\d{6}", os.path.basename(path)) is not None

def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    h, w = img.shape[:2]
    s = MAX_SIDE / max(h, w)
    if s < 1:
        img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    cv2.imwrite(path, img, [cv2.IMWRITE_JPEG_QUALITY, 90])

def tiles(img):
    """Foto besar lapangan -> beberapa potongan 4:3 supaya sisi kiri/kanan tidak hilang (model membaca center-crop)"""
    h, w = img.shape[:2]
    if w >= h:
        cw = int(h * 4 / 3)
        return [img[:, x0:x0 + cw] for x0 in (0, (w - cw) // 2, w - cw)]
    return [img, img[:w, :], img[h - w:, :]]

split_dir = f"{WORK}/dataset_v2"
shutil.rmtree(split_dir, ignore_errors=True)
rng = random.Random(SEED)
stats = {c: {"train": 0, "val": 0, "src": 0} for c in CLASSES}

for c in CLASSES:
    files = list_files(class_dirs[c], IMG_EXT)
    groups = {}
    for f in files:
        groups.setdefault(group_key(f), []).append(f)
    keys = sorted(groups)
    rng.shuffle(keys)
    if c in CAP_SOURCES:
        keys = keys[:CAP_SOURCES[c]]
    n_val = max(1, int(len(keys) * VAL_FRAC))
    val_keys = set(keys[:n_val])
    stats[c]["src"] = len(keys)
    for k in keys:
        split = "val" if k in val_keys else "train"
        members = groups[k][:1] if split == "val" else groups[k]   # val: 1 versi per sumber
        for f in members:
            img = cv2.imread(f)
            if img is None:
                continue
            tag = re.sub(r"[^A-Za-z0-9_]", "_", os.path.splitext(os.path.basename(f))[0])[:70]
            if is_field_photo(f, img):
                reps = FIELD_REPEAT if (split == "train" and c == "Ayam") else 1
                for ci, t in enumerate(tiles(img)):
                    for r in range(reps):
                        save(t, f"{split_dir}/{split}/{c}/field_{tag}_c{ci}_r{r}.jpg")
                        stats[c][split] += 1
            else:
                save(img, f"{split_dir}/{split}/{c}/{tag}_{abs(hash(f)) % 10**6}.jpg")
                stats[c][split] += 1

    # video (jika ada): bagian awal -> train, bagian akhir -> val, ada jeda supaya tidak mirip
    for vp in list_files(class_dirs[c], VID_EXT):
        cap = cv2.VideoCapture(vp)
        fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        dur = total / fps
        step = max(1, int(fps * VIDEO_STEP_SEC))
        vtag = re.sub(r"[^A-Za-z0-9_]", "_", os.path.splitext(os.path.basename(vp))[0])[:40]
        for idx in range(0, total, step):
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, fr = cap.read()
            if not ok:
                break
            t = idx / fps
            h, w = fr.shape[:2]
            if w > h:
                cw = int(h * 4 / 3); x0 = (w - cw) // 2
                fr = fr[:, x0:x0 + cw]
            if t < dur * 0.70:
                for r in range(FIELD_REPEAT if c == "Ayam" else 1):
                    save(fr, f"{split_dir}/train/{c}/video_{vtag}_t{t:06.1f}_r{r}.jpg"); stats[c]["train"] += 1
            elif t >= dur * 0.80:
                save(fr, f"{split_dir}/val/{c}/video_{vtag}_t{t:06.1f}.jpg"); stats[c]["val"] += 1
        cap.release()
        print(f"  video {os.path.basename(vp)}: {dur:.1f} detik diproses ({c})")

# oversample Ayam (TRAIN saja) agar tidak kalah jauh dari kelas lain
ayam_train = sorted(glob.glob(f"{split_dir}/train/Ayam/*.jpg"))
i = 0
while ayam_train and len(glob.glob(f"{split_dir}/train/Ayam/*.jpg")) < MIN_AYAM_TRAIN:
    src = ayam_train[i % len(ayam_train)]
    shutil.copy(src, src.replace(".jpg", f"_os{i // len(ayam_train)}_{i}.jpg"))
    stats["Ayam"]["train"] += 1
    i += 1
    if i > 20000:
        break

print("\nRINGKASAN DATASET (split per SUMBER, tanpa kebocoran):")
for c in CLASSES:
    s = stats[c]
    print(f"  {c:8s} sumber={s['src']:5d} | train={s['train']:5d} | val={s['val']:4d}")
if os.environ.get("SATPAM_DRY_RUN"):
    raise SystemExit("DRY RUN selesai")

# ---------------------------------------------------------------- 4. TRAINING
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "ultralytics"], check=False)
from ultralytics import YOLO

model = YOLO("yolov8s-cls.pt")
print("\nMEMULAI TRAINING ...")
model.train(
    data=split_dir, epochs=40, imgsz=224, batch=32, patience=10,
    optimizer="AdamW", lr0=0.001, project=f"{WORK}/runs/classify", name="satpam_v2", exist_ok=True,
    hsv_h=0.02, hsv_s=0.7, hsv_v=0.5, degrees=10, translate=0.15, scale=0.6,
    fliplr=0.5, erasing=0.4, auto_augment="randaugment",
)
best_path = f"{WORK}/runs/classify/satpam_v2/weights/best.pt"
best = YOLO(best_path)
names = best.names
assert [names[i] for i in range(4)] == CLASSES, f"Urutan kelas berubah: {names}"

# ---------------------------------------------------------------- 5. EVALUASI + FITUR (hook sebelum predict pertama)
feats_buf = []
best.model.model[-1].linear.register_forward_hook(
    lambda m, i, o: feats_buf.append(i[0].detach().cpu().numpy()))

def run(files):
    feats_buf.clear()
    preds = []
    for r in best.predict(files, imgsz=224, verbose=False, stream=True):
        preds.append(int(r.probs.top1))
    return np.array(preds), np.concatenate(feats_buf, 0).astype(np.float64)

val_files, val_y = [], []
for ci in range(4):
    fs = sorted(glob.glob(f"{split_dir}/val/{CLASSES[ci]}/*.jpg"))
    val_files += fs; val_y += [ci] * len(fs)
val_y = np.array(val_y)
val_pred, val_feat = run(val_files)

print("\n=== AKURASI PER KELAS (VAL, TANPA KEBOCORAN) ===")
for ci in range(4):
    m = val_y == ci
    print(f"  {CLASSES[ci]:8s}: {np.mean(val_pred[m] == ci) * 100:5.1f}%  (n={m.sum()})")
print(f"  OVERALL : {np.mean(val_pred == val_y) * 100:5.1f}%")
field_m = np.array([os.path.basename(f).startswith(("field_", "video_")) for f in val_files])
if field_m.any():
    print(f"  Ayam LAPANGAN (foto+video val): {np.mean(val_pred[field_m] == 0) * 100:5.1f}%  (n={field_m.sum()})")
print("\nConfusion (baris=asli, kolom=prediksi):", CLASSES)
for ci in range(4):
    print(f"  {CLASSES[ci]:8s}", [int(np.sum((val_y == ci) & (val_pred == cj))) for cj in range(4)])

# ---------------------------------------------------------------- 6. GERBANG OPEN-SET (TIDAK BERLABEL TANPA KELAS KE-5)
tr_feats, tr_y = [], []
for ci in range(4):
    fs = sorted(glob.glob(f"{split_dir}/train/{CLASSES[ci]}/*.jpg"))
    rng.shuffle(fs)
    fs = fs[:1500]
    _, f = run(fs)
    tr_feats.append(f); tr_y += [ci] * len(f)
tr_feats = np.concatenate(tr_feats, 0); tr_y = np.array(tr_y)
means = np.stack([tr_feats[tr_y == ci].mean(0) for ci in range(4)])
cen = tr_feats - means[tr_y]
cov = cen.T @ cen / len(cen)
cov += np.eye(cov.shape[0]) * (np.trace(cov) / cov.shape[0]) * 0.05
prec = np.linalg.inv(cov)

def mdist(F):
    d = F[:, None, :] - means[None]
    return np.min(np.einsum("nci,ij,ncj->nc", d, prec, d), axis=1)

dv = mdist(val_feat)
thr = float(np.percentile(dv, 98))
print("\n=== GERBANG OPEN-SET ===")
for p in (90, 95, 98, 99, 99.5):
    print(f"  persentil {p:>4}: jarak = {np.percentile(dv, p):8.1f}")
print(f"  AMBANG DIPAKAI (p98) = {thr:.1f}  -> ~2% objek asli ikut ditolak")
np.savez(f"{WORK}/ood_gate.npz", means=means, prec=prec, thr=thr)

# uji cepat dengan gambar sintetis "asing" + folder opsional /content/ood_test (foto kerudung/plafon/dinding)
synth_dir = f"{WORK}/ood_synth"
os.makedirs(synth_dir, exist_ok=True)
rs = np.random.RandomState(0)
cv2.imwrite(f"{synth_dir}/abu_polos.jpg", np.full((480, 640, 3), 128, np.uint8))
cv2.imwrite(f"{synth_dir}/hitam.jpg", np.zeros((480, 640, 3), np.uint8))
cv2.imwrite(f"{synth_dir}/putih.jpg", np.full((480, 640, 3), 245, np.uint8))
cv2.imwrite(f"{synth_dir}/noise.jpg", rs.randint(0, 255, (480, 640, 3)).astype(np.uint8))
blur_src = cv2.imread(val_files[int(np.where(val_y == 1)[0][0])])
cv2.imwrite(f"{synth_dir}/manusia_blur_berat.jpg", cv2.GaussianBlur(blur_src, (0, 0), 25))
ood_files = sorted(glob.glob(f"{synth_dir}/*.jpg")) + sorted(glob.glob(f"{WORK}/ood_test/*"))
_, ood_feat = run(ood_files)
print("\nUji gambar asing (jarak > ambang = TIDAK BERLABEL):")
for f, d in zip(ood_files, mdist(ood_feat)):
    print(f"  {os.path.basename(f):28s} jarak={d:9.1f} -> {'TIDAK BERLABEL' if d > thr else 'lolos (dikenali)'}")

# ---------------------------------------------------------------- 7. PAKET HASIL
out_zip = f"{WORK}/model_baru.zip"
with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(best_path, "best.pt")
    z.write(f"{WORK}/ood_gate.npz", "ood_gate.npz")
print("\nSELESAI. Paket:", out_zip, "(isi: best.pt + ood_gate.npz)")
try:
    from google.colab import files
    files.download(out_zip)
except Exception as e:
    print("Download manual dari panel Files:", out_zip, "|", e)
