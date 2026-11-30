<?php
/**
 * ==============================================================================
 * SATPAM DIGITAL - QUICK DATABASE & STORAGE RESET UTILITY
 * File: clear.php
 * Akses: https://satpamdigital.id/clear.php
 * ==============================================================================
 */

// 1. Konfigurasi Koneksi Database (Otomatis Lokal vs Cloud Hostinger)
$is_local = in_array($_SERVER['HTTP_HOST'] ?? '', ['localhost', '127.0.0.1']) || php_sapi_name() === 'cli';

if ($is_local) {
    $db_host = '127.0.0.1';
    $db_name = 'satpam_digital';
    $db_user = 'root';
    $db_pass = '';
} else {
    $db_host = getenv('DB_HOST') ?: 'localhost';
    $db_name = getenv('DB_NAME') ?: 'YOUR_DB_NAME';
    $db_user = getenv('DB_USER') ?: 'YOUR_DB_USER';
    $db_pass = getenv('DB_PASS') ?: 'YOUR_DB_PASSWORD';
    if (file_exists(__DIR__ . '/config.local.php')) {
        require __DIR__ . '/config.local.php';
    }
}
$charset = 'utf8mb4';

$action = $_GET['action'] ?? 'clear_all';
$message = '';
$status = 'success';
$deleted_logs = 0;
$deleted_files = 0;
$deleted_reports = 0;
$dummy_inserted = 0;

try {
    $dsn = "mysql:host={$db_host};dbname={$db_name};charset={$charset}";
    $pdo = new PDO($dsn, $db_user, $db_pass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);

    // ==============================================================================
    // A. ACTION: ISI DUMMY DATA (JIKA INGIN TESTING / DEMO KEMBALI)
    // ==============================================================================
    if ($action === 'seed_dummy') {
        $dummy_query = "
            INSERT INTO `logs_deteksi` (`waktu_deteksi`, `jenis_objek`, `nilai_confidence`, `foto_capture`, `status_aktuator`) VALUES
            (NOW() - INTERVAL 120 MINUTE, 'Ayam', 0.88, 'snapshot_ayam_01.jpg', 'SAFE'),
            (NOW() - INTERVAL 105 MINUTE, 'Tikus', 0.94, 'snapshot_tikus_01.jpg', 'TRIGGERED'),
            (NOW() - INTERVAL 90 MINUTE,  'Manusia', 0.97, 'snapshot_manusia_01.jpg', 'SAFE'),
            (NOW() - INTERVAL 75 MINUTE,  'Tikus', 0.91, 'snapshot_tikus_02.jpg', 'TRIGGERED'),
            (NOW() - INTERVAL 60 MINUTE,  'Ular', 0.95, 'snapshot_ular_01.jpg', 'TRIGGERED'),
            (NOW() - INTERVAL 45 MINUTE,  'Ayam', 0.82, 'snapshot_ayam_02.jpg', 'SAFE'),
            (NOW() - INTERVAL 30 MINUTE,  'Tikus', 0.96, 'snapshot_tikus_03.jpg', 'TRIGGERED'),
            (NOW() - INTERVAL 20 MINUTE,  'Manusia', 0.99, 'snapshot_manusia_02.jpg', 'SAFE'),
            (NOW() - INTERVAL 10 MINUTE,  'Tikus', 0.93, 'snapshot_tikus_04.jpg', 'TRIGGERED'),
            (NOW() - INTERVAL 3 MINUTE,   'Ular', 0.92, 'snapshot_ular_02.jpg', 'TRIGGERED');
        ";
        $stmt = $pdo->prepare($dummy_query);
        $stmt->execute();
        $dummy_inserted = 10;
        $message = "10 Baris Data Simulasi Demo Berhasil Ditambahkan!";
    }
    // ==============================================================================
    // B. ACTION: BERSIHKAN SEMUA (DEFAULT: DIJALANKAN OTOMATIS SAAT BUKA CLEAR.PHP)
    // ==============================================================================
    else {
        // 1. Hitung jumlah log deteksi sebelum dihapus
        $count_stmt = $pdo->query("SELECT COUNT(*) FROM `logs_deteksi`");
        $deleted_logs = (int) $count_stmt->fetchColumn();

        // 2. Kosongkan tabel logs_deteksi & reset auto increment
        $pdo->exec("DELETE FROM `logs_deteksi`");
        $pdo->exec("ALTER TABLE `logs_deteksi` AUTO_INCREMENT = 1");

        // 3. Jika diminta juga bersihkan laporan petugas (?clean_reports=1)
        if (!empty($_GET['clean_reports'])) {
            $count_rep = $pdo->query("SELECT COUNT(*) FROM `laporan_petugas`");
            $deleted_reports = (int) $count_rep->fetchColumn();
            $pdo->exec("DELETE FROM `laporan_petugas`");
            $pdo->exec("ALTER TABLE `laporan_petugas` AUTO_INCREMENT = 1");
        }

        // 4. Bersihkan file foto snapshot lama di folder capture/ (Kecuali live.jpg & index.html)
        $capture_dir = __DIR__ . '/capture';
        if (is_dir($capture_dir)) {
            $files = glob($capture_dir . '/*');
            foreach ($files as $file) {
                if (is_file($file)) {
                    $basename = basename($file);
                    // Pertahankan file sistem & live preview
                    if (!in_array($basename, ['live.jpg', 'index.html', '.htaccess'])) {
                        @unlink($file);
                        $deleted_files++;
                    }
                }
            }
        }

        $message = "Database Deteksi & Storage Berhasil Dikosongkan (Total Deteksi = 0)!";
    }

} catch (Exception $e) {
    $status = 'error';
    $message = "Gagal memproses database: " . $e->getMessage();
}

// Jika request berasal dari API / JSON
if (isset($_GET['format']) && $_GET['format'] === 'json') {
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode([
        'status' => $status,
        'message' => $message,
        'deleted_logs' => $deleted_logs,
        'deleted_files' => $deleted_files,
        'deleted_reports' => $deleted_reports,
        'timestamp' => date('Y-m-d H:i:s')
    ]);
    exit;
}
?>
<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset Database - Satpam Digital</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@500;600;700&display=swap" rel="stylesheet">
    <script src="https://cdn.tailwindcss.com"></script>
    <style>
        body {
            font-family: 'Plus Jakarta Sans', sans-serif;
            background: linear-gradient(135deg, #f0f4ff 0%, #e8eeff 100%);
        }
        .code-font {
            font-family: 'JetBrains Mono', monospace;
        }
    </style>
</head>
<body class="min-h-screen flex items-center justify-center p-4">

    <div class="max-w-md w-full bg-white rounded-3xl shadow-xl border border-blue-100 overflow-hidden transition-all duration-300 hover:shadow-2xl">
        <!-- Header Banner -->
        <div class="<?= $status === 'success' ? 'bg-gradient-to-r from-emerald-500 to-teal-600' : 'bg-gradient-to-r from-rose-500 to-red-600' ?> p-6 text-white text-center relative">
            <div class="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/20 backdrop-blur-md mb-3 shadow-inner">
                <?php if ($status === 'success'): ?>
                    <svg class="w-9 h-9 text-white animate-bounce" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"></path>
                    </svg>
                <?php else: ?>
                    <svg class="w-9 h-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 18L18 6M6 6l12 12"></path>
                    </svg>
                <?php endif; ?>
            </div>
            <h1 class="text-2xl font-black tracking-tight">
                <?= $status === 'success' ? 'Reset Berhasil!' : 'Terjadi Kesalahan' ?>
            </h1>
            <p class="text-white/80 text-xs mt-1 font-medium">Satpam Digital System Maintenance</p>
        </div>

        <!-- Body Content -->
        <div class="p-6">
            <div class="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 mb-5 text-center">
                <p class="text-sm font-semibold text-slate-700">
                    <?= htmlspecialchars($message) ?>
                </p>
            </div>

            <?php if ($status === 'success' && $action !== 'seed_dummy'): ?>
            <!-- Statistik Hasil Reset -->
            <div class="grid grid-cols-2 gap-3 mb-6">
                <div class="bg-blue-50/60 border border-blue-100 rounded-2xl p-3.5 text-center">
                    <span class="block text-xs font-bold uppercase tracking-wider text-blue-600">Log Deteksi</span>
                    <span class="text-2xl font-black text-slate-800 code-font"><?= $deleted_logs ?></span>
                    <span class="block text-[11px] text-slate-500">Data Dihapus</span>
                </div>
                <div class="bg-purple-50/60 border border-purple-100 rounded-2xl p-3.5 text-center">
                    <span class="block text-xs font-bold uppercase tracking-wider text-purple-600">File Foto</span>
                    <span class="text-2xl font-black text-slate-800 code-font"><?= $deleted_files ?></span>
                    <span class="block text-[11px] text-slate-500">Foto Capture Bersih</span>
                </div>
            </div>

            <!-- Auto Redirect Notice -->
            <div class="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 mb-5">
                <div class="flex items-center gap-2.5">
                    <span class="relative flex h-3 w-3">
                      <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span class="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                    </span>
                    <span class="text-xs font-semibold text-emerald-800">Menuju Dashboard dalam:</span>
                </div>
                <span id="countdown" class="text-sm font-black text-emerald-700 code-font bg-white px-2.5 py-0.5 rounded-lg border border-emerald-200">5 detik</span>
            </div>
            <?php endif; ?>

            <!-- Action Buttons -->
            <div class="space-y-2.5">
                <a href="/" class="flex items-center justify-center gap-2 w-full py-3.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl font-bold text-sm shadow-lg shadow-blue-500/25 transition-all transform active:scale-[0.98]">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"></path></svg>
                    Buka Dashboard Sekarang
                </a>

                <div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                    <a href="clear.php" class="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-center text-xs font-semibold transition">
                        ⚡ Reset Lagi
                    </a>
                    <a href="clear.php?action=seed_dummy" class="py-2.5 px-3 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-xl text-center text-xs font-semibold transition">
                        📦 Isi Data Demo
                    </a>
                </div>
            </div>
        </div>

        <!-- Footer -->
        <div class="px-6 py-3 bg-slate-50 border-t border-slate-100 text-center">
            <p class="text-[11px] text-slate-400">Satpam Digital IoT &copy; 2026 &bull; Cloud Hostinger Edition</p>
        </div>
    </div>

    <script>
        // Hitung mundur 5 detik untuk redirect otomatis ke Dashboard
        let timeLeft = 5;
        const countdownEl = document.getElementById('countdown');
        if (countdownEl) {
            const timer = setInterval(() => {
                timeLeft--;
                countdownEl.innerText = timeLeft + ' detik';
                if (timeLeft <= 0) {
                    clearInterval(timer);
                    window.location.href = '/';
                }
            }, 1000);
        }
    </script>
</body>
</html>
