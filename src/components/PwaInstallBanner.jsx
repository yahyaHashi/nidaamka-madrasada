import React, { useEffect, useMemo, useState } from 'react';
import { Download, Share2, Smartphone, X } from 'lucide-react';

const isStandaloneMode = () => {
  if (typeof window === 'undefined') return false;

  const matchMediaStandalone = Boolean(
    typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches
  );
  const iosStandalone = Boolean(window.navigator && window.navigator.standalone);

  return matchMediaStandalone || iosStandalone;
};

const isMobileDevice = () => {
  if (typeof window === 'undefined') return false;
  const ua = String(window.navigator?.userAgent || '');
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
};

const isAndroid = () => {
  if (typeof window === 'undefined') return false;
  const ua = String(window.navigator?.userAgent || '');
  return /Android/i.test(ua);
};

const isIos = () => {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator;
  const ua = String(nav?.userAgent || '');
  const platform = String(nav?.platform || '');
  const isAppleMobile = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOs = platform === 'MacIntel' && Number(nav?.maxTouchPoints || 0) > 1;
  return isAppleMobile || isIpadOs;
};

const isIosSafari = () => {
  if (typeof window === 'undefined') return false;
  if (!isIos()) return false;
  const ua = String(window.navigator?.userAgent || '');
  const isSafariEngine = /Safari/i.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|DuckDuckGo|Instagram|FBAN|FBAV/i.test(
    ua
  );
  return isSafariEngine && !isOtherIosBrowser;
};

const DISMISS_STORAGE_PREFIX = 'pwa_install_banner_dismissed_v2';
const DISMISS_COOLDOWN_MS = 72 * 60 * 60 * 1000;

const readDismissedAt = (key) => {
  if (typeof window === 'undefined' || !key) return 0;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = Number(raw || 0);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
};

const writeDismissedAt = (key, timestamp) => {
  if (typeof window === 'undefined' || !key) return;
  try {
    window.localStorage.setItem(key, String(timestamp || Date.now()));
  } catch {
    // Ignore storage failures on private browsing/quota limits.
  }
};

const safeRemoveEventListener = (target, type, handler) => {
  if (!target) return;
  try {
    target.removeEventListener(type, handler);
  } catch {
    // Ignore older browsers that may throw.
  }
};

const safeAddEventListener = (target, type, handler, options) => {
  if (!target) return;
  try {
    target.addEventListener(type, handler, options);
  } catch {
    // Ignore older browsers that may throw.
  }
};

const PwaInstallBanner = ({ user }) => {
  const role = String(user?.role || '').trim().toLowerCase();
  const isEligibleRole = role === 'teacher' || role === 'admin';
  const dismissStorageKey = useMemo(() => {
    const userId = String(user?.id || user?.username || user?.email || 'anonymous').trim();
    return `${DISMISS_STORAGE_PREFIX}:${userId}`;
  }, [user?.email, user?.id, user?.username]);
  const [dismissed, setDismissed] = useState(() => {
    const dismissedAt = readDismissedAt(dismissStorageKey);
    if (!dismissedAt) return false;
    return Date.now() - dismissedAt < DISMISS_COOLDOWN_MS;
  });
  const [installed, setInstalled] = useState(() => isStandaloneMode());
  const [installable, setInstallable] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [iosInstallHint, setIosInstallHint] = useState(() => isIos());
  const [iosSafari, setIosSafari] = useState(() => isIosSafari());
  const [mobileHint, setMobileHint] = useState(() => isMobileDevice());
  const [showHelp, setShowHelp] = useState(false);

  // beforeinstallprompt is Chromium-only; keep as "any" so we don't add TS just for this.
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    const onBeforeInstallPrompt = (event) => {
      if (!event) return;
      // Stop Chrome from showing its own mini-infobar.
      if (typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      setDeferredPrompt(event);
      setInstallable(true);
    };

    const onAppInstalled = () => {
      setInstalled(true);
      setInstallable(false);
      setDeferredPrompt(null);
    };

    safeAddEventListener(window, 'beforeinstallprompt', onBeforeInstallPrompt);
    safeAddEventListener(window, 'appinstalled', onAppInstalled);

    const displayModeMedia =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;

    const onDisplayModeChange = (event) => {
      if (event?.matches) {
        setInstalled(true);
      }
    };

    if (displayModeMedia) {
      if (typeof displayModeMedia.addEventListener === 'function') {
        displayModeMedia.addEventListener('change', onDisplayModeChange);
      } else if (typeof displayModeMedia.addListener === 'function') {
        displayModeMedia.addListener(onDisplayModeChange);
      }
    }

    // One more check in case install happened outside this tab/session.
    setInstalled(isStandaloneMode());
    setIosInstallHint(isIos());
    setIosSafari(isIosSafari());
    setMobileHint(isMobileDevice());

    return () => {
      safeRemoveEventListener(window, 'beforeinstallprompt', onBeforeInstallPrompt);
      safeRemoveEventListener(window, 'appinstalled', onAppInstalled);
      if (displayModeMedia) {
        if (typeof displayModeMedia.removeEventListener === 'function') {
          displayModeMedia.removeEventListener('change', onDisplayModeChange);
        } else if (typeof displayModeMedia.removeListener === 'function') {
          displayModeMedia.removeListener(onDisplayModeChange);
        }
      }
    };
  }, []);

  useEffect(() => {
    const dismissedAt = readDismissedAt(dismissStorageKey);
    if (!dismissedAt) {
      setDismissed(false);
    } else {
      setDismissed(Date.now() - dismissedAt < DISMISS_COOLDOWN_MS);
    }
    setShowHelp(false);
  }, [dismissStorageKey]);

  const dismissBanner = () => {
    writeDismissedAt(dismissStorageKey, Date.now());
    setDismissed(true);
  };

  const shouldShow = useMemo(() => {
    if (!isEligibleRole) return false;
    if (!mobileHint) return false;
    if (dismissed) return false;
    if (installed) return false;
    const chromiumPrompt = installable && Boolean(deferredPrompt);
    const iosHint = iosInstallHint && !chromiumPrompt;
    // If the browser doesn't expose beforeinstallprompt (e.g., some Android browsers),
    // still show a "how to install" hint so mobile users can add to home screen.
    const androidMenuHint = !iosInstallHint && !chromiumPrompt;
    return chromiumPrompt || iosHint || androidMenuHint;
  }, [
    deferredPrompt,
    dismissed,
    installable,
    installed,
    iosInstallHint,
    isEligibleRole,
    mobileHint,
  ]);

  const handleInstall = async () => {
    if (!deferredPrompt || isInstalling) return;
    setIsInstalling(true);

    try {
      if (typeof deferredPrompt.prompt === 'function') {
        deferredPrompt.prompt();
      }

      const choice = await deferredPrompt.userChoice;
      const outcome = String(choice?.outcome || '').toLowerCase();

      if (outcome === 'accepted') {
        dismissBanner();
        setInstalled(true);
      } else {
        // Keep the banner hidden for now if the user dismisses.
        dismissBanner();
      }
    } catch {
      // If the prompt fails (rare), keep the UX quiet.
      dismissBanner();
    } finally {
      setIsInstalling(false);
      setInstallable(false);
      setDeferredPrompt(null);
    }
  };

  if (!shouldShow) return null;

  const showChromiumInstall = installable && Boolean(deferredPrompt);
  const hintLine = showChromiumInstall
    ? 'Soo deji si uu offline ugu shaqeeyo (standalone mode).'
    : iosInstallHint
      ? iosSafari
        ? "iPhone/iPad: Share kadibna dooro 'Add to Home Screen'."
        : 'iPhone: marka hore ku fur Safari, kadibna Share > Add to Home Screen.'
      : isAndroid()
        ? "Android: Chrome menu (3-dots) kadibna dooro 'Install app' ama 'Add to Home screen'."
        : "Browser menu kadibna dooro 'Add to Home Screen'.";

  return (
    <>
      {showHelp && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-[1.75rem] border border-[#d4af37]/30 bg-[#052e16] p-6 text-white shadow-2xl">
            <div className="text-sm font-black tracking-tight text-[#d4af37]">
              Download App
            </div>
            <div className="mt-2 space-y-2 text-xs font-semibold text-green-100/85">
              <div>Android (Chrome): Menu (3-dots) kadibna dooro “Install app” ama “Add to Home screen”.</div>
              <div>iPhone/iPad (Safari): Share kadibna dooro “Add to Home Screen”.</div>
              <div>Haddii aad ku jirto browser-ka app kale (Telegram/Facebook), fur link-ka Chrome/Safari.</div>
            </div>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-2xl bg-[#d4af37] px-4 text-xs font-black uppercase tracking-widest text-[#052e16] transition hover:bg-[#c5a028]"
            >
              Close
            </button>
          </div>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-[70] px-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        <div className="mx-auto flex w-full max-w-3xl items-start justify-between gap-3 rounded-2xl border border-[#d4af37]/30 bg-[#052e16]/95 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-black tracking-tight text-[#d4af37]">
              {iosInstallHint ? <Smartphone size={15} /> : <Download size={15} />}
              <span>{iosInstallHint ? 'Ku dar Home Screen' : 'Download App'}</span>
            </div>
            <div
              className={`mt-1 text-[11px] font-semibold text-green-100/85 ${
                iosInstallHint ? 'whitespace-normal leading-relaxed pr-1' : 'truncate'
              }`}
            >
              {hintLine}
            </div>
            {iosInstallHint && !showChromiumInstall && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.08em]">
                <span className="inline-flex items-center gap-1 rounded-full border border-[#d4af37]/30 bg-white/5 px-2.5 py-1 text-[#d4af37]">
                  <Share2 size={11} />
                  Share
                </span>
                <span className="rounded-full border border-[#d4af37]/30 bg-white/5 px-2.5 py-1 text-[#d4af37]">
                  Add to Home Screen
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={dismissBanner}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/80 transition hover:bg-white/10 hover:text-white"
              aria-label="Dismiss install"
            >
              <X size={18} />
            </button>

            {showChromiumInstall ? (
              <button
                type="button"
                onClick={handleInstall}
                disabled={isInstalling}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#d4af37] px-4 text-xs font-black uppercase tracking-widest text-[#052e16] transition hover:bg-[#c5a028] disabled:cursor-not-allowed disabled:opacity-70"
              >
                <Download size={16} />
                {isInstalling ? 'Installing...' : 'Install'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowHelp(true)}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-[#d4af37]/30 bg-white/5 px-4 text-xs font-black uppercase tracking-widest text-[#d4af37] transition hover:bg-white/10"
              >
                {iosInstallHint ? 'iPhone Steps' : 'Steps'}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default PwaInstallBanner;
