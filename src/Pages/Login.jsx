import React, { useMemo, useState } from "react";
import { Eye, EyeOff, Lock, User } from "lucide-react";
import { loginUser } from "../services/authService.js";
import { getFirebaseClient } from "../lib/firebase.js";

const Login = ({ onLogin }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    // Warm up Firebase initialization while user is typing credentials.
    void getFirebaseClient();
  }, []);

  const canSubmit = useMemo(() => {
    const u = username.trim().length >= 2;
    const p = password.length >= 2;
    return u && p && !isSubmitting;
  }, [username, password, isSubmitting]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const user = await loginUser({
        identifier: username.trim(),
        password,
      });
      await onLogin(user);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Username-ka ama Passphrase-ka aad gelisay waa khalad!";
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-[#1a4d2e]">
      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-6px); }
          40% { transform: translateX(6px); }
          60% { transform: translateX(-4px); }
          80% { transform: translateX(4px); }
        }
        .animate-shake {
          animation: shake 0.35s ease-in-out;
        }
      `}</style>

      {/* Background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(212,175,55,0.16),transparent_40%),radial-gradient(circle_at_80%_10%,rgba(0,0,0,0.35),transparent_45%),linear-gradient(135deg,rgba(0,0,0,0.45)_0%,rgba(0,0,0,0.7)_100%)]" />
        <div className="absolute inset-0 opacity-[0.12] [background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2260%22 height=%2260%22 viewBox=%220 0 60 60%22%3E%3Cg fill=%22none%22 stroke=%22%23d4af37%22 stroke-opacity=%220.25%22 stroke-width=%221%22%3E%3Cpath d=%22M30 6l12 12-12 12-12-12z%22/%3E%3Cpath d=%22M30 30l12 12-12 12-12-12z%22/%3E%3Cpath d=%22M6 30l12-12 12 12-12 12z%22/%3E%3Cpath d=%22M30 30l12-12 12 12-12 12z%22/%3E%3C/g%3E%3C/svg%3E')]" />
      </div>

      <div className="relative z-10 flex min-h-[100dvh] items-center justify-center px-4 py-6">
        <div className="relative w-full max-w-md rounded-[2.2rem] border border-[#d4af37]/20 bg-white/10 px-5 pb-6 pt-16 shadow-[0_36px_110px_-60px_rgba(0,0,0,0.85)] backdrop-blur-md sm:px-7">
          {/* Logo */}
          <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2">
            <div className="flex h-24 w-24 items-center justify-center rounded-full bg-white p-2 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.7)] ring-1 ring-[#d4af37]/30 sm:h-28 sm:w-28 sm:p-3">
              <img
                src="/mainLogo.png"
                alt="Logo"
                className="h-16 w-16 object-contain transform scale-[2.0] sm:scale-[2.3]"
              />
            </div>
          </div>

          {/* Titles */}
          <div className="text-center">
            <p className="text-sm font-bold uppercase tracking-[0.3em] text-[#d4af37]">
              Kusoo dhawoow
            </p>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-white sm:text-3xl">
              Malcaamada Muscab
            </h1>
          </div>

          {/* Error */}
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="animate-shake mt-4 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-center text-xs font-bold text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            {/* Username */}
            <label className="block">
              <span className="mb-2 block text-xs font-bold uppercase tracking-[0.28em] text-[#d4af37]/80">
                Username Ama Email
              </span>
              <div className="group relative">
                <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/60">
                  <User size={20} />
                </div>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Geli Magaca macalinka ama email-ka"
                  autoComplete="username"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 py-4 pl-12 pr-4 text-base font-semibold text-white placeholder-white/40 outline-none transition
                             focus:border-[#d4af37]/60 focus:ring-4 focus:ring-[#d4af37]/15"
                  required
                />
              </div>
            </label>

            {/* Passphrase */}
            <label className="block">
              <span className="mb-2 block text-xs font-bold uppercase tracking-[0.28em] text-[#d4af37]/80">
                Passphrase
              </span>
              <div className="group relative">
                <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/60">
                  <Lock size={20} />
                </div>
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Geli Fure-sireedka"
                  autoComplete="current-password"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 py-4 pl-12 pr-12 text-base font-semibold text-white placeholder-white/40 outline-none transition
                             focus:border-[#d4af37]/60 focus:ring-4 focus:ring-[#d4af37]/15"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide passphrase" : "Show passphrase"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-xl p-2 text-white/50 transition hover:text-white focus:outline-none focus:ring-4 focus:ring-[#d4af37]/20"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>

            {/* Submit */}
            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full rounded-2xl bg-[#d4af37] px-6 py-4 text-base font-black text-black transition
                ${
                  canSubmit
                    ? "cursor-pointer hover:brightness-105 focus:ring-4 focus:ring-[#d4af37]/30"
                    : "cursor-not-allowed opacity-60"
                }`}
            >
              {isSubmitting ? "Sug..." : "Login"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Login;
