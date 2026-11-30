<?php
/**
 * REST API Backend - Satpam Digital IoT Monitoring
 * File: api.php
 */

// 1. CORS & Response Headers
header('Content-Type: application/json; charset=UTF-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');

// Handle CORS Preflight request
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// 2. Database Configuration
$is_local = in_array($_SERVER['HTTP_HOST'] ?? '', ['localhost', '127.0.0.1']) || php_sapi_name() === 'cli';

if ($is_local) {
    // Pengaturan Lokal (Laragon)
    $db_host = '127.0.0.1';
    $db_name = 'satpam_digital';
    $db_user = 'root';
    $db_pass = '';
} else {
    // Pengaturan Cloud Database (muat dari config.local.php atau environment variable)
    $db_host = getenv('DB_HOST') ?: 'localhost';
    $db_name = getenv('DB_NAME') ?: 'YOUR_DB_NAME';
    $db_user = getenv('DB_USER') ?: 'YOUR_DB_USER';
    $db_pass = getenv('DB_PASS') ?: 'YOUR_DB_PASSWORD';
    if (file_exists(__DIR__ . '/config.local.php')) {
        require __DIR__ . '/config.local.php';
    }
}
$charset = 'utf8mb4';

// 3. Database Connection (PDO)
try {
    $dsn = "mysql:host={$db_host};dbname={$db_name};charset={$charset}";
    $options = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ];
    $pdo = new PDO($dsn, $db_user, $db_pass, $options);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode([
        'status'  => 'error',
        'message' => 'Koneksi database gagal: ' . $e->getMessage()
    ]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
$action = isset($_GET['action']) ? trim($_GET['action']) : '';

// Helper: Membaca konfigurasi Kalibrasi Virtual Sensor Optik & AI
function load_calibration_config() {
    $calFile = __DIR__ . '/capture/calibration.json';
    $defaults = [
        'is_calibrated'          => false,
        'calibrated_at'          => null,
        'mode'                   => 'default',
        'ambient_luma'           => 112.0,
        'contrast_std'           => 54.0,
        'flatness_pct'           => 22.0,
        'focus_score'            => 88.0,
        'lighting_status'        => 'Standar Pabrik (Belum Dikalibrasi)',
        'camera_online'          => false,
        'pest_conf_threshold'    => 0.72,
        'min_consecutive_frames' => 4,
        'min_brightness'         => 32.0,
        'flat_pct_threshold'     => 68.0,
        'test_pulse_id'          => 0
    ];
    if (file_exists($calFile)) {
        $decoded = json_decode(@file_get_contents($calFile), true);
        if (is_array($decoded)) {
            return array_merge($defaults, $decoded);
        }
    }
    return $defaults;
}

// Helper: Analisis Piksel Nyata dari Sensor Kamera (live.jpg) menggunakan PHP GD
function analyze_live_optical_frame($liveFile) {
    $result = [
        'sampled'       => false,
        'camera_online' => false,
        'ambient_luma'  => 110.0,
        'contrast_std'  => 52.0,
        'flatness_pct'  => 24.0,
        'focus_score'   => 85.0
    ];
    if (!file_exists($liveFile)) {
        return $result;
    }
    $age = abs(time() - @filemtime($liveFile));
    $result['camera_online'] = ($age <= 20);

    if (!function_exists('imagecreatefromjpeg')) {
        return $result;
    }
    $im = @imagecreatefromjpeg($liveFile);
    if (!$im) {
        return $result;
    }
    $w = imagesx($im);
    $h = imagesy($im);
    // Sampling area tengah (ROI 20%..80% X, 30%..75% Y agar tidak mengenai bar teks HUD)
    $x0 = intval($w * 0.20);
    $x1 = intval($w * 0.80);
    $y0 = intval($h * 0.30);
    $y1 = intval($h * 0.75);
    $stepX = max(1, intval(($x1 - $x0) / 40));
    $stepY = max(1, intval(($y1 - $y0) / 30));

    $lumas = [];
    $gradSum = 0.0;
    $gradCnt = 0;
    $prevLuma = null;

    for ($y = $y0; $y < $y1; $y += $stepY) {
        $prevLuma = null;
        for ($x = $x0; $x < $x1; $x += $stepX) {
            $rgb = imagecolorat($im, $x, $y);
            $r = ($rgb >> 16) & 0xFF;
            $g = ($rgb >> 8) & 0xFF;
            $b = $rgb & 0xFF;
            $luma = 0.299 * $r + 0.587 * $g + 0.114 * $b;
            $lumas[] = $luma;
            if ($prevLuma !== null) {
                $gradSum += abs($luma - $prevLuma);
                $gradCnt++;
            }
            $prevLuma = $luma;
        }
    }
    imagedestroy($im);

    $n = count($lumas);
    if ($n > 10) {
        $mean = array_sum($lumas) / $n;
        $varSum = 0.0;
        foreach ($lumas as $v) {
            $varSum += ($v - $mean) * ($v - $mean);
        }
        $std = sqrt($varSum / $n);

        $sorted = $lumas;
        sort($sorted);
        $median = $sorted[intval($n / 2)];
        $flatCnt = 0;
        foreach ($lumas as $v) {
            if (abs($v - $median) < 22.0) {
                $flatCnt++;
            }
        }
        $flatPct = ($flatCnt / $n) * 100.0;
        $avgGrad = $gradCnt > 0 ? ($gradSum / $gradCnt) : 5.0;
        $focusScore = min(99.0, max(12.0, round(($avgGrad / 14.0) * 100.0, 1)));

        $result['sampled']      = true;
        $result['ambient_luma'] = round($mean, 1);
        $result['contrast_std'] = round($std, 1);
        $result['flatness_pct'] = round($flatPct, 1);
        $result['focus_score']  = $focusScore;
    }
    return $result;
}

// ========================================================
// 4. Handle HTTP GET
// ========================================================
if ($method === 'GET') {
    
    // Mendapatkan konfigurasi & hasil Kalibrasi Virtual terkini
    if ($action === 'get_calibration') {
        $cal = load_calibration_config();
        $liveFile = __DIR__ . '/capture/live.jpg';
        if (file_exists($liveFile)) {
            $cal['camera_online'] = (abs(time() - @filemtime($liveFile)) <= 20);
        }
        echo json_encode([
            'status'      => 'success',
            'calibration' => $cal
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Mendapatkan IP Lokal Raspberry Pi terkini yang terdaftar secara otomatis
    if ($action === 'get_pi_ip') {
        $ipFile = __DIR__ . '/capture/pi_ip.txt';
        $ip = file_exists($ipFile) ? trim(file_get_contents($ipFile)) : 'raspberrypi.local';
        header('Content-Type: application/json; charset=UTF-8');
        header('Access-Control-Allow-Origin: *');
        echo json_encode([
            'status' => 'success',
            'ip'     => $ip,
            'url'    => "http://{$ip}:5000/"
        ]);
        exit;
    }

    // Live Cloud Video Stream Feed: Mengambil snapshot frame kamera terkini
    if ($action === 'get_live') {
        $liveFile = __DIR__ . '/capture/live.jpg';
        if (file_exists($liveFile)) {
            header('Content-Type: image/jpeg');
            header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
            header('Pragma: no-cache');
            header('Expires: 0');
            readfile($liveFile);
            exit;
        } else {
            http_response_code(404);
            header('Content-Type: application/json; charset=UTF-8');
            echo json_encode([
                'status'  => 'error', 
                'message' => 'Live frame belum tersedia atau kamera offline'
            ]);
            exit;
        }
    }

    // A. Action Report: Filter & Rekapitulasi Laporan Lengkap
    if ($action === 'report' || $action === 'laporan_rekap') {
        try {
            $startDate = !empty($_GET['start_date']) ? $_GET['start_date'] . ' 00:00:00' : null;
            $endDate   = !empty($_GET['end_date']) ? $_GET['end_date'] . ' 23:59:59' : null;
            $category  = !empty($_GET['category']) ? trim($_GET['category']) : 'all';
            $status    = !empty($_GET['status']) ? trim($_GET['status']) : 'all';
            $month     = !empty($_GET['month']) ? intval($_GET['month']) : null;
            $year      = !empty($_GET['year']) ? intval($_GET['year']) : null;

            $whereClauses = [];
            $params = [];

            if ($month && $year) {
                $whereClauses[] = "MONTH(waktu_deteksi) = :m AND YEAR(waktu_deteksi) = :y";
                $params[':m'] = $month;
                $params[':y'] = $year;
            } elseif ($year) {
                $whereClauses[] = "YEAR(waktu_deteksi) = :y";
                $params[':y'] = $year;
            } elseif ($startDate && $endDate) {
                $whereClauses[] = "waktu_deteksi BETWEEN :start_date AND :end_date";
                $params[':start_date'] = $startDate;
                $params[':end_date'] = $endDate;
            } elseif ($startDate) {
                $whereClauses[] = "waktu_deteksi >= :start_date";
                $params[':start_date'] = $startDate;
            } elseif ($endDate) {
                $whereClauses[] = "waktu_deteksi <= :end_date";
                $params[':end_date'] = $endDate;
            }
            if ($category === 'pest') {
                $whereClauses[] = "LOWER(jenis_objek) IN ('tikus', 'ular')";
            } elseif ($category === 'safe') {
                $whereClauses[] = "LOWER(jenis_objek) IN ('manusia', 'ayam')";
            }
            if ($status !== 'all' && !empty($status)) {
                $whereClauses[] = "status_aktuator = :status_akt";
                $params[':status_akt'] = strtoupper($status);
            }

            $whereSql = !empty($whereClauses) ? ('WHERE ' . implode(' AND ', $whereClauses)) : '';

            $sql = "SELECT id, waktu_deteksi, jenis_objek, CAST(nilai_confidence AS FLOAT) as nilai_confidence, foto_capture, status_aktuator 
                    FROM logs_deteksi 
                    {$whereSql} 
                    ORDER BY waktu_deteksi DESC, id DESC 
                    LIMIT 200";

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $reportLogs = $stmt->fetchAll();

            // Hitung statistik untuk rekapitulasi laporan
            $totalCount = count($reportLogs);
            $pestCount = 0;
            $triggeredCount = 0;
            $confidenceSum = 0;

            foreach ($reportLogs as $row) {
                $objName = strtolower($row['jenis_objek']);
                if (in_array($objName, ['tikus', 'ular'])) {
                    $pestCount++;
                }
                if ($row['status_aktuator'] === 'TRIGGERED') {
                    $triggeredCount++;
                }
                $confidenceSum += floatval($row['nilai_confidence']);
            }

            $avgConfidence = $totalCount > 0 ? round(($confidenceSum / $totalCount) * 100, 1) : 0;

            http_response_code(200);
            echo json_encode([
                'status'  => 'success',
                'data'    => $reportLogs,
                'metrics' => [
                    'total_kejadian'       => $totalCount,
                    'total_hama'           => $pestCount,
                    'total_aman'           => ($totalCount - $pestCount),
                    'total_triggered'      => $triggeredCount,
                    'rata_rata_confidence' => $avgConfidence
                ]
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode([
                'status'  => 'error',
                'message' => 'Gagal membuat laporan: ' . $e->getMessage()
            ]);
        }
        exit;
    }

    // B. Default Action: Ambil 10 Log Deteksi Terbaru + Summary Dashboard
    try {
        $stmt = $pdo->prepare("
            SELECT 
                id, 
                waktu_deteksi, 
                jenis_objek, 
                CAST(nilai_confidence AS FLOAT) as nilai_confidence, 
                foto_capture, 
                status_aktuator 
            FROM logs_deteksi 
            ORDER BY waktu_deteksi DESC, id DESC 
            LIMIT 10
        ");
        $stmt->execute();
        $logs = $stmt->fetchAll();

        // Hitung Total Deteksi Hari Ini
        $stmtToday = $pdo->query("
            SELECT COUNT(*) AS total_today 
            FROM logs_deteksi 
            WHERE DATE(waktu_deteksi) = CURDATE()
        ");
        $totalToday = (int) $stmtToday->fetchColumn();

        // Hitung Hama Paling Sering Muncul (Tikus / Ular)
        $stmtPest = $pdo->query("
            SELECT jenis_objek, COUNT(*) as jumlah 
            FROM logs_deteksi 
            WHERE LOWER(jenis_objek) IN ('tikus', 'ular')
            GROUP BY jenis_objek 
            ORDER BY jumlah DESC 
            LIMIT 1
        ");
        $topPestRow = $stmtPest->fetch();
        $topPest = $topPestRow ? $topPestRow['jenis_objek'] : 'Nihil';

        // Ambil status modul relay saat ini (Relay hanya TRIGGERED jika deteksi hama baru terjadi dalam 15 detik terakhir)
        $latestRelay = 'SAFE';
        if (!empty($logs) && $logs[0]['status_aktuator'] === 'TRIGGERED') {
            $logTimestamp = strtotime($logs[0]['waktu_deteksi']);
            if ($logTimestamp !== false && abs(time() - $logTimestamp) <= 15) {
                $latestRelay = 'TRIGGERED';
            }
        }

        // Hitung Total Semua Log
        $stmtTotal = $pdo->query("SELECT COUNT(*) FROM logs_deteksi");
        $totalAll = (int) $stmtTotal->fetchColumn();

        http_response_code(200);
        echo json_encode([
            'status'  => 'success',
            'data'    => $logs,
            'summary' => [
                'total_deteksi_hari_ini' => $totalToday,
                'hama_terbanyak'         => $topPest,
                'status_relay_saat_ini'  => $latestRelay,
                'total_keseluruhan'      => $totalAll
            ]
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode([
            'status'  => 'error',
            'message' => 'Gagal mengambil data log: ' . $e->getMessage()
        ]);
    }
    exit;
}

// ========================================================
// 5. Handle HTTP POST: Simpan Log Baru dari IoT
// ========================================================
if ($method === 'POST') {
    $rawInput = file_get_contents('php://input');
    $payload = json_decode($rawInput, true);

    if (!is_array($payload) || empty($payload)) {
        $payload = $_POST;
    }

    // Fitur Google OAuth Login: Simpan atau Perbarui Data Petugas di Database
    if ($action === 'google_login') {
        try {
            // Otomatis buat tabel users jika belum ada
            $pdo->exec("CREATE TABLE IF NOT EXISTS `users` (
                `id` INT AUTO_INCREMENT PRIMARY KEY,
                `google_id` VARCHAR(100) DEFAULT NULL,
                `email` VARCHAR(150) NOT NULL UNIQUE,
                `name` VARCHAR(150) NOT NULL,
                `avatar` VARCHAR(255) DEFAULT NULL,
                `role` VARCHAR(50) DEFAULT 'Petugas Monitoring',
                `last_login` TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX `idx_google_id` (`google_id`),
                INDEX `idx_email` (`email`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $googleId = !empty($payload['google_id']) ? trim($payload['google_id']) : null;
            $email    = !empty($payload['email']) ? trim($payload['email']) : null;
            $name     = !empty($payload['name']) ? trim($payload['name']) : 'Petugas Google';
            $avatar   = !empty($payload['avatar']) ? trim($payload['avatar']) : null;

            if (!$googleId || !$email) {
                http_response_code(400);
                echo json_encode(['status' => 'error', 'message' => 'Data profil Google tidak lengkap']);
                exit;
            }

            // Cek apakah user sudah terdaftar berdasarkan google_id atau email
            $stmt = $pdo->prepare("SELECT * FROM users WHERE google_id = :gid OR email = :email LIMIT 1");
            $stmt->execute([':gid' => $googleId, ':email' => $email]);
            $existing = $stmt->fetch();

            if ($existing) {
                $update = $pdo->prepare("UPDATE users SET google_id = :gid, name = :name, avatar = :avatar, last_login = NOW() WHERE id = :id");
                $update->execute([':gid' => $googleId, ':name' => $name, ':avatar' => $avatar, ':id' => $existing['id']]);
                $user = array_merge($existing, ['google_id' => $googleId, 'name' => $name, 'avatar' => $avatar]);
            } else {
                $insert = $pdo->prepare("INSERT INTO users (google_id, email, name, avatar, role) VALUES (:gid, :email, :name, :avatar, 'Petugas Monitoring')");
                $insert->execute([':gid' => $googleId, ':email' => $email, ':name' => $name, ':avatar' => $avatar]);
                $user = [
                    'id'         => (int)$pdo->lastInsertId(),
                    'google_id'  => $googleId,
                    'email'      => $email,
                    'name'       => $name,
                    'avatar'     => $avatar,
                    'role'       => 'Petugas Monitoring',
                    'created_at' => date('Y-m-d H:i:s')
                ];
            }

            http_response_code(200);
            echo json_encode([
                'status'  => 'success',
                'message' => 'Login Google berhasil',
                'user'    => $user
            ]);
            exit;
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(['status' => 'error', 'message' => 'Gagal menyimpan user: ' . $e->getMessage()]);
            exit;
        }
    }

    // Fitur Kalibrasi Virtual Sensor Optik CMOS Kamera & Ambang AI
    if ($action === 'calibrate') {
        $captureDir = __DIR__ . '/capture/';
        if (!is_dir($captureDir)) {
            @mkdir($captureDir, 0755, true);
        }
        $calFile = $captureDir . 'calibration.json';
        $liveFile = $captureDir . 'live.jpg';
        $current = load_calibration_config();
        $mode = !empty($payload['mode']) ? trim($payload['mode']) : 'auto';
        $testActuator = isset($payload['test_actuator']) ? (bool)$payload['test_actuator'] : false;

        if ($mode === 'reset') {
            $newCal = [
                'is_calibrated'          => false,
                'calibrated_at'          => null,
                'mode'                   => 'default',
                'ambient_luma'           => 112.0,
                'contrast_std'           => 54.0,
                'flatness_pct'           => 22.0,
                'focus_score'            => 88.0,
                'lighting_status'        => 'Standar Pabrik (Reset)',
                'camera_online'          => file_exists($liveFile) && (abs(time() - @filemtime($liveFile)) <= 20),
                'pest_conf_threshold'    => 0.72,
                'min_consecutive_frames' => 4,
                'min_brightness'         => 32.0,
                'flat_pct_threshold'     => 68.0,
                'test_pulse_id'          => $current['test_pulse_id']
            ];
        } elseif ($mode === 'manual') {
            $optical = analyze_live_optical_frame($liveFile);
            $confThr = isset($payload['pest_conf_threshold']) ? floatval($payload['pest_conf_threshold']) : $current['pest_conf_threshold'];
            $confThr = max(0.50, min(0.92, round($confThr, 2)));
            $minFrames = isset($payload['min_consecutive_frames']) ? intval($payload['min_consecutive_frames']) : $current['min_consecutive_frames'];
            $minFrames = max(2, min(8, $minFrames));
            $minBright = isset($payload['min_brightness']) ? floatval($payload['min_brightness']) : $current['min_brightness'];
            $minBright = max(15.0, min(60.0, round($minBright, 1)));
            $flatThr = isset($payload['flat_pct_threshold']) ? floatval($payload['flat_pct_threshold']) : $current['flat_pct_threshold'];
            $flatThr = max(45.0, min(90.0, round($flatThr, 1)));

            $newCal = array_merge($current, [
                'is_calibrated'          => true,
                'calibrated_at'          => date('Y-m-d H:i:s'),
                'mode'                   => 'manual',
                'ambient_luma'           => $optical['sampled'] ? $optical['ambient_luma'] : $current['ambient_luma'],
                'contrast_std'           => $optical['sampled'] ? $optical['contrast_std'] : $current['contrast_std'],
                'flatness_pct'           => $optical['sampled'] ? $optical['flatness_pct'] : $current['flatness_pct'],
                'focus_score'            => $optical['sampled'] ? $optical['focus_score'] : $current['focus_score'],
                'camera_online'          => $optical['camera_online'],
                'lighting_status'        => 'Kustom Manual Terkalibrasi',
                'pest_conf_threshold'    => $confThr,
                'min_consecutive_frames' => $minFrames,
                'min_brightness'         => $minBright,
                'flat_pct_threshold'     => $flatThr,
                'test_pulse_id'          => $testActuator ? time() : $current['test_pulse_id']
            ]);
        } else {
            // Mode AUTO: Sampling piksel nyata dari sensor kamera CMOS & adaptasi parameter otomatis
            $optical = analyze_live_optical_frame($liveFile);
            $luma = $optical['ambient_luma'];

            if ($luma < 35.0) {
                $lightStatus = 'Minim Cahaya / Gelap (Terkalibrasi)';
                $recMinBright = 24.0;
            } elseif ($luma < 75.0) {
                $lightStatus = 'Cahaya Redup Indoor (Terkalibrasi)';
                $recMinBright = 26.0;
            } elseif ($luma > 195.0) {
                $lightStatus = 'Cahaya Sangat Terang (Terkalibrasi)';
                $recMinBright = 36.0;
            } else {
                $lightStatus = 'Optimal Seimbang (Terkalibrasi)';
                $recMinBright = 32.0;
            }
            $recConf = 0.72;
            $recFrames = 4;

            $newCal = [
                'is_calibrated'          => true,
                'calibrated_at'          => date('Y-m-d H:i:s'),
                'mode'                   => 'auto',
                'ambient_luma'           => $optical['ambient_luma'],
                'contrast_std'           => $optical['contrast_std'],
                'flatness_pct'           => $optical['flatness_pct'],
                'focus_score'            => $optical['focus_score'],
                'lighting_status'        => $lightStatus,
                'camera_online'          => $optical['camera_online'],
                'pest_conf_threshold'    => $recConf,
                'min_consecutive_frames' => $recFrames,
                'min_brightness'         => $recMinBright,
                'flat_pct_threshold'     => 68.0,
                'test_pulse_id'          => $testActuator ? time() : $current['test_pulse_id']
            ];
        }

        @file_put_contents($calFile, json_encode($newCal, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        http_response_code(200);
        echo json_encode([
            'status'      => 'success',
            'message'     => 'Kalibrasi virtual berhasil disimpan & disinkronkan',
            'calibration' => $newCal
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Fitur Live Cloud Feed: Menerima frame stream real-time dari Python AI untuk ditampilkan di satpamdigital.id
    if ($action === 'push_live' || !empty($payload['is_live_stream_frame'])) {
        $captureDir = __DIR__ . '/capture/';
        if (!is_dir($captureDir)) {
            @mkdir($captureDir, 0755, true);
        }
        if (!empty($payload['pi_local_ip'])) {
            @file_put_contents($captureDir . 'pi_ip.txt', trim($payload['pi_local_ip']));
        }
        if (!empty($payload['foto_base64'])) {
            $imgBinary = base64_decode($payload['foto_base64']);
            if ($imgBinary !== false) {
                @file_put_contents($captureDir . 'live.jpg', $imgBinary);
                http_response_code(200);
                echo json_encode([
                    'status'      => 'success',
                    'message'     => 'Live frame cloud berhasil diperbarui',
                    'timestamp'   => time(),
                    'calibration' => load_calibration_config()
                ]);
                exit;
            }
        }
        http_response_code(400);
        echo json_encode(['status' => 'error', 'message' => 'foto_base64 kosong']);
        exit;
    }

    $jenisObjek = isset($payload['jenis_objek']) ? trim($payload['jenis_objek']) : null;
    $nilaiConfidence = isset($payload['nilai_confidence']) ? floatval($payload['nilai_confidence']) : null;
    $fotoCapture = !empty($payload['foto_capture']) ? trim($payload['foto_capture']) : ('snapshot_' . date('Ymd_His') . '.jpg');
    
    // Simpan file capture biner ke folder public_html/capture/ di Hostinger
    if (!empty($payload['foto_base64'])) {
        $imgBinary = base64_decode($payload['foto_base64']);
        if ($imgBinary !== false) {
            $captureDir = __DIR__ . '/capture/';
            if (!is_dir($captureDir)) {
                @mkdir($captureDir, 0755, true);
            }
            $cleanName = basename($fotoCapture);
            @file_put_contents($captureDir . $cleanName, $imgBinary);
        }
    }

    $statusAktuator = !empty($payload['status_aktuator']) ? strtoupper(trim($payload['status_aktuator'])) : null;

    if (empty($jenisObjek)) {
        http_response_code(400);
        echo json_encode([
            'status'  => 'error',
            'message' => 'Field jenis_objek wajib diisi'
        ]);
        exit;
    }

    if ($nilaiConfidence === null) {
        http_response_code(400);
        echo json_encode([
            'status'  => 'error',
            'message' => 'Field nilai_confidence wajib diisi'
        ]);
        exit;
    }

    if (empty($statusAktuator)) {
        $hamaList = ['tikus', 'ular'];
        $statusAktuator = in_array(strtolower($jenisObjek), $hamaList) ? 'TRIGGERED' : 'SAFE';
    }

    try {
        $sql = "INSERT INTO logs_deteksi (jenis_objek, nilai_confidence, foto_capture, status_aktuator) 
                VALUES (:jenis_objek, :nilai_confidence, :foto_capture, :status_aktuator)";
        $stmt = $pdo->prepare($sql);
        $stmt->execute([
            ':jenis_objek'      => $jenisObjek,
            ':nilai_confidence' => $nilaiConfidence,
            ':foto_capture'     => $fotoCapture,
            ':status_aktuator'  => $statusAktuator
        ]);

        $newId = (int)$pdo->lastInsertId();

        http_response_code(201);
        echo json_encode([
            'status'  => 'success',
            'message' => 'Log deteksi berhasil disimpan',
            'data'    => [
                'id'               => $newId,
                'jenis_objek'      => $jenisObjek,
                'nilai_confidence' => $nilaiConfidence,
                'foto_capture'     => $fotoCapture,
                'status_aktuator'  => $statusAktuator,
                'waktu_deteksi'    => date('Y-m-d H:i:s')
            ]
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode([
            'status'  => 'error',
            'message' => 'Gagal menyimpan log ke database: ' . $e->getMessage()
        ]);
    }
    exit;
}

http_response_code(405);
echo json_encode([
    'status'  => 'error',
    'message' => 'Metode HTTP tidak diizinkan. Gunakan GET atau POST.'
]);
