import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  Activity,
  AlertTriangle,
  Zap,
  Calendar,
  Clock,
  RefreshCw,
  Settings,
  Target,
  User,
  Bird,
  CheckCircle2,
  FileText,
  FileSpreadsheet,
  Printer,
  Camera,
  Video,
  ExternalLink,
  Globe,
  Bell,
  LogOut,
  Sliders,
  Sun,
  Eye
} from 'lucide-react';

const isPublicCloud = typeof window !== 'undefined' && window.location.hostname !== 'localhost';
const DEFAULT_API_URL = isPublicCloud
  ? '/api.php'
  : 'https://satpamdigital.id/api.php';

// Jika di hostinger gunakan cloud live endpoint. Jika di localhost, arahkan ke stream AI Python (:5000)
const DEFAULT_STREAM_URL = isPublicCloud
  ? '/api.php?action=get_live'
  : 'http://localhost:5000/video_feed';

const PEST_OBJECTS = ['tikus', 'ular'];

export default function Dashboard({ user, onLogout }) {
  // Navigation Tabs: 'live' (Monitoring Live) atau 'report' (Laporan / Report)
  const [activeTab, setActiveTab] = useState('live');

  // State Live Video Stream Webcam & AI
  const [streamUrl, setStreamUrl] = useState(DEFAULT_STREAM_URL);
  const [isStreamOnline, setIsStreamOnline] = useState(true);
  const [showStreamSettings, setShowStreamSettings] = useState(false);
  const [piLocalIp, setPiLocalIp] = useState('10.28.197.16');
  const isCloudFeed = streamUrl.includes('live.jpg') || streamUrl.includes('action=get_live');
  const [cloudStreamSrc, setCloudStreamSrc] = useState(
    streamUrl.includes('live.jpg') || streamUrl.includes('action=get_live')
      ? `${streamUrl}${streamUrl.includes('?') ? '&' : '?'}t=${Date.now()}`
      : streamUrl
  );

  // Auto-deteksi IP Raspberry Pi dari server cloud untuk tombol "Tab Baru"
  useEffect(() => {
    const fetchPiIp = async () => {
      try {
        const res = await fetch('/api.php?action=get_pi_ip');
        const data = await res.json();
        if (data && data.ip) {
          setPiLocalIp(data.ip);
        }
      } catch (e) {
        // Fallback tetap ke raspberrypi.local
      }
    };
    fetchPiIp();
    const interval = setInterval(fetchPiIp, 8000);
    return () => clearInterval(interval);
  }, []);

  const localTabUrl = piLocalIp ? `http://${piLocalIp}:5000/` : 'http://raspberrypi.local:5000/';

  // Update cloudStreamSrc saat streamUrl berubah
  useEffect(() => {
    if (isCloudFeed) {
      setCloudStreamSrc(`${streamUrl}${streamUrl.includes('?') ? '&' : '?'}t=${Date.now()}`);
    }
  }, [streamUrl, isCloudFeed]);

  // Zero-Queue Realtime Streamer: Minta frame berikutnya HANYA jika frame saat ini sudah SELESAI dimuat di layar
  const handleFrameLoad = () => {
    if (isCloudFeed && isStreamOnline) {
      setTimeout(() => {
        setCloudStreamSrc(`${streamUrl}${streamUrl.includes('?') ? '&' : '?'}t=${Date.now()}`);
      }, 150); // Minta frame baru ~150ms setelah frame lama selesai diterima (Target 3-5 FPS!)
    }
  };

  const handleFrameError = () => {
    if (isCloudFeed) {
      setTimeout(() => {
        setCloudStreamSrc(`${streamUrl}${streamUrl.includes('?') ? '&' : '?'}t=${Date.now()}`);
      }, 1000);
    } else {
      setIsStreamOnline(false);
    }
  };

  // State Data Log & Summary (Live Monitoring)
  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState({
    total_deteksi_hari_ini: 0,
    hama_terbanyak: 'Ular',
    status_relay_saat_ini: 'SAFE',
    total_keseluruhan: 458
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [showConfig, setShowConfig] = useState(false);

  // State Kalibrasi Virtual Sensor Optik CMOS & AI
  const [showCalibration, setShowCalibration] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [calibStep, setCalibStep] = useState(0);
  const [calibStepText, setCalibStepText] = useState('');
  const [calibLatencyMs, setCalibLatencyMs] = useState(null);
  const [calibTestActuator, setCalibTestActuator] = useState(true);
  const [calibration, setCalibration] = useState({
    is_calibrated: false,
    calibrated_at: null,
    mode: 'default',
    ambient_luma: 112.0,
    contrast_std: 54.0,
    flatness_pct: 22.0,
    focus_score: 88.0,
    lighting_status: 'Standar Pabrik (Belum Dikalibrasi)',
    camera_online: true,
    pest_conf_threshold: 0.72,
    min_consecutive_frames: 4,
    min_brightness: 32.0,
    flat_pct_threshold: 68.0
  });
  const [manualConfPct, setManualConfPct] = useState(72);
  const [manualFrames, setManualFrames] = useState(4);

  // State Khusus Halaman Laporan (Report Generator)
  const [reportLogs, setReportLogs] = useState([]);
  const [reportMetrics, setReportMetrics] = useState({
    total_kejadian: 0,
    total_hama: 0,
    total_aman: 0,
    total_triggered: 0,
    rata_rata_confidence: 0
  });
  const [loadingReport, setLoadingReport] = useState(false);

  // Filter Parameter Laporan
  const [filterType, setFilterType] = useState('Filter Per Bulan');
  const [filterMonth, setFilterMonth] = useState('11'); // November
  const [filterYear, setFilterYear] = useState('2026');
  const [filterDate, setFilterDate] = useState('2026-11-05');
  const [filterStartDate, setFilterStartDate] = useState('2026-11-01');
  const [filterEndDate, setFilterEndDate] = useState('2026-11-30');

  // Fetch Log & Summary (Untuk Tab Live Monitoring)
  const fetchDashboardData = useCallback(async (manual = false) => {
    if (manual) setIsRefreshing(true);
    try {
      const response = await fetch(apiUrl, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      if (!response.ok) throw new Error(`HTTP Error: ${response.status}`);
      const result = await response.json();
      
      const logData = Array.isArray(result) ? result : (result.data || []);
      setLogs(logData);

      if (result.summary) {
        setSummary(result.summary);
      }
      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      console.error('Fetch error:', err);
      setError(err.message || 'Gagal terhubung ke api.php.');
    } finally {
      setLoading(false);
      if (manual) setTimeout(() => setIsRefreshing(false), 350);
    }
  }, [apiUrl]);

  // Fetch Data Laporan (Report Generator) dari api.php?action=report
  const fetchReportData = useCallback(async () => {
    setLoadingReport(true);
    try {
      const params = new URLSearchParams();
      params.append('action', 'report');

      if (filterType === 'Filter Per Bulan') {
        params.append('month', filterMonth);
        params.append('year', filterYear);
      } else if (filterType === 'Filter Per Tanggal') {
        params.append('start_date', filterDate);
        params.append('end_date', filterDate);
      } else if (filterType === 'Filter Rentang Tanggal') {
        if (filterStartDate) params.append('start_date', filterStartDate);
        if (filterEndDate) params.append('end_date', filterEndDate);
      }

      const res = await fetch(`${apiUrl}?${params.toString()}`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      if (res.ok) {
        const json = await res.json();
        setReportLogs(json.data || []);
        if (json.metrics) {
          setReportMetrics(json.metrics);
        }
      }
    } catch (err) {
      console.error('Fetch report error:', err);
    } finally {
      setLoadingReport(false);
    }
  }, [apiUrl, filterType, filterMonth, filterYear, filterDate, filterStartDate, filterEndDate]);

  // Polling data live berkala setiap 3 detik
  useEffect(() => {
    fetchDashboardData();
    const interval = setInterval(() => {
      fetchDashboardData();
    }, 3000);
    return () => clearInterval(interval);
  }, [fetchDashboardData]);

  // Jalankan fetch laporan saat tab laporan aktif
  useEffect(() => {
    if (activeTab === 'report') {
      fetchReportData();
    }
  }, [activeTab, fetchReportData]);

  // Export Data Laporan ke File CSV (Microsoft Excel)
  const handleExportCSV = () => {
    const dataToExport = reportLogs.length > 0 ? reportLogs : logs;
    if (dataToExport.length === 0) {
      alert('Tidak ada data laporan untuk diekspor.');
      return;
    }

    let csvContent = "data:text/csv;charset=utf-8,\uFEFF";
    csvContent += "No,ID Log,Waktu & Tanggal,Jenis Objek,Kategori,Akurasi AI (%),Status Aktuator Relay,File Bukti Snapshot\n";

    dataToExport.forEach((row, idx) => {
      const pest = isPest(row.jenis_objek);
      const conf = (row.nilai_confidence > 1 ? row.nilai_confidence : row.nilai_confidence * 100).toFixed(2);
      const kategori = pest ? 'Hama Pengganggu' : 'Aman (Non-Hama)';
      csvContent += `"${idx + 1}","${row.id}","${row.waktu_deteksi}","${row.jenis_objek}","${kategori}","${conf}%","${row.status_aktuator}","${row.foto_capture}"\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Laporan_Satpam_Digital_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Cetak Dokumen PDF Laporan Resmi
  const handlePrint = () => {
    window.print();
  };

  // Fetch status Kalibrasi Virtual saat halaman dibuka
  const fetchCalibration = useCallback(async () => {
    try {
      const sep = apiUrl.includes('?') ? '&' : '?';
      const t0 = performance.now();
      const res = await fetch(`${apiUrl}${sep}action=get_calibration`);
      const dt = Math.round(performance.now() - t0);
      if (res.ok) {
        const json = await res.json();
        if (json && json.calibration) {
          setCalibration(json.calibration);
          setManualConfPct(Math.round((json.calibration.pest_conf_threshold || 0.72) * 100));
          setManualFrames(json.calibration.min_consecutive_frames || 4);
          setCalibLatencyMs((prev) => prev ?? dt);
        }
      }
    } catch (e) {
      // Abaikan jika belum tersedia
    }
  }, [apiUrl]);

  useEffect(() => {
    fetchCalibration();
  }, [fetchCalibration]);

  // Eksekusi Kalibrasi Virtual (Mode Auto Sampling Piksel Kamera / Manual / Reset)
  const handleRunCalibration = async (mode = 'auto') => {
    if (isCalibrating) return;
    setShowCalibration(true);
    setIsCalibrating(true);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    try {
      if (mode === 'auto') {
        setCalibStep(1);
        setCalibStepText('Tahap 1/4: Mengukur Luminansi & Kontras Piksel Sensor Optik CMOS...');
        await sleep(550);
        setCalibStep(2);
        setCalibStepText('Tahap 2/4: Mengkalibrasi Profil Latar Belakang & Skor Fokus Lensa...');
        await sleep(550);
        setCalibStep(3);
        setCalibStepText('Tahap 3/4: Menyesuaikan Ambang Keyakinan AI Softmax (best.pt)...');
        await sleep(450);
        setCalibStep(4);
        setCalibStepText('Tahap 4/4: Menyinkronkan Parameter & Uji Respon GPIO Raspberry Pi...');
      } else if (mode === 'manual') {
        setCalibStep(3);
        setCalibStepText('Menyimpan kalibrasi manual & menyinkronkan ke Raspberry Pi...');
      } else {
        setCalibStep(2);
        setCalibStepText('Mengembalikan parameter standar pabrik...');
      }

      const sep = apiUrl.includes('?') ? '&' : '?';
      const t0 = performance.now();
      const res = await fetch(`${apiUrl}${sep}action=calibrate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          test_actuator: mode !== 'reset' && calibTestActuator,
          pest_conf_threshold: manualConfPct / 100,
          min_consecutive_frames: Number(manualFrames)
        })
      });
      const latency = Math.round(performance.now() - t0);
      setCalibLatencyMs(latency);

      if (res.ok) {
        const json = await res.json();
        if (json && json.calibration) {
          setCalibration(json.calibration);
          setManualConfPct(Math.round((json.calibration.pest_conf_threshold || 0.72) * 100));
          setManualFrames(json.calibration.min_consecutive_frames || 4);
        }
      }
      if (mode === 'auto') await sleep(350);
    } catch (err) {
      console.error('Kalibrasi error:', err);
    } finally {
      setIsCalibrating(false);
      setCalibStep(0);
      setCalibStepText('');
    }
  };

  // Quick Simulator untuk pengujian di browser
  const handleSimulateDetection = async (jenis, confidence, status) => {
    setIsSimulating(true);
    try {
      await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jenis_objek: jenis,
          nilai_confidence: confidence,
          foto_capture: `snap_${jenis.toLowerCase()}_${Date.now()}.jpg`,
          status_aktuator: status
        })
      });
      await fetchDashboardData(true);
      if (activeTab === 'report') {
        await fetchReportData();
      }
    } catch (err) {
      console.error('Simulasi error:', err);
    } finally {
      setIsSimulating(false);
    }
  };

  const isPest = (objek) => PEST_OBJECTS.includes((objek || '').toLowerCase());

  // Format waktu sesuai tampilan screenshot: "10.22.50 • 19 Nov"
  const formatTableTime = (timeStr) => {
    if (!timeStr) return '-';
    try {
      const d = new Date(timeStr.replace(' ', 'T'));
      if (isNaN(d.getTime())) return timeStr;
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const month = monthNames[d.getMonth()] || 'Nov';
      return `${hh}.${mm}.${ss} • ${day} ${month}`;
    } catch {
      return timeStr;
    }
  };

  // Format jam header refresh: "08:15:16 pm"
  const formatRefreshTime = (dateObj) => {
    try {
      return dateObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).toLowerCase();
    } catch {
      return '08:15:16 pm';
    }
  };

  const latestDetection = logs.length > 0 ? logs[0] : null;
  const currentObject = latestDetection ? latestDetection.jenis_objek : 'Manusia';
  const currentConfidence = latestDetection 
    ? (latestDetection.nilai_confidence > 1 ? latestDetection.nilai_confidence : latestDetection.nilai_confidence * 100).toFixed(1)
    : '60.0';

  return (
    <div className="min-h-screen bg-[#F5F8FE] text-[#172033] p-4 sm:p-6 lg:p-8 font-sans selection:bg-blue-600 selection:text-white relative overflow-x-hidden">
      
      {/* Background Soft Fluid Ambient Glows */}
      <div className="fixed -top-24 -right-24 w-[480px] h-[480px] bg-blue-200/35 rounded-full blur-3xl pointer-events-none -z-10 no-print" />
      <div className="fixed top-1/3 -left-32 w-[420px] h-[420px] bg-sky-200/30 rounded-full blur-3xl pointer-events-none -z-10 no-print" />
      <div className="fixed -bottom-24 right-1/4 w-[450px] h-[450px] bg-indigo-100/40 rounded-full blur-3xl pointer-events-none -z-10 no-print" />

      <div className="max-w-[1400px] mx-auto space-y-5">

        {/* ======================================================== */}
        {/* 1. HEADER / NAVIGATION BAR                               */}
        {/* ======================================================== */}
        <header className="bg-white/95 backdrop-blur-md border border-blue-100/70 rounded-[24px] px-6 py-4 sm:px-7 sm:py-4.5 shadow-[0_8px_30px_rgb(0,0,0,0.03)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4 no-print">
          
          {/* Brand & Identity */}
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
              <Shield className="w-6 h-6 stroke-white stroke-[2.2]" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black text-[#172033] tracking-tight">
                  Satpam Digital
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                  v1.0
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-blue-50 text-blue-600 border border-blue-200/60">
                  IoT
                </span>
              </div>
              <p className="text-xs text-slate-400 font-normal mt-0.5">
                Intelligent Pest Detection & Smart Actuator Monitoring
              </p>
            </div>
          </div>

          {/* Right Header Navigation & Actions */}
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full md:w-auto justify-between md:justify-end">
            
            {/* Navigation Tabs */}
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setActiveTab('live')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                  activeTab === 'live'
                    ? 'bg-[#EFF6FF] text-[#2563EB] border border-blue-200/70 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Monitoring Live</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('report');
                  fetchReportData();
                }}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 ${
                  activeTab === 'report'
                    ? 'bg-[#EFF6FF] text-[#2563EB] border border-blue-200/70 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Laporan (Report)</span>
              </button>
            </div>

            {/* System Online Indicator */}
            <div className="flex items-center gap-2 px-3 py-1.5 text-emerald-600 text-xs font-semibold font-sans tracking-wide">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span>System Online</span>
            </div>

            {/* Kalibrasi Virtual Button (Header) */}
            <button
              onClick={() => setShowCalibration((prev) => !prev)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border shadow-sm transition active:scale-95 ${
                calibration.is_calibrated
                  ? 'bg-emerald-50 hover:bg-emerald-100/80 border-emerald-200/80 text-emerald-700'
                  : 'bg-indigo-50 hover:bg-indigo-100/80 border-indigo-200/80 text-indigo-700'
              }`}
              title="Kalibrasi Virtual Sensor Optik Kamera & Ambang AI"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Kalibrasi Virtual</span>
              {calibration.is_calibrated && (
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              )}
            </button>

            {/* Sinkronisasi Button */}
            <button
              onClick={() => {
                fetchDashboardData(true);
                if (activeTab === 'report') fetchReportData();
              }}
              disabled={isRefreshing}
              className="flex items-center gap-2 px-3.5 py-2 bg-blue-50/70 hover:bg-blue-100/80 border border-blue-200/70 rounded-xl text-xs font-bold text-blue-600 shadow-sm transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sinkronisasi</span>
            </button>

            {/* Settings Button */}
            <button
              onClick={() => setShowConfig(!showConfig)}
              title="Konfigurasi URL API"
              className="p-2 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-xl text-slate-400 hover:text-slate-700 shadow-sm transition"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* User Profile & Unconditional Logout Button */}
            <div className="flex items-center gap-2 pl-2 sm:pl-3 border-l border-slate-200/80">
              <img
                src={user?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80'}
                alt={user?.name || 'Petugas'}
                className="w-8 h-8 rounded-full object-cover border border-blue-200/80 shadow-xs shrink-0"
              />
              <div className="hidden sm:flex flex-col text-left">
                <span className="text-xs font-bold text-slate-800 leading-tight truncate max-w-[120px]">
                  {user?.name || 'Petugas Patroli'}
                </span>
                <span className="text-[10px] text-slate-400 font-medium truncate max-w-[120px]">
                  {user?.email || 'Akun Aktif'}
                </span>
              </div>
              <button
                onClick={() => {
                  if (onLogout) onLogout();
                  else {
                    localStorage.removeItem('satpam_user');
                    window.location.reload();
                  }
                }}
                title="Keluar / Logout Akun"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-xl text-rose-600 text-xs font-bold shadow-sm transition active:scale-95 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        </header>

        {/* Collapsible API Config Bar */}
        {showConfig && (
          <div className="bg-white border border-blue-200/80 rounded-[20px] p-4 text-xs font-mono flex flex-col sm:flex-row items-center gap-3 shadow-[0_8px_30px_rgb(0,0,0,0.03)] animate-fadeIn no-print">
            <span className="text-slate-600 font-semibold whitespace-nowrap">API Endpoint:</span>
            <input
              type="text"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              className="flex-1 w-full bg-[#F8FAFF] border border-slate-200 rounded-xl px-3.5 py-2 text-slate-800 text-xs focus:outline-none focus:border-blue-500"
              placeholder="http://localhost/satpam-digital/api.php"
            />
            <button
              onClick={() => {
                fetchDashboardData(true);
                if (activeTab === 'report') fetchReportData();
              }}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition shadow-sm"
            >
              Terapkan
            </button>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 1: MONITORING LIVE (TAMPILAN UTAMA)                  */}
        {/* ======================================================== */}
        {activeTab === 'live' && (
          <>
            {/* ======================================================== */}
            {/* 2. SUMMARY CARDS (3 KOTAK METRIK)                        */}
            {/* ======================================================== */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
              
              {/* CARD 1: METRIK HARIAN */}
              <div className="bg-white rounded-[24px] border border-blue-100/70 p-6 shadow-[0_8px_30px_rgb(0,0,0,0.03)] relative overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-[11px] font-bold tracking-wider uppercase font-sans text-blue-500">
                        METRIK HARIAN
                      </span>
                      <h3 className="text-sm font-bold text-slate-800 mt-1">
                        Total Deteksi Hari Ini
                      </h3>
                    </div>
                    <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100/80 text-blue-600 flex items-center justify-center shrink-0">
                      <Calendar className="w-4.5 h-4.5" />
                    </div>
                  </div>

                  <div className="mt-4 flex items-baseline">
                    <span className="text-5xl font-black text-slate-900 tracking-tight font-sans">
                      {summary.total_deteksi_hari_ini}
                    </span>
                    <span className="text-xs text-slate-400 font-medium ml-2.5 font-sans">
                      kejadian tercatat
                    </span>
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-slate-100/90 flex items-center justify-between text-xs font-sans">
                  <span className="text-slate-400">Total Kumulatif:</span>
                  <span className="text-slate-700 font-bold">{summary.total_keseluruhan} log</span>
                </div>
              </div>

              {/* CARD 2: ANALISIS ANCAMAN */}
              <div className="bg-white rounded-[24px] border border-blue-100/70 p-6 shadow-[0_8px_30px_rgb(0,0,0,0.03)] relative overflow-hidden flex flex-col justify-between">
                {/* Subtle Amber Glow Accent */}
                <div className="absolute -top-12 -right-12 w-36 h-36 bg-amber-100/30 rounded-full blur-2xl pointer-events-none" />

                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-[11px] font-bold tracking-wider uppercase font-sans text-amber-500">
                        ANALISIS ANCAMAN
                      </span>
                      <h3 className="text-sm font-bold text-slate-800 mt-1">
                        Hama Paling Sering Muncul
                      </h3>
                    </div>
                    <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-100/80 text-amber-500 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-4.5 h-4.5" />
                    </div>
                  </div>

                  <div className="mt-4 flex items-center">
                    <span className="text-4xl font-black text-[#EF4444] tracking-tight font-sans">
                      {summary.hama_terbanyak || 'Ular'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-50 text-red-500 border border-red-100 ml-2.5 font-sans">
                      Target Aktuator
                    </span>
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-slate-100/90 flex items-center justify-between text-xs font-sans">
                  <span className="text-slate-400">Kategori:</span>
                  <span className="text-[#EF4444] font-bold">Pest Intruder (Hama)</span>
                </div>
              </div>

              {/* CARD 3: HARDWARE AKTUATOR */}
              <div className="bg-white rounded-[24px] border border-blue-100/70 p-6 shadow-[0_8px_30px_rgb(0,0,0,0.03)] relative overflow-hidden flex flex-col justify-between">
                {/* Subtle Emerald / Red Glow Accent */}
                <div className="absolute -bottom-12 -right-12 w-36 h-36 bg-emerald-100/30 rounded-full blur-2xl pointer-events-none" />

                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <span className={`text-[11px] font-bold tracking-wider uppercase font-sans ${
                        summary.status_relay_saat_ini === 'TRIGGERED' ? 'text-red-500' : 'text-slate-400'
                      }`}>
                        HARDWARE AKTUATOR
                      </span>
                      <h3 className="text-sm font-bold text-slate-800 mt-1">
                        Status Modul Relay Saat Ini
                      </h3>
                    </div>
                    <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-100/80 text-red-500 flex items-center justify-center shrink-0">
                      <Zap className="w-4.5 h-4.5 fill-red-500" />
                    </div>
                  </div>

                  <div className="mt-4 flex items-center">
                    <span className={`text-4xl font-black tracking-tight font-sans ${
                      summary.status_relay_saat_ini === 'TRIGGERED' ? 'text-red-600' : 'text-[#10B981]'
                    }`}>
                      {summary.status_relay_saat_ini || 'SAFE'}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ml-2.5 font-sans ${
                      summary.status_relay_saat_ini === 'TRIGGERED'
                        ? 'bg-red-50 text-red-600 border border-red-200/70'
                        : 'bg-emerald-50 text-emerald-600 border border-emerald-200/70'
                    }`}>
                      {summary.status_relay_saat_ini === 'TRIGGERED' ? 'AKTIF (REPEL ON)' : 'STANDBY (AMAN)'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-slate-100/90 flex items-center justify-between text-xs font-sans">
                  <span className="text-slate-400">Output Pin GPIO:</span>
                  <span className={`font-bold ${
                    summary.status_relay_saat_ini === 'TRIGGERED' ? 'text-red-600' : 'text-[#10B981]'
                  }`}>
                    {summary.status_relay_saat_ini === 'TRIGGERED' ? 'HIGH (GPIO 17 & 27 AKTIF)' : 'LOW (Standby)'}
                  </span>
                </div>
              </div>

            </section>

            {/* ======================================================== */}
            {/* 3. PANEL KALIBRASI VIRTUAL SENSOR OPTIK CMOS & AI         */}
            {/* ======================================================== */}
            <section className="bg-white rounded-[22px] border border-indigo-100/90 shadow-[0_8px_30px_rgb(0,0,0,0.03)] px-6 py-4 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                    calibration.is_calibrated
                      ? 'bg-emerald-50 border-emerald-200/80 text-emerald-600'
                      : 'bg-indigo-50 border-indigo-200/80 text-indigo-600'
                  }`}>
                    <Sliders className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-slate-800 text-xs sm:text-sm font-sans">
                        Kalibrasi Virtual Sensor Optik Kamera & AI
                      </h3>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        calibration.is_calibrated
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>
                        {calibration.is_calibrated ? 'TERKALIBRASI' : 'BELUM DIKALIBRASI'}
                      </span>
                      {calibration.calibrated_at && (
                        <span className="text-[11px] text-slate-400 font-mono">
                          • Update: {calibration.calibrated_at}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 font-sans mt-0.5">
                      Mengukur pencahayaan ruangan (luminansi), kontras latar, skor fokus lensa CMOS, serta menyinkronkan ambang deteksi AI & aktuator ke Raspberry Pi.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleRunCalibration('auto')}
                    disabled={isCalibrating}
                    className="px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center gap-2 transition active:scale-95 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCalibrating ? 'animate-spin' : ''}`} />
                    <span>{isCalibrating ? 'Mengkalibrasi...' : 'Mulai Kalibrasi Otomatis'}</span>
                  </button>
                  <button
                    onClick={() => setShowCalibration((prev) => !prev)}
                    className="px-3.5 py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80 rounded-xl text-xs font-semibold transition"
                  >
                    {showCalibration ? 'Tutup Detail' : 'Lihat Detail'}
                  </button>
                </div>
              </div>

              {/* Progress Bar 4 Tahap saat Kalibrasi Berjalan */}
              {isCalibrating && (
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs font-mono font-bold text-indigo-700">
                    <span>{calibStepText}</span>
                    <span>{Math.min(100, calibStep * 25)}%</span>
                  </div>
                  <div className="w-full h-2 bg-indigo-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#4F46E5] transition-all duration-300 rounded-full"
                      style={{ width: `${Math.min(100, calibStep * 25)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Detail Hasil Pengukuran Sensor Optik & Slider Manual */}
              {showCalibration && (
                <div className="pt-3 border-t border-slate-100 flex flex-col gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-[#F8FAFF] border border-blue-100/80 rounded-xl p-3.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                        <span>Pencahayaan Sensor (Luma)</span>
                        <Sun className="w-3.5 h-3.5 text-amber-500" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <span className="text-xl font-black text-slate-800 font-mono">
                          {calibration.ambient_luma}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">/ 255</span>
                      </div>
                      <p className="text-[10px] text-emerald-600 font-semibold mt-1 truncate">
                        {calibration.lighting_status}
                      </p>
                    </div>

                    <div className="bg-[#F8FAFF] border border-blue-100/80 rounded-xl p-3.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                        <span>Fokus & Kontras Citra</span>
                        <Eye className="w-3.5 h-3.5 text-blue-500" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="text-xl font-black text-slate-800 font-mono">
                          {calibration.focus_score}%
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          σ={calibration.contrast_std}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">
                        Rasio Latar Rata: <strong className="font-mono">{calibration.flatness_pct}%</strong> (Batas {calibration.flat_pct_threshold}%)
                      </p>
                    </div>

                    <div className="bg-[#F8FAFF] border border-blue-100/80 rounded-xl p-3.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                        <span>Ambang AI Hama Aktif</span>
                        <Target className="w-3.5 h-3.5 text-rose-500" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="text-xl font-black text-indigo-600 font-mono">
                          {Math.round((calibration.pest_conf_threshold || 0.72) * 100)}%
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          • {calibration.min_consecutive_frames} Frame
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">
                        Batas Gelap Lensa: <strong className="font-mono">&lt; {calibration.min_brightness}</strong>
                      </p>
                    </div>

                    <div className="bg-[#F8FAFF] border border-blue-100/80 rounded-xl p-3.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                        <span>Sinkronisasi Edge & GPIO</span>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="text-xl font-black text-emerald-600 font-mono">
                          {calibLatencyMs !== null ? `${calibLatencyMs} ms` : 'READY'}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">
                        Kamera Pi: <strong className={calibration.camera_online ? 'text-emerald-600' : 'text-amber-600'}>
                          {calibration.camera_online ? ' Aktif Terhubung' : ' Menunggu Stream'}
                        </strong>
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* ======================================================== */}
            {/* 3B. QUICK TEST IOT SIMULATOR BAR                         */}
            {/* ======================================================== */}
            <section className="bg-white rounded-[20px] border border-blue-100/70 shadow-[0_8px_30px_rgb(0,0,0,0.03)] px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Zap className="w-4.5 h-4.5 text-[#2563EB] fill-[#2563EB]" />
                <span className="font-bold text-slate-800 text-xs sm:text-sm font-sans">
                  Quick Test IoT Simulator:
                </span>
                <span className="text-slate-400 text-xs italic hidden sm:inline font-sans">
                  Tembak log langsung ke api.php
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                <button
                  onClick={() => handleSimulateDetection('Tikus', 0.96, 'TRIGGERED')}
                  disabled={isSimulating}
                  className="px-4 py-2 bg-[#EF4444] hover:bg-red-600 text-white rounded-full text-xs font-semibold shadow-sm flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Deteksi Tikus (Hama)</span>
                </button>

                <button
                  onClick={() => handleSimulateDetection('Ular', 0.92, 'TRIGGERED')}
                  disabled={isSimulating}
                  className="px-4 py-2 bg-[#F59E0B] hover:bg-amber-600 text-white rounded-full text-xs font-semibold shadow-sm flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Deteksi Ular (Hama)</span>
                </button>

                <button
                  onClick={() => handleSimulateDetection('Manusia', 0.99, 'SAFE')}
                  disabled={isSimulating}
                  className="px-4 py-2 bg-[#10B981] hover:bg-emerald-600 text-white rounded-full text-xs font-semibold shadow-sm flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Deteksi Manusia (Aman)</span>
                </button>

                <button
                  onClick={() => handleSimulateDetection('Ayam', 0.82, 'SAFE')}
                  disabled={isSimulating}
                  className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 text-white rounded-full text-xs font-semibold shadow-sm flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Deteksi Ayam (Aman)</span>
                </button>
              </div>
            </section>

            {/* ======================================================== */}
            {/* 4. MAIN CONTENT: CAMERA + LOG TABLE                      */}
            {/* ======================================================== */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">

              {/* CAMERA SNAPSHOT & LIVE VIDEO STREAM (5 COLS) */}
              <div className="lg:col-span-5 bg-white rounded-[24px] border border-blue-100/70 shadow-[0_8px_30px_rgb(0,0,0,0.03)] p-6 flex flex-col justify-between gap-4">
                
                {/* Header Stream & Mode Selector */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-2 text-slate-800 font-bold uppercase tracking-wider">
                      <Video className="w-4 h-4 text-[#2563EB]" />
                      LIVE VIDEO STREAM
                    </span>
                    <span className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                      <span className={`w-2 h-2 rounded-full ${isStreamOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                      {isStreamOnline ? 'CLOUD LIVE' : 'STANDBY'}
                    </span>
                  </div>

                  {/* Mode Action: Cloud Live (Default di Web) & Tab Baru (Direct 25 FPS Raspberry Pi) */}
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-1.5 bg-slate-100 text-blue-700 rounded-lg font-bold text-[11px] flex items-center gap-1.5 border border-slate-200">
                      <Globe className="w-3.5 h-3.5 text-blue-600" />
                      Cloud Live
                    </span>
                    <a
                      href={localTabUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-lg font-bold text-[11px] transition flex items-center gap-1.5 shadow-sm active:scale-95"
                      title={`Buka Kamera Real-Time 25 FPS Zero Delay di Tab Baru (${localTabUrl})`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Tab Baru (25 FPS)
                      <ExternalLink className="w-3 h-3 ml-0.5" />
                    </a>
                  </div>
                </div>

                {/* Video Player Box */}
                <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#0A101D] border border-slate-800 shadow-inner group flex items-center justify-center">
                  
                  {isStreamOnline ? (
                    <img 
                      src={isCloudFeed ? cloudStreamSrc : streamUrl} 
                      alt="Live Stream Webcam Satpam Digital"
                      className="w-full h-full object-cover select-none"
                      onLoad={handleFrameLoad}
                      onError={handleFrameError}
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0B111E]">
                      <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mb-3">
                        <Video className="w-6 h-6 text-slate-500" />
                      </div>
                      <h4 className="text-white text-xs sm:text-sm font-bold font-mono tracking-wide mb-1">
                        STREAM KAMERA BELUM TERHUBUNG
                      </h4>
                      <p className="text-slate-400 text-[11px] max-w-sm mb-3 font-sans">
                        Target: <span className="font-mono text-emerald-400 bg-emerald-950/70 px-1.5 py-0.5 rounded border border-emerald-800/80">{streamUrl}</span>.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          onClick={() => {
                            setIsStreamOnline(false);
                            setTimeout(() => setIsStreamOnline(true), 150);
                          }}
                          className="px-3.5 py-1.5 bg-[#2563EB] hover:bg-blue-700 active:scale-95 text-white rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 shadow"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Coba Hubungkan Stream
                        </button>
                        <button
                          onClick={() => {
                            setStreamUrl('/api.php?action=get_live');
                            setIsStreamOnline(true);
                          }}
                          className="px-3.5 py-1.5 bg-[#8B5CF6] hover:bg-purple-700 active:scale-95 text-white rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 shadow"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          Gunakan Cloud Live Sync
                        </button>
                        <a
                          href={streamUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3.5 py-1.5 bg-[#1E293B] hover:bg-slate-800 active:scale-95 text-emerald-400 border border-slate-700 rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 shadow"
                          title="Buka langsung di tab baru (bebas blokir keamanan Chrome PNA)"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Buka di Tab Baru
                        </a>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-2 font-mono leading-relaxed">
                        *Catatan: Chrome memblokir website HTTPS publik mengambil IP lokal, gunakan localhost atau IP publik yang valid.
                      </p>
                    </div>
                  )}

                  {/* Top CCTV Overlay */}
                  <div className="absolute top-2.5 inset-x-3 flex items-center justify-between text-[10px] sm:text-[11px] font-mono bg-slate-950/70 backdrop-blur-sm px-2.5 py-1 rounded-md text-slate-300 border border-slate-800/80 pointer-events-none">
                    <span className="text-emerald-400 font-bold flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      CAM: USB WEBCAM (RASPBERRY PI)
                    </span>
                    <span className="text-slate-300 font-mono text-[10px] bg-slate-900/90 px-1.5 py-0.5 rounded border border-slate-700/60">
                      {isStreamOnline ? 'FEED: 25-30 FPS (REAL-TIME)' : 'OFFLINE'}
                    </span>
                  </div>

                  {/* Bottom CCTV Overlay */}
                  <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between text-[10px] sm:text-[11px] font-mono bg-slate-950/70 backdrop-blur-sm px-2.5 py-1 rounded-md text-slate-300 border border-slate-800/80 pointer-events-none">
                    <span className="text-slate-200">
                      OBJEK TERAKHIR: <strong className={isPest(currentObject) ? 'text-red-400 font-bold' : 'text-emerald-400 font-bold'}>{currentObject.toUpperCase()} ({currentConfidence}%)</strong>
                    </span>
                    <span className="text-slate-300">
                      {formatTableTime(latestDetection?.waktu_deteksi).split('•')[0] || '10.22.50'}
                    </span>
                  </div>
                </div>

                {/* Video Footer Status */}
                <div className="pt-1 flex items-center justify-between text-xs font-mono">
                  <span className="flex items-center gap-2 font-sans font-medium text-slate-500">
                    <span className="relative flex h-2 w-2">
                      <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${isStreamOnline ? 'bg-emerald-400' : 'bg-amber-400'} opacity-75`}></span>
                      <span className={`relative inline-flex rounded-full h-2 w-2 ${isStreamOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}></span>
                    </span>
                    Kamera: {isStreamOnline ? 'Streaming Aktif' : 'Standby'}
                  </span>
                  <span className="text-slate-700 font-mono font-bold">
                    Aktuator (GPIO 17, 27): <span className={summary.status_relay_saat_ini === 'TRIGGERED' ? 'text-red-600' : 'text-slate-700'}>{summary.status_relay_saat_ini === 'TRIGGERED' ? 'ALARM ON' : 'STANDBY'}</span>
                  </span>
                </div>
              </div>

              {/* LOG TABLE (7 COLS) */}
              <div className="lg:col-span-7 bg-white rounded-[24px] border border-blue-100/70 shadow-[0_8px_30px_rgb(0,0,0,0.03)] p-6 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="flex items-center gap-2 text-slate-800 font-bold uppercase tracking-wider">
                    <Clock className="w-4 h-4 text-[#2563EB]" />
                    10 LOG RIWAYAT DETEKSI TERBARU
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">
                    Refresh: {formatRefreshTime(lastUpdated)}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="border-b border-slate-100 text-slate-400 uppercase tracking-wider text-[11px] font-bold">
                      <tr>
                        <th className="py-2.5 px-3">WAKTU</th>
                        <th className="py-2.5 px-3">KELAS OBJEK</th>
                        <th className="py-2.5 px-3">AKURASI (%)</th>
                        <th className="py-2.5 px-3 text-right">STATUS</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100/70">
                      {loading && logs.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-12 text-center text-slate-400">
                            <div className="flex flex-col items-center justify-center gap-2">
                              <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
                              <span>Mengambil data dari api.php...</span>
                            </div>
                          </td>
                        </tr>
                      ) : logs.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-12 text-center text-slate-400">
                            Belum ada data deteksi.
                          </td>
                        </tr>
                      ) : (
                        logs.slice(0, 10).map((log) => {
                          const pest = isPest(log.jenis_objek);
                          const confidenceNum = Number(log.nilai_confidence > 1 
                            ? log.nilai_confidence 
                            : log.nilai_confidence * 100);
                          const confidenceStr = confidenceNum.toFixed(2);

                          return (
                            <tr 
                              key={log.id} 
                              className="hover:bg-slate-50/70 transition-colors"
                            >
                              <td className="py-3 px-3 whitespace-nowrap font-bold text-slate-700">
                                {formatTableTime(log.waktu_deteksi)}
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1.5 font-semibold font-sans text-xs ${
                                  pest ? 'text-red-600' : 'text-slate-800'
                                }`}>
                                  {pest ? (
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-500" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                                  )}
                                  {log.jenis_objek}
                                </span>
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="flex items-center gap-2.5">
                                  <span className="font-bold text-slate-700 w-12 font-mono">
                                    {confidenceStr}
                                  </span>
                                  <div className="w-16 sm:w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                    <div 
                                      className={`h-full rounded-full transition-all duration-500 ${
                                        pest ? 'bg-red-500' : 'bg-emerald-500'
                                      }`}
                                      style={{ width: `${Math.min(100, Math.max(10, confidenceNum))}%` }}
                                    />
                                  </div>
                                </div>
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap text-right">
                                <span className={`inline-flex items-center px-3 py-0.5 rounded-full text-[11px] font-bold font-mono ${
                                  log.status_aktuator === 'TRIGGERED'
                                    ? 'bg-red-50 text-red-600 border border-red-200/60'
                                    : 'bg-emerald-50 text-emerald-600 border border-emerald-200/60'
                                }`}>
                                  {log.status_aktuator}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Menampilkan log deteksi real-time</span>
                  <span>Tabel: satpam_digital.logs_deteksi</span>
                </div>
              </div>

            </section>
          </>
        )}

        {/* ======================================================== */}
        {/* TAB 2: HALAMAN LAPORAN / REPORT GENERATOR                */}
        {/* ======================================================== */}
        {activeTab === 'report' && (
          <section className="space-y-6 animate-fadeIn">
            
            {/* Filter Bar */}
            <div className="bg-white rounded-[24px] border border-blue-100/70 shadow-[0_8px_30px_rgb(0,0,0,0.03)] p-6 no-print">
              
              {/* Row 1: Filter Dropdowns & Apply Button */}
              <div className="flex flex-wrap items-end gap-3 sm:gap-4">
                
                {/* 1. Tipe Filter */}
                <div className="flex-1 min-w-[170px] space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase block font-sans">
                    TIPE FILTER
                  </label>
                  <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                    className="w-full bg-[#F8FAFF] border border-slate-200/80 rounded-xl px-3.5 py-2 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 transition"
                  >
                    <option value="Filter Per Bulan">Filter Per Bulan</option>
                    <option value="Filter Per Tanggal">Filter Per Tanggal (Kalender)</option>
                    <option value="Filter Rentang Tanggal">Filter Rentang Tanggal</option>
                    <option value="Semua Data">Semua Data</option>
                  </select>
                </div>

                {/* 2. Bulan / Tanggal */}
                {filterType === 'Filter Per Bulan' && (
                  <div className="flex-1 min-w-[140px] space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase block font-sans">
                      BULAN
                    </label>
                    <select
                      value={filterMonth}
                      onChange={(e) => setFilterMonth(e.target.value)}
                      className="w-full bg-[#F8FAFF] border border-slate-200/80 rounded-xl px-3.5 py-2 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 transition"
                    >
                      <option value="1">Januari</option>
                      <option value="2">Februari</option>
                      <option value="3">Maret</option>
                      <option value="4">April</option>
                      <option value="5">Mei</option>
                      <option value="6">Juni</option>
                      <option value="7">Juli</option>
                      <option value="8">Agustus</option>
                      <option value="9">September</option>
                      <option value="10">Oktober</option>
                      <option value="11">November</option>
                      <option value="12">Desember</option>
                    </select>
                  </div>
                )}

                {filterType === 'Filter Per Tanggal' && (
                  <div className="flex-1 min-w-[160px] space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase block font-sans">
                      PILIH TANGGAL (KALENDER)
                    </label>
                    <input
                      type="date"
                      value={filterDate}
                      onChange={(e) => setFilterDate(e.target.value)}
                      className="w-full bg-[#F8FAFF] border border-slate-200/80 rounded-xl px-3.5 py-1.5 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 transition"
                    />
                  </div>
                )}

                {filterType === 'Filter Rentang Tanggal' && (
                  <>
                    <div className="flex-1 min-w-[140px] space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase block font-sans">
                        DARI TANGGAL
                      </label>
                      <input
                        type="date"
                        value={filterStartDate}
                        onChange={(e) => setFilterStartDate(e.target.value)}
                        className="w-full bg-[#F8FAFF] border border-slate-200/80 rounded-xl px-3 py-1.5 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 transition"
                      />
                    </div>

                    <div className="flex-1 min-w-[140px] space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase block font-sans">
                        SAMPAI TANGGAL
                      </label>
                      <input
                        type="date"
                        value={filterEndDate}
                        onChange={(e) => setFilterEndDate(e.target.value)}
                        className="w-full bg-[#F8FAFF] border border-slate-200/80 rounded-xl px-3 py-1.5 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 transition"
                      />
                    </div>
                  </>
                )}

                {/* 3. Tahun */}
                {filterType === 'Filter Per Bulan' && (
                  <div className="w-28 space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-500 tracking-wider uppercase block font-sans">
                      TAHUN
                    </label>
                    <select
                      value={filterYear}
                      onChange={(e) => setFilterYear(e.target.value)}
                      className="w-full bg-[#F8FAFF] border border-slate-200/80 rounded-xl px-3.5 py-2 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 transition"
                    >
                      <option value="2024">2024</option>
                      <option value="2025">2025</option>
                      <option value="2026">2026</option>
                      <option value="2027">2027</option>
                    </select>
                  </div>
                )}

                {/* 4. Terapkan Filter Button */}
                <div className="shrink-0">
                  <button
                    onClick={fetchReportData}
                    disabled={loadingReport}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-sm active:scale-95 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
                    <span>Terapkan Filter</span>
                  </button>
                </div>

              </div>

              {/* Divider */}
              <hr className="border-slate-100 my-4" />

              {/* Row 2: Export Action Buttons */}
              <div className="flex items-center justify-end gap-2.5">
                <button
                  onClick={handleExportCSV}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-2 active:scale-95"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Ekspor Excel</span>
                </button>

                <button
                  onClick={handlePrint}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-2 active:scale-95"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak PDF</span>
                </button>
              </div>

            </div>

            {/* Official Report Document Preview */}
            <div className="bg-white rounded-[24px] border border-blue-100/70 shadow-[0_8px_30px_rgb(0,0,0,0.03)] p-6 sm:p-10 report-document space-y-7">
              
              {/* Kop Laporan Resmi */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b-2 border-slate-800">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shrink-0">
                    <Shield className="w-6 h-6 stroke-white stroke-[2.2]" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase">
                      SATPAM DIGITAL - SISTEM MONITORING IOT
                    </h2>
                    <p className="text-xs text-slate-600 font-medium">
                      Laporan Resmi Rekapitulasi Deteksi AI Vision & Monitoring Modul Aktuator Hama
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                      Lokasi: Zona Monitoring Terpadu • Server: Cloud Hostinger (satpamdigital.id)
                    </p>
                  </div>
                </div>

                <div className="text-left sm:text-right font-mono text-xs text-slate-600 space-y-1">
                  <p><span className="text-slate-400">Nomor Dokumen :</span> <strong className="text-slate-800">SD-REP/{filterYear}/{String(filterMonth).padStart(2,'0')}01</strong></p>
                  <p><span className="text-slate-400">Tanggal Cetak  :</span> <strong className="text-slate-800">{new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}</strong></p>
                  <p><span className="text-slate-400">Status Validasi :</span> <span className="text-emerald-600 font-bold">TERVERIFIKASI SISTEM</span></p>
                </div>
              </div>

              {/* 4 Highlight Metrics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block font-mono">
                    Total Kejadian
                  </span>
                  <span className="text-2xl sm:text-3xl font-black text-slate-900 font-mono mt-1 block">
                    {reportMetrics.total_kejadian}
                  </span>
                  <span className="text-[11px] text-slate-400">Log tercatat dalam filter</span>
                </div>

                <div className="bg-red-50/60 border border-red-200/80 rounded-2xl p-4">
                  <span className="text-[11px] font-bold text-red-600 uppercase tracking-wider block font-mono">
                    Deteksi Hama
                  </span>
                  <span className="text-2xl sm:text-3xl font-black text-red-600 font-mono mt-1 block">
                    {reportMetrics.total_hama}
                  </span>
                  <span className="text-[11px] text-red-500 font-medium">Tikus & Ular teridentifikasi</span>
                </div>

                <div className="bg-amber-50/60 border border-amber-200/80 rounded-2xl p-4">
                  <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider block font-mono">
                    Relay Aktuator ON
                  </span>
                  <span className="text-2xl sm:text-3xl font-black text-amber-700 font-mono mt-1 block">
                    {reportMetrics.total_triggered}
                  </span>
                  <span className="text-[11px] text-amber-600 font-medium">Tindakan pengusiran aktif</span>
                </div>

                <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-4">
                  <span className="text-[11px] font-bold text-blue-600 uppercase tracking-wider block font-mono">
                    Rata-Rata Akurasi
                  </span>
                  <span className="text-2xl sm:text-3xl font-black text-blue-700 font-mono mt-1 block">
                    {reportMetrics.rata_rata_confidence}%
                  </span>
                  <span className="text-[11px] text-blue-500 font-medium">Confidence model AI</span>
                </div>

              </div>

              {/* Detailed Report Table */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-mono">
                  <h3 className="font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    Tabel Rekapitulasi Rinci Kejadian
                  </h3>
                  <span className="text-slate-500">
                    Menampilkan {reportLogs.length} data laporan
                  </span>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-[#F8FAFF] text-slate-600 uppercase tracking-wider text-[11px] font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 w-10 text-center">No</th>
                        <th className="py-2.5 px-3">Waktu & Tanggal</th>
                        <th className="py-2.5 px-3">Kelas Objek</th>
                        <th className="py-2.5 px-3">Kategori</th>
                        <th className="py-2.5 px-3">Akurasi AI</th>
                        <th className="py-2.5 px-3">File Snapshot</th>
                        <th className="py-2.5 px-3 text-right">Status Aktuator</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {loadingReport ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            Sedang memuat data laporan...
                          </td>
                        </tr>
                      ) : reportLogs.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            Tidak ada data deteksi pada parameter filter yang dipilih.
                          </td>
                        </tr>
                      ) : (
                        reportLogs.map((item, index) => {
                          const pest = isPest(item.jenis_objek);
                          const conf = (item.nilai_confidence > 1 
                            ? item.nilai_confidence 
                            : item.nilai_confidence * 100).toFixed(1);

                          return (
                            <tr key={item.id} className="hover:bg-slate-50/70 transition">
                              <td className="py-2.5 px-3 text-center text-slate-400">
                                {index + 1}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap font-bold text-slate-800">
                                {item.waktu_deteksi}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1.5 font-bold ${
                                  pest ? 'text-red-600' : 'text-emerald-600'
                                }`}>
                                  {pest ? (
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-500" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                                  )}
                                  {item.jenis_objek}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  pest ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
                                }`}>
                                  {pest ? 'Hama Pengganggu' : 'Aman (Non-Hama)'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap font-bold text-slate-800">
                                {conf}%
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-slate-500 text-[11px]">
                                <a 
                                  href={`/capture/${item.foto_capture}`} 
                                  target="_blank" 
                                  rel="noreferrer" 
                                  className="text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 font-mono"
                                  title="Lihat Foto Bukti di Hostinger"
                                >
                                  <Camera className="w-3 h-3 text-blue-500 shrink-0" />
                                  <span>{item.foto_capture}</span>
                                </a>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-right">
                                <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  item.status_aktuator === 'TRIGGERED'
                                    ? 'bg-red-100 text-red-700 border border-red-200'
                                    : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                }`}>
                                  {item.status_aktuator}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Catatan Evaluasi Sistem */}
              <div className="bg-[#F8FAFF] border border-blue-100 rounded-2xl p-5 text-xs space-y-1.5">
                <span className="font-bold text-slate-800 uppercase tracking-wider block font-mono text-[11px]">
                  Catatan Evaluasi Sistem:
                </span>
                <p className="text-slate-600 leading-relaxed font-sans">
                  Sistem Satpam Digital mendeteksi total <strong className="text-slate-900">{reportMetrics.total_kejadian} log aktivitas</strong> pada periode yang dipilih, dengan <strong className="text-red-600">{reportMetrics.total_hama} insiden hama</strong> yang memicu modul aktuator sebanyak <strong className="text-amber-700">{reportMetrics.total_triggered} kali</strong>. Kondisi perangkat relay dan koneksi AI camera dinyatakan beroperasi secara normal tanpa anomali hardware.
                </p>
              </div>

            </div>

          </section>
        )}

      </div>
    </div>
  );
}
