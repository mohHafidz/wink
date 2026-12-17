import React, { useState, useEffect, useRef } from 'react';
import {
  Sun,
  Zap,
  Monitor,
  Settings2,
  Check,
  RotateCw,
  Download,
  Search,
  Minus,
  X,
  Volume2,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getVersion } from '@tauri-apps/api/app';
import { emit } from '@tauri-apps/api/event';
import { check, Update } from '@tauri-apps/plugin-updater';
import { AppSettings, DEFAULT_SETTINGS, ThemeMode } from '../types';
import { getStoredSettings, fetchStoredSettings, saveStoredSettings } from '../settingsStore';
import { WinkGlyph } from './WinkGlyph';
import { WaveCanvas } from './WaveCanvas';

type SettingsTab = 'tampilan' | 'perilaku' | 'audio' | 'sistem';

interface NavTabDef {
  id: SettingsTab;
  label: string;
  keywords: string;
  icon: React.FC<{ className?: string }>;
}

const SETTINGS_TABS: NavTabDef[] = [
  {
    id: 'tampilan',
    label: 'Tampilan',
    keywords: 'tema gelap terang sistem animasi spring offset jarak notch',
    icon: Sun,
  },
  {
    id: 'perilaku',
    label: 'Perilaku & Pintasan',
    keywords: 'stealth fullscreen split screen edge wake media lagu color picker shortcut eyedropper hotkey',
    icon: Zap,
  },
  {
    id: 'audio',
    label: 'Audio & Layar',
    keywords: 'volume hud durasi slider monitor multi-monitor layar eksternal kursor fixed auto',
    icon: Monitor,
  },
  {
    id: 'sistem',
    label: 'Sistem & Pembaruan',
    keywords: 'update pembaruan versi github startup windows boot login reset default',
    icon: Settings2,
  },
];

const SHORTCUT_PRESETS = ['Ctrl+Shift+C', 'Alt+C', 'Ctrl+Alt+C', 'Ctrl+Shift+X'] as const;

const ANIM_OPTIONS: { value: AppSettings['animDuration']; label: string }[] = [
  { value: '450ms', label: 'Cepat' },
  { value: '580ms', label: 'Seimbang' },
  { value: '750ms', label: 'Halus' },
];

// --- Reusable High-Craft Primitives ---

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-[0.96]"
    style={{ background: checked ? 'var(--w-accent)' : 'var(--w-toggle-off)' }}
  >
    <span
      className="inline-block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform duration-150"
      style={{ transform: checked ? 'translateX(18px)' : 'translateX(2px)' }}
    />
  </button>
);

interface SettingGroupProps {
  label: string;
  children: React.ReactNode;
}

const SettingGroup: React.FC<SettingGroupProps> = ({ label, children }) => (
  <div className="space-y-2">
    <div className="text-xs font-medium" style={{ color: 'var(--w-text-secondary)' }}>
      {label}
    </div>
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: 'var(--w-surface)', border: '1px solid var(--w-border)' }}
    >
      {children}
    </div>
  </div>
);

const RowDivider: React.FC = () => (
  <div className="mx-4 h-[1px]" style={{ background: 'var(--w-divider)' }} />
);

interface SettingRowProps {
  title: string;
  description: string;
  control: React.ReactNode;
}

const SettingRow: React.FC<SettingRowProps> = ({ title, description, control }) => (
  <div className="px-4 py-2.5 flex items-center justify-between gap-4">
    <div className="min-w-0">
      <div className="text-[13px] font-medium" style={{ color: 'var(--w-text)' }}>
        {title}
      </div>
      <div className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
        {description}
      </div>
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

interface SettingsProps {
  onClose?: () => void;
}

export const SettingsWindow: React.FC<SettingsProps> = ({ onClose }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('tampilan');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [settings, setSettings] = useState<AppSettings>(() => getStoredSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [isSavedNotice, setIsSavedNotice] = useState<boolean>(false);
  const savedTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Interactive preview states
  const [isWinking, setIsWinking] = useState<boolean>(false);
  const [isNotchExpanded, setIsNotchExpanded] = useState<boolean>(false);
  const notchDemoTimerRef = useRef<number | null>(null);
  const [isHudPreviewVisible, setIsHudPreviewVisible] = useState<boolean>(false);
  const hudPreviewTimerRef = useRef<number | null>(null);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  // Hotkey recorder state
  const [isRecordingShortcut, setIsRecordingShortcut] = useState<boolean>(false);
  const [recordedKeys, setRecordedKeys] = useState<string[]>([]);

  // Updater state
  const [appVersion, setAppVersion] = useState<string>('1.4.1');
  const [isCheckingUpdate, setIsCheckingUpdate] = useState<boolean>(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<{ version: string; body: string } | null>(null);
  const availableUpdateRef = useRef<Update | null>(null);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    percent: number;
    currentMb: number;
    totalMb: number;
  }>({ percent: 0, currentMb: 0, totalMb: 0 });

  // Live clock for miniature notch preview
  const [currentTime, setCurrentTime] = useState<string>(() => {
    const now = new Date();
    return `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
  });

  const resolvedTheme: ThemeMode =
    settings.themeMode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : settings.themeMode;
  const isDarkWindow = resolvedTheme === 'dark';

  // --- Effects ---

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(
        `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`
      );
    };
    const clockInterval = window.setInterval(updateClock, 15000);
    return () => clearInterval(clockInterval);
  }, []);

  useEffect(() => {
    const winkInterval = window.setInterval(() => {
      setIsWinking(true);
      window.setTimeout(() => setIsWinking(false), 700);
    }, 7000);
    return () => clearInterval(winkInterval);
  }, []);

  useEffect(() => {
    getVersion()
      .then((ver) => {
        if (ver) setAppVersion(ver);
      })
      .catch(() => {});

    fetchStoredSettings().then((fresh) => {
      setSettings(fresh);
    });

    const handleStorage = () => {
      setSettings(getStoredSettings());
    };
    window.addEventListener('storage', handleStorage);

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handlePref = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mediaQuery.addEventListener('change', handlePref);

    return () => {
      window.removeEventListener('storage', handleStorage);
      mediaQuery.removeEventListener('change', handlePref);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (notchDemoTimerRef.current) clearTimeout(notchDemoTimerRef.current);
      if (hudPreviewTimerRef.current) clearTimeout(hudPreviewTimerRef.current);
      if (availableUpdateRef.current) {
        availableUpdateRef.current.close().catch(() => {});
        availableUpdateRef.current = null;
      }
    };
  }, []);

  const handleClose = async () => {
    try {
      const win = getCurrentWindow();
      await win.hide();
    } catch {
      if (onClose) onClose();
    }
  };

  const handleMinimize = async () => {
    try {
      const win = getCurrentWindow();
      await win.minimize();
    } catch {
      // Ignore outside Tauri
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f')) {
        if (!isRecordingShortcut) {
          e.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
        return;
      }
      if (e.key === 'Escape' && !isRecordingShortcut) {
        if (searchQuery) {
          setSearchQuery('');
        } else {
          handleClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRecordingShortcut, searchQuery]);

  // Hotkey Recorder Effect
  useEffect(() => {
    if (!isRecordingShortcut) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setIsRecordingShortcut(false);
        setRecordedKeys([]);
        return;
      }

      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      if (e.metaKey) parts.push('Win');

      const rawKey = e.key.toUpperCase();
      if (!['CONTROL', 'SHIFT', 'ALT', 'META'].includes(rawKey)) {
        let cleanKey = rawKey;
        if (e.code.startsWith('Key')) cleanKey = e.code.replace('Key', '');
        else if (e.code.startsWith('Digit')) cleanKey = e.code.replace('Digit', '');
        else if (rawKey === ' ') cleanKey = 'Space';

        if (parts.length === 0 && !cleanKey.startsWith('F')) {
          parts.push('Ctrl');
        }

        parts.push(cleanKey);
        updateSetting('colorPickerShortcut', parts.join('+'));
        setIsRecordingShortcut(false);
        setRecordedKeys([]);
      } else {
        setRecordedKeys(parts);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      if (e.metaKey) parts.push('Win');
      setRecordedKeys(parts);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [isRecordingShortcut]);

  // --- Handlers ---

  const showSavedFlash = () => {
    setIsSavedNotice(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setIsSavedNotice(false), 1200);
  };

  const updateSetting = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => {
      const updated = { ...prev, [key]: value };
      saveStoredSettings(updated);
      return updated;
    });
    showSavedFlash();
  };

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    const q = val.trim().toLowerCase();
    if (q) {
      const match = SETTINGS_TABS.find(
        (t) => t.label.toLowerCase().includes(q) || t.keywords.includes(q)
      );
      if (match && match.id !== activeTab) {
        setActiveTab(match.id);
      }
    }
  };

  const triggerNotchDemo = () => {
    if (notchDemoTimerRef.current) clearTimeout(notchDemoTimerRef.current);
    setIsNotchExpanded((prev) => {
      const next = !prev;
      if (next) {
        notchDemoTimerRef.current = window.setTimeout(() => {
          setIsNotchExpanded(false);
        }, 1800);
      }
      return next;
    });
  };

  const triggerHudPreview = () => {
    if (hudPreviewTimerRef.current) clearTimeout(hudPreviewTimerRef.current);
    setIsHudPreviewVisible(true);
    hudPreviewTimerRef.current = window.setTimeout(() => {
      setIsHudPreviewVisible(false);
    }, settings.volumeDuration);
  };

  const handleCheckUpdate = async () => {
    if (isCheckingUpdate || isInstallingUpdate) return;
    setIsCheckingUpdate(true);
    setUpdateError(null);
    setUpdateStatus('Memeriksa rilis terbaru di GitHub...');
    try {
      const update = await check();
      if (availableUpdateRef.current && availableUpdateRef.current !== update) {
        await availableUpdateRef.current.close().catch(() => {});
        availableUpdateRef.current = null;
      }

      if (update) {
        const version = update.version;
        const body = update.body || 'Pembaruan resmi Wink';
        availableUpdateRef.current = update;
        setAvailableUpdate({ version, body });
        setUpdateStatus(`Pembaruan v${version} tersedia dan siap dipasang.`);
        emit('wink-trigger-update-alert', {
          version,
          body,
          silentBadgeOnly: true,
        });
      } else {
        setAvailableUpdate(null);
        setUpdateStatus(`Aplikasi Anda sudah menggunakan versi terbaru (v${appVersion}).`);
      }
    } catch (err) {
      setAvailableUpdate(null);
      setUpdateStatus(null);
      const detail = err instanceof Error ? err.message : String(err);
      setUpdateError(`Gagal memeriksa pembaruan: ${detail}`);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleInstallUpdateFromSettings = async () => {
    if (isInstallingUpdate) return;
    setUpdateError(null);
    setIsInstallingUpdate(true);
    setDownloadProgress({ percent: 0, currentMb: 0, totalMb: 0 });
    setUpdateStatus('Mengunduh dan memverifikasi paket pembaruan...');

    try {
      let targetUpdate = availableUpdateRef.current;
      if (!targetUpdate) {
        targetUpdate = await check();
        availableUpdateRef.current = targetUpdate;
      }
      if (!targetUpdate) {
        setUpdateError('Pembaruan tidak lagi tersedia di server.');
        setIsInstallingUpdate(false);
        return;
      }

      let downloaded = 0;
      let total = 0;
      await targetUpdate.downloadAndInstall(
        (event) => {
          if (event.event === 'Started') {
            total = event.data.contentLength || 0;
          } else if (event.event === 'Progress') {
            downloaded += event.data.chunkLength;
            const pct = total > 0 ? Math.min(99, Math.round((downloaded / total) * 100)) : 50;
            setDownloadProgress({
              percent: pct,
              currentMb: parseFloat((downloaded / (1024 * 1024)).toFixed(1)),
              totalMb: parseFloat((total / (1024 * 1024)).toFixed(1)),
            });
          } else if (event.event === 'Finished') {
            setDownloadProgress((prev) => ({ ...prev, percent: 100 }));
            setUpdateStatus('Verifikasi selesai. Meluncurkan installer & memulai ulang Wink...');
          }
        },
        { restartAfterInstall: true }
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setUpdateError(`Gagal mengunduh/memasang pembaruan: ${detail}`);
      setUpdateStatus(null);
      setIsInstallingUpdate(false);
    }
  };

  const handleResetDefaults = () => {
    const defaults = { ...DEFAULT_SETTINGS };
    setSettings(defaults);
    saveStoredSettings(defaults);
    setConfirmReset(false);
    showSavedFlash();
  };

  const shortcutKeys = (settings.colorPickerShortcut || 'Ctrl+Shift+C').split('+');

  return (
    <div
      className={`${
        isDarkWindow ? 'wink-settings-dark' : 'wink-settings-light'
      } w-screen h-screen flex flex-col select-none overflow-hidden transition-colors duration-150`}
      style={{
        background: 'var(--w-bg)',
        color: 'var(--w-text)',
        border: '1px solid var(--w-border-strong)',
      }}
    >
      {/* CUSTOM NATIVE-CRAFT TITLEBAR (38px, draggable) */}
      <header
        data-tauri-drag-region
        className="h-[38px] shrink-0 px-3.5 flex items-center justify-between"
        style={{ background: 'var(--w-sidebar)', borderBottom: '1px solid var(--w-border)' }}
      >
        <div data-tauri-drag-region className="flex items-center gap-2.5 pointer-events-none">
          <WinkGlyph width={26} height={11} color={isDarkWindow ? '#f4f5f7' : '#111318'} />
          <span className="text-xs font-semibold tracking-tight" style={{ color: 'var(--w-text)' }}>
            Pengaturan Wink
          </span>
          <span className="text-xs font-mono tnum" style={{ color: 'var(--w-text-tertiary)' }}>
            v{appVersion}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Saved Confirmation Pill */}
          <div
            aria-live="polite"
            className={`pointer-events-none transition-opacity duration-150 flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium ${
              isSavedNotice ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background: 'rgba(52, 211, 153, 0.12)',
              color: 'var(--w-ok)',
              border: '1px solid rgba(52, 211, 153, 0.25)',
            }}
          >
            <Check className="w-3 h-3" />
            <span>Tersimpan</span>
          </div>

          {/* Window Controls */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handleMinimize}
              title="Perkecil"
              aria-label="Perkecil jendela"
              className="w-7 h-6 rounded flex items-center justify-center transition-colors duration-150 cursor-pointer hover:bg-black/10 dark:hover:bg-white/10"
              style={{ color: 'var(--w-text-secondary)' }}
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              title="Tutup (Esc)"
              aria-label="Tutup jendela pengaturan"
              className="w-7 h-6 rounded flex items-center justify-center transition-colors duration-150 cursor-pointer hover:bg-red-500/20 hover:text-red-400"
              style={{ color: 'var(--w-text-secondary)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN SPLIT WORKSPACE */}
      <div className="flex flex-1 min-h-0">
        {/* LEFT SIDEBAR (204px) */}
        <aside
          className="w-[204px] shrink-0 p-2.5 flex flex-col justify-between"
          style={{ background: 'var(--w-sidebar)', borderRight: '1px solid var(--w-border)' }}
        >
          <div className="space-y-3">
            {/* Quick Search */}
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--w-text-tertiary)' }}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Cari pengaturan..."
                aria-label="Cari pengaturan"
                className="w-full h-8 pl-8 pr-2.5 rounded-lg text-xs outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-blue-500"
                style={{
                  background: 'var(--w-surface)',
                  border: '1px solid var(--w-border)',
                  color: 'var(--w-text)',
                }}
              />
            </div>

            {/* 4 Focused Categories */}
            <nav className="space-y-0.5" aria-label="Kategori Pengaturan">
              {SETTINGS_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const q = searchQuery.trim().toLowerCase();
                const isSearchMatch =
                  Boolean(q) && (tab.label.toLowerCase().includes(q) || tab.keywords.includes(q));
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setConfirmReset(false);
                      setIsRecordingShortcut(false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition-all duration-150 cursor-pointer active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    style={{
                      background: isActive ? 'var(--w-surface)' : 'transparent',
                      color: isActive ? 'var(--w-text)' : 'var(--w-text-secondary)',
                      fontWeight: isActive ? 600 : 500,
                      boxShadow: isActive
                        ? '0 1px 2px rgba(0,0,0,0.14), inset 0 0 0 1px var(--w-border)'
                        : 'none',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex shrink-0"
                        style={{ color: isActive ? 'var(--w-accent)' : 'var(--w-text-tertiary)' }}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="truncate">{tab.label}</span>
                    </span>
                    {tab.id === 'sistem' && availableUpdate ? (
                      <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                    ) : isSearchMatch ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Sidebar Footer */}
          <div
            className="pt-2.5 px-2 flex items-center justify-between text-xs"
            style={{ borderTop: '1px solid var(--w-divider)', color: 'var(--w-text-tertiary)' }}
          >
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--w-ok)' }} />
              <span>Notch Aktif</span>
            </div>
            <kbd
              className="font-mono px-1.5 py-0.5 rounded text-[11px]"
              style={{
                background: 'var(--w-surface)',
                border: '1px solid var(--w-border)',
                color: 'var(--w-text-secondary)',
              }}
            >
              Esc
            </kbd>
          </div>
        </aside>

        {/* RIGHT CONTENT PANE */}
        <main className="flex-1 overflow-y-auto wink-scroll px-6 py-5">
          {/* ============================================================== */}
          {/* TAB 1: TAMPILAN                                                */}
          {/* ============================================================== */}
          {activeTab === 'tampilan' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--w-text)' }}>
                  Tampilan
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                  Sesuaikan permukaan kapsul, kurva animasi, dan jarak terhadap tepi atas layar.
                </p>
              </div>

              {/* LIVE INTERACTIVE NOTCH STAGE (Clean, no footer bar) */}
              <div
                className="rounded-xl overflow-hidden"
                style={{ background: 'var(--w-stage-bg)', border: '1px solid var(--w-border)' }}
              >
                <div className="h-[96px] relative wink-stage-grid flex justify-center items-start overflow-hidden">
                  <div
                    className="absolute top-0 inset-x-0 h-[1px]"
                    style={{ background: 'var(--w-border-strong)' }}
                  />
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={triggerNotchDemo}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        triggerNotchDemo();
                      }
                    }}
                    title="Klik kapsul untuk menguji animasi"
                    className="flex items-center justify-between px-3 overflow-hidden cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    style={{
                      marginTop: `${settings.verticalOffset}px`,
                      width: `${isNotchExpanded ? 264 : 204}px`,
                      height: `${isNotchExpanded ? 54 : 34}px`,
                      borderRadius: settings.verticalOffset === 0 ? '0 0 18px 18px' : '18px',
                      background: isDarkWindow ? '#0e1013' : '#ffffff',
                      color: isDarkWindow ? '#ffffff' : '#1c1f26',
                      border: `1px solid ${
                        isDarkWindow ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)'
                      }`,
                      boxShadow: '0 10px 28px rgba(0,0,0,0.38)',
                      transition: `all ${settings.animDuration} cubic-bezier(0.16, 1, 0.3, 1)`,
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isNotchExpanded ? (
                        <>
                          <div
                            className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold text-white"
                            style={{ background: 'linear-gradient(135deg, #5B7FE0, #3E9E72)' }}
                          >
                            M
                          </div>
                          <div className="min-w-0 leading-tight">
                            <div className="text-[11px] font-semibold truncate">Midnight City</div>
                            <div className="text-[10px] opacity-60 truncate">M83 · Sedang Diputar</div>
                          </div>
                        </>
                      ) : (
                        <>
                          <WinkGlyph
                            width={22}
                            height={10}
                            color={isDarkWindow ? '#ffffff' : '#1c1f26'}
                            isWinking={isWinking}
                          />
                          <span className="text-xs font-semibold font-mono tnum">{currentTime}</span>
                        </>
                      )}
                    </div>
                    <WaveCanvas
                      width={isNotchExpanded ? 48 : 52}
                      height={18}
                      isPlaying={true}
                      theme={resolvedTheme}
                    />
                  </div>
                </div>
              </div>

              {/* THEME VISUAL SWATCHES */}
              <div className="space-y-2">
                <div className="text-xs font-medium" style={{ color: 'var(--w-text-secondary)' }}>
                  Tema Antarmuka
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'dark',
                        title: 'Gelap',
                        desc: 'Obsidian',
                        bg: '#111214',
                        bar: '#181a1f',
                        glyphColor: '#ffffff',
                      },
                      {
                        id: 'light',
                        title: 'Terang',
                        desc: 'Alabaster',
                        bg: '#eef1f6',
                        bar: '#ffffff',
                        glyphColor: '#1c1f26',
                      },
                      {
                        id: 'system',
                        title: 'Sistem',
                        desc: 'Auto Windows',
                        bg: 'linear-gradient(135deg, #111214 50%, #eef1f6 50%)',
                        bar: '#181a1f',
                        glyphColor: '#ffffff',
                      },
                    ] as const
                  ).map((t) => {
                    const selected = settings.themeMode === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updateSetting('themeMode', t.id)}
                        className="p-2.5 rounded-xl text-left transition-all duration-150 cursor-pointer active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        style={{
                          background: 'var(--w-surface)',
                          border: `1.5px solid ${selected ? 'var(--w-accent)' : 'var(--w-border)'}`,
                        }}
                      >
                        <div
                          className="h-11 rounded-lg mb-2 flex items-start justify-center pt-1.5 overflow-hidden"
                          style={{ background: t.bg, border: '1px solid var(--w-border)' }}
                        >
                          <div
                            className="px-2 h-4 rounded-full flex items-center justify-center gap-1.5"
                            style={{
                              background: t.bar,
                              boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                              border: '1px solid rgba(128,128,128,0.2)',
                            }}
                          >
                            <WinkGlyph width={14} height={6} color={t.glyphColor} />
                            <span
                              className="w-4 h-[2px] rounded-full"
                              style={{
                                background: 'linear-gradient(90deg, #A8C4FF, #A0DFBD, #FDE2A7)',
                              }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-xs font-semibold" style={{ color: 'var(--w-text)' }}>
                              {t.title}
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--w-text-tertiary)' }}>
                              {t.desc}
                            </div>
                          </div>
                          <span
                            className="w-3.5 h-3.5 rounded-full flex items-center justify-center"
                            style={{
                              border: `1.5px solid ${
                                selected ? 'var(--w-accent)' : 'var(--w-border-strong)'
                              }`,
                              background: selected ? 'var(--w-accent)' : 'transparent',
                            }}
                          >
                            {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* GROUPED MOTION & POSITION */}
              <SettingGroup label="Gerakan & Posisi">
                <SettingRow
                  title="Kelenturan Animasi"
                  description="Kecepatan transisi buka-tutup kapsul"
                  control={
                    <div
                      className="inline-flex p-0.5 rounded-lg"
                      style={{ background: 'var(--w-pill-bg)', border: '1px solid var(--w-border)' }}
                    >
                      {ANIM_OPTIONS.map((opt) => {
                        const active = settings.animDuration === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => updateSetting('animDuration', opt.value)}
                            className="px-2.5 py-1 rounded-md text-xs font-medium transition-all duration-150 cursor-pointer"
                            style={{
                              background: active ? 'var(--w-pill-active)' : 'transparent',
                              color: active ? 'var(--w-text)' : 'var(--w-text-secondary)',
                              boxShadow: active ? '0 1px 2px rgba(0,0,0,0.16)' : 'none',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  }
                />
                <RowDivider />
                <SettingRow
                  title="Jarak Vertikal Desktop"
                  description="0 px menempel langsung di tepi atas layar"
                  control={
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={20}
                        value={settings.verticalOffset}
                        onChange={(e) => updateSetting('verticalOffset', Number(e.target.value))}
                        aria-label="Jarak Vertikal Desktop"
                        className="wink-range w-28"
                      />
                      <span
                        className="text-xs font-mono font-semibold tnum w-10 text-right"
                        style={{ color: 'var(--w-text)' }}
                      >
                        {settings.verticalOffset} px
                      </span>
                    </div>
                  }
                />
              </SettingGroup>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: PERILAKU & PINTASAN                                     */}
          {/* ============================================================== */}
          {activeTab === 'perilaku' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--w-text)' }}>
                  Perilaku &amp; Pintasan
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                  Atur respons kapsul terhadap layar penuh, split screen, dan pintasan global.
                </p>
              </div>

              <SettingGroup label="Adaptasi Layar & Media">
                <SettingRow
                  title="Auto-Stealth di Layar Penuh & Split Screen"
                  description="Menyusut menjadi strip mikro saat aplikasi dimaksimalkan atau di-snap kiri/kanan."
                  control={
                    <ToggleSwitch
                      checked={settings.autoStealth}
                      onChange={(v) => updateSetting('autoStealth', v)}
                      ariaLabel="Auto-Stealth di Layar Penuh dan Split Screen"
                    />
                  }
                />
                <RowDivider />
                <SettingRow
                  title="Bangunkan dari Tepi Atas (Edge Wake)"
                  description="Arahkan kursor ke garis paling atas layar untuk memunculkan menu kontrol."
                  control={
                    <ToggleSwitch
                      checked={settings.edgeWake}
                      onChange={(v) => updateSetting('edgeWake', v)}
                      ariaLabel="Bangunkan dari Tepi Atas"
                    />
                  }
                />
                <RowDivider />
                <SettingRow
                  title="Ganti Lagu Tenang (In-Place)"
                  description="Perbarui judul lagu tanpa memunculkan banner toast saat berpindah trek."
                  control={
                    <ToggleSwitch
                      checked={settings.inPlaceTrack}
                      onChange={(v) => updateSetting('inPlaceTrack', v)}
                      ariaLabel="Ganti Lagu Tenang"
                    />
                  }
                />
              </SettingGroup>

              <SettingGroup label="Color Picker (Eyedropper)">
                <SettingRow
                  title="Aktifkan Pintasan Global"
                  description="Ambil warna piksel dari mana saja di layar langsung ke palet Wink."
                  control={
                    <ToggleSwitch
                      checked={settings.colorPickerShortcutEnabled}
                      onChange={(v) => updateSetting('colorPickerShortcutEnabled', v)}
                      ariaLabel="Aktifkan Pintasan Color Picker"
                    />
                  }
                />

                {settings.colorPickerShortcutEnabled && (
                  <>
                    <RowDivider />
                    <div className="px-4 py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium" style={{ color: 'var(--w-text)' }}>
                          Kombinasi Tombol
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                          {isRecordingShortcut
                            ? 'Tekan kombinasi tombol di keyboard atau Esc untuk batal'
                            : 'Klik keycap untuk merekam pintasan baru'}
                        </div>
                      </div>

                      {!isRecordingShortcut ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIsRecordingShortcut(true);
                            setRecordedKeys([]);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all duration-150 cursor-pointer active:scale-[0.97] shrink-0"
                          style={{
                            background: 'var(--w-bg)',
                            border: '1px solid var(--w-border-strong)',
                          }}
                          title="Klik untuk merekam kombinasi tombol baru"
                        >
                          {shortcutKeys.map((k, i) => (
                            <React.Fragment key={`${k}-${i}`}>
                              <kbd
                                className="px-2 py-0.5 rounded text-xs font-mono font-semibold"
                                style={{
                                  background: 'var(--w-keycap-bg)',
                                  color: 'var(--w-text)',
                                  border: '1px solid var(--w-border)',
                                  boxShadow: 'var(--w-keycap-shadow)',
                                }}
                              >
                                {k}
                              </kbd>
                              {i < shortcutKeys.length - 1 && (
                                <span className="text-xs" style={{ color: 'var(--w-text-tertiary)' }}>
                                  +
                                </span>
                              )}
                            </React.Fragment>
                          ))}
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 shrink-0">
                          <div
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg"
                            style={{
                              background: 'rgba(59, 130, 246, 0.14)',
                              border: '1px solid var(--w-accent)',
                            }}
                          >
                            {recordedKeys.map((k, i) => (
                              <React.Fragment key={`${k}-${i}`}>
                                <kbd
                                  className="px-1.5 py-0.5 rounded text-xs font-mono font-semibold"
                                  style={{ background: 'var(--w-accent)', color: '#ffffff' }}
                                >
                                  {k}
                                </kbd>
                                <span className="text-xs" style={{ color: 'var(--w-accent)' }}>
                                  +
                                </span>
                              </React.Fragment>
                            ))}
                            <span
                              className="text-xs font-mono font-medium"
                              style={{ color: 'var(--w-accent)' }}
                            >
                              {recordedKeys.length > 0 ? 'Tombol...' : 'Merekam...'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setIsRecordingShortcut(false);
                              setRecordedKeys([]);
                            }}
                            className="px-2 py-1 rounded-md text-xs cursor-pointer"
                            style={{
                              background: 'var(--w-pill-bg)',
                              color: 'var(--w-text-secondary)',
                            }}
                          >
                            Batal
                          </button>
                        </div>
                      )}
                    </div>

                    <RowDivider />
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-xs" style={{ color: 'var(--w-text-tertiary)' }}>
                        Preset Cepat
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {SHORTCUT_PRESETS.map((preset) => {
                          const active = settings.colorPickerShortcut === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                setIsRecordingShortcut(false);
                                setRecordedKeys([]);
                                updateSetting('colorPickerShortcut', preset);
                              }}
                              className="px-2 py-1 rounded-md text-xs font-mono transition-all duration-150 cursor-pointer"
                              style={{
                                background: active ? 'var(--w-accent)' : 'var(--w-pill-bg)',
                                color: active ? '#ffffff' : 'var(--w-text-secondary)',
                              }}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </SettingGroup>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: AUDIO & LAYAR                                           */}
          {/* ============================================================== */}
          {activeTab === 'audio' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--w-text)' }}>
                  Audio &amp; Layar
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                  Konfigurasi indikator volume dinamis dan penempatan pada setup multi-monitor.
                </p>
              </div>

              <SettingGroup label="Indikator Volume HUD">
                <SettingRow
                  title="Tampilkan Volume HUD di Wink"
                  description="Munculkan bar volume ramping saat tombol volume fisik ditekan."
                  control={
                    <ToggleSwitch
                      checked={settings.volumeHudEnabled}
                      onChange={(v) => updateSetting('volumeHudEnabled', v)}
                      ariaLabel="Tampilkan Volume HUD di Wink"
                    />
                  }
                />

                {settings.volumeHudEnabled && (
                  <>
                    <RowDivider />
                    <SettingRow
                      title="Durasi Tampil"
                      description="Waktu sebelum indikator menyusut kembali"
                      control={
                        <div className="flex items-center gap-3">
                          <input
                            type="range"
                            min={800}
                            max={3000}
                            step={100}
                            value={settings.volumeDuration}
                            onChange={(e) => updateSetting('volumeDuration', Number(e.target.value))}
                            aria-label="Durasi Tampil Volume HUD"
                            className="wink-range w-24"
                          />
                          <span
                            className="text-xs font-mono font-semibold tnum w-9 text-right"
                            style={{ color: 'var(--w-text)' }}
                          >
                            {(settings.volumeDuration / 1000).toFixed(1)}s
                          </span>
                          <button
                            type="button"
                            onClick={triggerHudPreview}
                            className="px-2.5 py-1 rounded-md text-xs font-medium transition-all duration-150 cursor-pointer active:scale-[0.97]"
                            style={{
                              background: 'var(--w-pill-bg)',
                              color: 'var(--w-text)',
                              border: '1px solid var(--w-border)',
                            }}
                          >
                            Uji HUD
                          </button>
                        </div>
                      }
                    />

                    {isHudPreviewVisible && (
                      <>
                        <RowDivider />
                        <div
                          className="px-4 py-3 flex justify-center"
                          style={{ background: 'var(--w-stage-bg)' }}
                        >
                          <div
                            className="w-[210px] h-[34px] rounded-full px-3 flex items-center gap-2.5"
                            style={{
                              background: isDarkWindow ? '#0e1013' : '#ffffff',
                              border: `1px solid ${
                                isDarkWindow ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)'
                              }`,
                              color: isDarkWindow ? '#f4f5f7' : '#111318',
                            }}
                          >
                            <Volume2
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: 'var(--w-accent)' }}
                            />
                            <div
                              className="flex-1 h-1.5 rounded-full overflow-hidden"
                              style={{ background: 'var(--w-pill-bg)' }}
                            >
                              <div
                                className="h-full w-[68%] rounded-full"
                                style={{ background: 'var(--w-accent)' }}
                              />
                            </div>
                            <span className="text-xs font-mono font-semibold tnum">68%</span>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </SettingGroup>

              {/* MULTI-MONITOR VISUAL PICKER */}
              <div className="space-y-2">
                <div className="text-xs font-medium" style={{ color: 'var(--w-text-secondary)' }}>
                  Penempatan Multi-Monitor
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: 'auto',
                        title: 'Ikuti Kursor (Auto)',
                        desc: 'Berpindah otomatis ke layar tempat kursor aktif.',
                      },
                      {
                        id: 'fixed',
                        title: 'Layar Utama (Fixed)',
                        desc: 'Selalu terkunci di monitor utama sistem.',
                      },
                    ] as const
                  ).map((m) => {
                    const selected = settings.monitorPlacement === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSetting('monitorPlacement', m.id)}
                        className="p-3.5 rounded-xl text-left transition-all duration-150 cursor-pointer active:scale-[0.985] space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        style={{
                          background: 'var(--w-surface)',
                          border: `1.5px solid ${selected ? 'var(--w-accent)' : 'var(--w-border)'}`,
                        }}
                      >
                        <div
                          className="h-16 rounded-lg flex items-center justify-center"
                          style={{
                            background: 'var(--w-stage-bg)',
                            border: '1px solid var(--w-divider)',
                          }}
                        >
                          {m.id === 'auto' ? (
                            <div className="flex items-end gap-2">
                              <div
                                className="w-16 h-11 rounded border flex flex-col items-center pt-1 opacity-55"
                                style={{
                                  borderColor: 'var(--w-border-strong)',
                                  background: 'var(--w-bg)',
                                }}
                              >
                                <div
                                  className="w-4 h-1 rounded-full"
                                  style={{ background: 'var(--w-text-tertiary)' }}
                                />
                              </div>
                              <div
                                className="w-20 h-12 rounded border-2 flex flex-col items-center justify-between py-1"
                                style={{
                                  borderColor: 'var(--w-accent)',
                                  background: 'var(--w-bg)',
                                }}
                              >
                                <div
                                  className="w-7 h-1.5 rounded-full"
                                  style={{ background: 'var(--w-accent)' }}
                                />
                                <span
                                  className="text-[10px] font-mono"
                                  style={{ color: 'var(--w-accent)' }}
                                >
                                  Aktif
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-end gap-2">
                              <div
                                className="w-20 h-12 rounded border-2 flex flex-col items-center justify-between py-1"
                                style={{
                                  borderColor: 'var(--w-accent)',
                                  background: 'var(--w-bg)',
                                }}
                              >
                                <div
                                  className="w-7 h-1.5 rounded-full"
                                  style={{ background: 'var(--w-accent)' }}
                                />
                                <span
                                  className="text-[10px] font-mono"
                                  style={{ color: 'var(--w-text-secondary)' }}
                                >
                                  Utama
                                </span>
                              </div>
                              <div
                                className="w-16 h-11 rounded border opacity-45"
                                style={{
                                  borderColor: 'var(--w-border-strong)',
                                  background: 'var(--w-bg)',
                                }}
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[13px] font-semibold" style={{ color: 'var(--w-text)' }}>
                              {m.title}
                            </div>
                            <div className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                              {m.desc}
                            </div>
                          </div>
                          <span
                            className="w-4 h-4 mt-0.5 rounded-full shrink-0 flex items-center justify-center"
                            style={{
                              border: `1.5px solid ${
                                selected ? 'var(--w-accent)' : 'var(--w-border-strong)'
                              }`,
                              background: selected ? 'var(--w-accent)' : 'transparent',
                            }}
                          >
                            {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4: SISTEM & PEMBARUAN                                      */}
          {/* ============================================================== */}
          {activeTab === 'sistem' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--w-text)' }}>
                  Sistem &amp; Pembaruan
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                  Kelola pembaruan rilis GitHub, startup Windows, dan pemulihan konfigurasi.
                </p>
              </div>

              {/* HERO UPDATE CARD */}
              <div
                className="rounded-xl p-4 space-y-3"
                style={{ background: 'var(--w-surface)', border: '1px solid var(--w-border)' }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        background: 'var(--w-stage-bg)',
                        border: '1px solid var(--w-border)',
                      }}
                    >
                      <WinkGlyph width={26} height={11} color={isDarkWindow ? '#f4f5f7' : '#111318'} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold font-mono tnum" style={{ color: 'var(--w-text)' }}>
                          Wink v{appVersion}
                        </span>
                        <span
                          className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                          style={{
                            background: 'rgba(52, 211, 153, 0.12)',
                            color: 'var(--w-ok)',
                            border: '1px solid rgba(52, 211, 153, 0.25)',
                          }}
                        >
                          Stabil
                        </span>
                      </div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--w-text-secondary)' }}>
                        Cek otomatis tiap 30 menit · Verifikasi Minisign SHA-256
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCheckUpdate}
                    disabled={isCheckingUpdate || isInstallingUpdate}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer active:scale-[0.97] disabled:opacity-50 shrink-0 flex items-center gap-1.5"
                    style={{
                      background: 'var(--w-pill-bg)',
                      color: 'var(--w-text)',
                      border: '1px solid var(--w-border-strong)',
                    }}
                  >
                    <RotateCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                    <span>{isCheckingUpdate ? 'Memeriksa...' : 'Periksa Pembaruan'}</span>
                  </button>
                </div>

                {availableUpdate && (
                  <div
                    className="p-3 rounded-lg space-y-2.5"
                    style={{
                      background: 'rgba(59, 130, 246, 0.10)',
                      border: '1px solid rgba(59, 130, 246, 0.28)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold" style={{ color: 'var(--w-text)' }}>
                          Wink v{availableUpdate.version} Tersedia
                        </div>
                        <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--w-text-secondary)' }}>
                          {availableUpdate.body}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleInstallUpdateFromSettings}
                        disabled={isInstallingUpdate}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition-colors duration-150 cursor-pointer shrink-0 active:scale-[0.97] disabled:opacity-60 flex items-center gap-1.5"
                      >
                        {isInstallingUpdate ? (
                          <RotateCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>{isInstallingUpdate ? 'Memasang...' : 'Unduh & Pasang'}</span>
                      </button>
                    </div>

                    {isInstallingUpdate && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono tnum">
                          <span style={{ color: 'var(--w-text)' }}>
                            {downloadProgress.percent >= 100
                              ? 'Menjalankan installer...'
                              : 'Mengunduh paket...'}
                          </span>
                          <span style={{ color: 'var(--w-accent)' }}>
                            {downloadProgress.percent}%
                            {downloadProgress.totalMb > 0
                              ? ` (${downloadProgress.currentMb} / ${downloadProgress.totalMb} MB)`
                              : ''}
                          </span>
                        </div>
                        <div
                          className="w-full h-1.5 rounded-full overflow-hidden"
                          style={{ background: 'var(--w-pill-bg)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-150"
                            style={{
                              width: `${downloadProgress.percent}%`,
                              background: 'var(--w-accent)',
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {updateStatus && !updateError && (
                  <div
                    className="text-xs font-mono p-2.5 rounded-lg"
                    style={{
                      background: 'var(--w-bg)',
                      border: '1px solid var(--w-border)',
                      color: 'var(--w-text-secondary)',
                    }}
                  >
                    {updateStatus}
                  </div>
                )}

                {updateError && (
                  <div
                    className="text-xs font-mono p-2.5 rounded-lg break-words"
                    style={{
                      background: 'var(--w-danger-bg)',
                      border: '1px solid var(--w-danger-border)',
                      color: 'var(--w-danger-text)',
                    }}
                  >
                    {updateError}
                  </div>
                )}
              </div>

              {/* STARTUP & MAINTENANCE GROUP */}
              <SettingGroup label="Startup & Pemeliharaan">
                <SettingRow
                  title="Jalankan saat Login Windows"
                  description="Wink otomatis aktif di latar belakang begitu komputer menyala."
                  control={
                    <ToggleSwitch
                      checked={settings.autoStart}
                      onChange={(v) => updateSetting('autoStart', v)}
                      ariaLabel="Jalankan saat Login Windows"
                    />
                  }
                />
                <RowDivider />
                <SettingRow
                  title="Kembalikan ke Default"
                  description="Atur ulang seluruh preferensi ke nilai bawaan pabrik."
                  control={
                    !confirmReset ? (
                      <button
                        type="button"
                        onClick={() => setConfirmReset(true)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer active:scale-[0.97]"
                        style={{
                          background: 'var(--w-danger-bg)',
                          color: 'var(--w-danger-text)',
                          border: '1px solid var(--w-danger-border)',
                        }}
                      >
                        Reset Default
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                          style={{
                            background: 'var(--w-pill-bg)',
                            color: 'var(--w-text-secondary)',
                          }}
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleResetDefaults}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-red-600 hover:bg-red-500 transition-colors duration-150 cursor-pointer active:scale-[0.97]"
                        >
                          Ya, Reset
                        </button>
                      </div>
                    )
                  }
                />
              </SettingGroup>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
