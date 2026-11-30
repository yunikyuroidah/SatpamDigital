import React, { useState, useEffect } from 'react';
import {
  Shield,
  Lock,
  AlertCircle,
  Server,
  KeyRound
} from 'lucide-react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export default function Login({ onLoginSuccess }) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Inisialisasi Google Identity Services (GIS)
  useEffect(() => {
    const setupGoogleAuth = () => {
      if (window.google?.accounts?.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: handleGoogleCallback,
            auto_select: false,
          });

          const targetDiv = document.getElementById('googleSignInBtnContainer');
          if (targetDiv) {
            targetDiv.innerHTML = ''; // bersihkan container sebelum render
            window.google.accounts.id.renderButton(targetDiv, {
              theme: 'outline',
              size: 'large',
              width: 320,
              text: 'signin_with',
              shape: 'pill',
              logo_alignment: 'left'
            });
          }
        } catch (e) {
          console.warn('Google Auth Init Warning:', e);
        }
      }
    };

    if (window.google?.accounts?.id) {
      setupGoogleAuth();
    } else {
      const timer = setInterval(() => {
        if (window.google?.accounts?.id) {
          setupGoogleAuth();
          clearInterval(timer);
        }
      }, 300);
      return () => clearInterval(timer);
    }
  }, []);

  // Handler respons Google Credential (JWT)
  const handleGoogleCallback = async (response) => {
    setIsLoading(true);
    setError(null);
    try {
      const idToken = response.credential;
      if (!idToken) throw new Error('Token credential Google tidak ditemukan.');

      // Decode Base64 JWT Payload
      const base64Url = idToken.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const googleUser = JSON.parse(jsonPayload);

      const userProfile = {
        google_id: googleUser.sub,
        email: googleUser.email,
        name: googleUser.name,
        avatar: googleUser.picture,
        role: 'Petugas Monitoring'
      };

      // Sinkronisasi data user ke MySQL Hostinger via api.php
      try {
        const isPublicCloud = typeof window !== 'undefined' && window.location.hostname !== 'localhost';
        const apiUrl = isPublicCloud ? '/api.php?action=google_login' : 'https://satpamdigital.id/api.php?action=google_login';

        const apiRes = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(userProfile)
        });

        if (apiRes.ok) {
          const resData = await apiRes.json();
          if (resData.user) {
            onLoginSuccess(resData.user);
            return;
          }
        }
      } catch (apiErr) {
        console.warn('Sinkronisasi database API cloud gagal, melanjutkan sesi lokal:', apiErr);
      }

      // Berhasil login secara lokal
      onLoginSuccess(userProfile);
    } catch (err) {
      console.error('Google Auth Error:', err);
      setError('Autentikasi gagal. Pastikan Authorized JavaScript Origins di Google Cloud Console sudah aktif.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F8FE] text-[#172033] flex flex-col justify-center items-center p-4 sm:p-6 font-sans relative overflow-x-hidden selection:bg-blue-600 selection:text-white">
      
      {/* Background Soft Ambient Glows */}
      <div className="fixed -top-28 -right-28 w-[520px] h-[520px] bg-blue-200/40 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="fixed top-1/2 -left-36 w-[450px] h-[450px] bg-sky-200/35 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="fixed -bottom-24 right-1/4 w-[480px] h-[480px] bg-indigo-100/45 rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="w-full max-w-[460px] space-y-6">

        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#2563EB] text-white shadow-lg shadow-blue-500/25 mb-1">
            <Shield className="w-7 h-7 stroke-white stroke-[2.2]" />
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-black text-[#172033] tracking-tight">
              Satpam Digital
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-emerald-50 text-emerald-600 border border-emerald-200/60">
              v1.0
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-blue-50 text-blue-600 border border-blue-200/60">
              IoT
            </span>
          </div>
          <p className="text-xs sm:text-[13px] text-slate-500 font-normal">
            Intelligent Pest Detection & Smart Actuator Monitoring
          </p>
        </div>

        {/* Login Surface Card */}
        <div className="bg-white rounded-[28px] border border-blue-100/70 p-7 sm:p-9 shadow-[0_12px_40px_rgb(0,0,0,0.04)] relative overflow-hidden">
          
          <div className="space-y-6">
            <div className="text-center space-y-1.5">
              <span className="text-[11px] font-bold tracking-wider uppercase font-sans text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-100/80">
                PORTAL KEAMANAN & MONITORING
              </span>
              <h2 className="text-lg font-bold text-slate-800 pt-2">
                Autentikasi Akun Petugas
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed max-w-sm mx-auto">
                Silakan masuk dengan akun Google resmi untuk mengakses live video stream, log deteksi, dan modul kendali aktuator.
              </p>
            </div>

            {/* Error Notification */}
            {error && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-700 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{error}</span>
              </div>
            )}

            {/* Google Identity Services Container - HANYA MELALUI GMAIL / GOOGLE */}
            <div className="py-2 flex flex-col items-center justify-center space-y-3">
              <div id="googleSignInBtnContainer" className="flex justify-center min-h-[46px] w-full">
                {/* Official Google Sign-In Button */}
              </div>
            </div>

            {/* Security Badges */}
            <div className="pt-4 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col items-center justify-center gap-1">
                <Lock className="w-3.5 h-3.5 text-blue-600" />
                <span className="text-[10px] text-slate-600 font-semibold">SSL HTTPS</span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col items-center justify-center gap-1">
                <Server className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-[10px] text-slate-600 font-semibold">Cloud Sync</span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col items-center justify-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-purple-600" />
                <span className="text-[10px] text-slate-600 font-semibold">OAuth 2.0</span>
              </div>
            </div>

          </div>
        </div>

        {/* Footer info */}
        <p className="text-center text-[11px] text-slate-400 font-mono">
          &copy; 2026 Satpam Digital • Powered by Raspberry Pi & YOLO AI
        </p>

      </div>
    </div>
  );
}
