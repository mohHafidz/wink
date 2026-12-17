import { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderDown,
  Clipboard,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  X,
  ExternalLink,
  Trash2,
  Check,
  Volume2,
  VolumeX,
  Download,
  RotateCw,
  GripVertical,
  Headphones,
  Tv,
  Pipette,
  Plus,
  Palette,
  Settings,
} from 'lucide-react';
import { check, Update } from '@tauri-apps/plugin-updater';
import { startDrag } from '@crabnebula/tauri-plugin-drag';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { LifecycleState, Track, ShelfFile, ClipboardEntry, ThemeMode, MediaTrackInfo, AppSettings } from '../types';
import { getStoredSettings, fetchStoredSettings, SETTINGS_EVENT } from '../settingsStore';
import { WaveCanvas } from './WaveCanvas';
import { WinkGlyph } from './WinkGlyph';

// 32x32 Cyan-bordered document preview icon for OS drag operations
const SHELF_DRAG_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAtUlEQVR4nGNgGOmAEZ+kxd4f/6ll0QlnDqx2MdLaYkIOYcGn+HW21UdqWSw69Rg/NnEmXL6npuXI5qGHLhPDAAOmUQcwDDBgIaTgzvWzNyi1REXTWGPQhgDToI8CFTzBNyxCgGko5IINpBqqomkcMGRCgGko5IKAYR0CTIM+CkSnHntDSM3rbCuRIRsCTIM+Cl5TELxDIgSYBp0DTkA7Drja8eQCmHkkdUxEqeyIQdk3ZBhoAAD1dzDjQnz5ogAAAABJRU5ErkJggg==';

const DEFAULT_PLAYLIST: Track[] = [
  {
    title: 'Midnight City',
    artist: 'M83',
    album: "Hurry Up, We're Dreaming",
    duration: 243,
    cover: 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=200&q=80',
    accent: '#A8C4FF', // Soft Periwinkle
  },
  {
    title: 'Starboy',
    artist: 'The Weeknd, Daft Punk',
    album: 'Starboy',
    duration: 230,
    cover: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=200&q=80',
    accent: '#FFBDBD', // Soft Blossom Coral
  },
  {
    title: 'Resonance',
    artist: 'HOME',
    album: 'Odyssey',
    duration: 212,
    cover: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=200&q=80',
    accent: '#A0DFBD', // Soft Mint Sage
  },
];

const INITIAL_CLIPBOARD: ClipboardEntry[] = [
  { id: 'c1', item_type: 'URL', content: 'https://developer.apple.com/design/human-interface-guidelines', time: 'Baru saja' },
  { id: 'c2', item_type: 'CODE', content: 'cubic-bezier(0.16, 1, 0.28, 1)', time: '3m lalu' },
  { id: 'c3', item_type: 'COLOR', content: '#A8C4FF', time: '8m lalu' },
  { id: 'c4', item_type: 'TEXT', content: 'git commit -m "feat: fluid spring physics"', time: '18m lalu' },
];

const CAROUSEL_STATES: LifecycleState[] = ['hover-media', 'pinned-shelf', 'pinned-clip', 'pinned-palette'];
const SHOW_MEDIA_AUDIO_SWITCHER = false;

export interface AudioDevice {
  id: string;
  name: string;
  shortName: string;
  type: 'headphone' | 'speaker' | 'display';
  isDefault?: boolean;
}

const DEFAULT_AUDIO_DEVICES: AudioDevice[] = [
  { id: 'dev-headphone', name: 'HyperX Cloud II Wireless', shortName: 'HyperX Cloud II', type: 'headphone' },
  { id: 'dev-speaker', name: 'Realtek High Definition Audio', shortName: 'Speakers', type: 'speaker' },
  { id: 'dev-display', name: 'LG 27UP850 4K (NVIDIA HD)', shortName: 'LG Display', type: 'display' },
];

function getSectorPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startAngleDeg: number,
  endAngleDeg: number
): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const startRad = toRad(startAngleDeg);
  const endRad = toRad(endAngleDeg);

  const x1 = cx + rOuter * Math.cos(startRad);
  const y1 = cy + rOuter * Math.sin(startRad);
  const x2 = cx + rOuter * Math.cos(endRad);
  const y2 = cy + rOuter * Math.sin(endRad);

  const x3 = cx + rInner * Math.cos(endRad);
  const y3 = cy + rInner * Math.sin(endRad);
  const x4 = cx + rInner * Math.cos(startRad);
  const y4 = cy + rInner * Math.sin(startRad);

  const largeArcFlag = endAngleDeg - startAngleDeg > 180 ? 1 : 0;

  return `M ${x1} ${y1} A ${rOuter} ${rOuter} 0 ${largeArcFlag} 1 ${x2} ${y2} L ${x3} ${y3} A ${rInner} ${rInner} 0 ${largeArcFlag} 0 ${x4} ${y4} Z`;
}

export interface PaletteColor {
  hex: string;
  name: string;
  tailwind: string;
}

export const DEFAULT_PALETTE: PaletteColor[] = [
  { hex: '#2DD4BF', name: 'Teal Mint', tailwind: 'teal-400' },
  { hex: '#38BDF8', name: 'Sky Cyan', tailwind: 'sky-400' },
  { hex: '#818CF8', name: 'Soft Indigo', tailwind: 'indigo-400' },
  { hex: '#C084FC', name: 'Purple Neon', tailwind: 'purple-400' },
  { hex: '#F43F5E', name: 'Rose Coral', tailwind: 'rose-500' },
  { hex: '#FB923C', name: 'Warm Orange', tailwind: 'orange-400' },
  { hex: '#FACC15', name: 'Sun Amber', tailwind: 'amber-400' },
  { hex: '#4ADE80', name: 'Emerald', tailwind: 'emerald-400' },
];

export const DynamicIsland: React.FC = () => {
  const [state, setState] = useState<LifecycleState>('pure-idle');
  const [settings, setSettings] = useState<AppSettings>(() => getStoredSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    return window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : true;
  });

  const isDark = settings.themeMode === 'system'
    ? systemPrefersDark
    : settings.themeMode === 'dark';
  const theme: ThemeMode = isDark ? 'dark' : 'light';

  const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  const [playlist] = useState<Track[]>(DEFAULT_PLAYLIST);
  const [trackIdx, setTrackIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(() => !isTauriEnv);
  const [progress, setProgress] = useState(134);
  const [shelfFiles, setShelfFiles] = useState<ShelfFile[]>([]);
  const [clipboard, setClipboard] = useState<ClipboardEntry[]>(INITIAL_CLIPBOARD);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState('11:18');
  const [isGsmtcActive, setIsGsmtcActive] = useState(false);
  const [liveTrack, setLiveTrack] = useState<Track | null>(() => !isTauriEnv ? DEFAULT_PLAYLIST[0] : null);
  const [audioDevices, setAudioDevices] = useState<AudioDevice[]>(DEFAULT_AUDIO_DEVICES);
  const [activeDeviceId, setActiveDeviceId] = useState<string>('dev-headphone');
  const [isRadialDialOpen, setIsRadialDialOpen] = useState(false);
  const [hoveredRadialSector, setHoveredRadialSector] = useState<string | null>(null);
  const [audioFeedbackNotice, setAudioFeedbackNotice] = useState<string | null>(null);

  const refreshAudioDevices = async () => {
    if (!isTauriEnv || !SHOW_MEDIA_AUDIO_SWITCHER) return;
    try {
      const devices = await invoke<AudioDevice[]>('get_audio_devices');
      if (devices && devices.length > 0) {
        setAudioDevices(devices);
        const defaultDev = devices.find((d) => d.isDefault) || devices[0];
        if (defaultDev) {
          setActiveDeviceId(defaultDev.id);
        }
      }
    } catch (err) {
      console.error('Failed to fetch audio devices:', err);
    }
  };

  useEffect(() => {
    if (!SHOW_MEDIA_AUDIO_SWITCHER) return;
    refreshAudioDevices();
  }, []);

  useEffect(() => {
    if (SHOW_MEDIA_AUDIO_SWITCHER && isRadialDialOpen) {
      refreshAudioDevices();
    }
  }, [isRadialDialOpen]);
  const [palette, setPalette] = useState<PaletteColor[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('wink_palette');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch (e) {
        console.error(e);
      }
    }
    return [];
  });
  const [activePaletteIdx, setActivePaletteIdx] = useState(0);
  const [isPaletteHovered, setIsPaletteHovered] = useState(false);
  const [copiedPaletteHex, setCopiedPaletteHex] = useState<string | null>(null);
  const [isColorPicking, setIsColorPicking] = useState(false);
  const [pickerPreviewHex, setPickerPreviewHex] = useState<string | null>(null);

  // Synchronize satellite palette ribbon bounding box with Rust backend for seamless hover hit-testing
  useEffect(() => {
    if (!isTauriEnv) return;
    if (palette.length > 0 && (state === 'pure-idle' || state === 'ambient-active')) {
      const canvasWidth = window.innerWidth || 760;
      const cw = state === 'ambient-active' ? 204 : 130;
      const sx = Math.round(canvasWidth / 2 + cw / 2 + 8);
      const sy = settings.verticalOffset;
      const sw = isPaletteHovered ? Math.max(76, palette.length * 26 + 48) : 34;
      const sh = 34;
      invoke('update_satellite_bounds', { bounds: [sx, sy, sw, sh] }).catch(() => {});
    } else {
      invoke('update_satellite_bounds', { bounds: null }).catch(() => {});
    }
  }, [palette.length, state, isPaletteHovered, settings.verticalOffset, isTauriEnv]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('wink_palette', JSON.stringify(palette));
      } catch (e) {
        console.error(e);
      }
    }
  }, [palette]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isForegroundMax, setIsForegroundMax] = useState(false);
  const [isGameFullscreen, setIsGameFullscreen] = useState(false);
  const isForegroundMaxRef = useRef<boolean>(false);
  const isGameFullscreenRef = useRef<boolean>(false);
  const [isStealthPeeking, setIsStealthPeeking] = useState(false);
  const [currentVolume, setCurrentVolume] = useState<number>(64);
  const [previousNonVolumeState, setPreviousNonVolumeState] = useState<LifecycleState>('pure-idle');
  const previousNonVolumeStateRef = useRef<LifecycleState>('pure-idle');
  const [isVolumeFading, setIsVolumeFading] = useState(false);
  const isCapsuleHoveredRef = useRef(false);

  const toastTimeoutRef = useRef<number | null>(null);
  const hoverDebounceRef = useRef<number | null>(null);
  const leaveTimeoutRef = useRef<number | null>(null);
  const stealthRestoreRef = useRef<number | null>(null);
  const stealthPulseTimeoutRef = useRef<number | null>(null);
  const volumeTimeoutRef = useRef<number | null>(null);
  const lastGsmtcTitleRef = useRef<string>('');
  const lastPlayingRef = useRef<boolean | null>(null);
  const isSkipActionRef = useRef<boolean>(false);
  const stoppedSinceRef = useRef<number>(Date.now()); // Waktu sejak media berhenti (idle/paused)

  // Auto-Updater State
  const [updateObj, setUpdateObj] = useState<Update | null>(null);
  const updateObjRef = useRef<Update | null>(null);
  const updateStageRef = useRef<'idle' | 'downloading' | 'ready' | 'installing'>('idle');
  const lastNotifiedVersionRef = useRef<string | null>(null);
  const isCheckingUpdateRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const [updateMeta, setUpdateMeta] = useState<{ version: string; body?: string } | null>(null);
  const [hasPendingUpdate, setHasPendingUpdate] = useState<boolean>(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{ percent: number; currentMb: number; totalMb: number }>({
    percent: 0,
    currentMb: 0,
    totalMb: 0,
  });
  const updateToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    // Self-healing guard: jangan pernah membiarkan mode ambient-active (dengan wave) tetap menyala saat media sudah berhenti
    if (!isPlaying) {
      setState((curr) =>
        curr === 'ambient-active'
          ? (isForegroundMaxRef.current || isGameFullscreenRef.current ? 'stealth-micro' : 'pure-idle')
          : curr
      );
    }
  }, [isPlaying]);

  useEffect(() => {
    isForegroundMaxRef.current = isForegroundMax;
    isGameFullscreenRef.current = isGameFullscreen;
  }, [isForegroundMax, isGameFullscreen]);

  const setActiveUpdate = (nextUpdate: Update | null) => {
    if (updateObjRef.current && updateObjRef.current !== nextUpdate) {
      updateObjRef.current.close().catch(() => {});
    }
    updateObjRef.current = nextUpdate;
    setUpdateObj(nextUpdate);
  };

  const activeDevice =
    audioDevices.find((d) => d.id === activeDeviceId) || audioDevices[0] || DEFAULT_AUDIO_DEVICES[0];
  const renderDeviceIcon = (type: AudioDevice['type'] | string, className = 'w-3.5 h-3.5') => {
    switch (type) {
      case 'headphone':
        return <Headphones className={className} />;
      case 'display':
        return <Tv className={className} />;
      case 'speaker':
      default:
        return <Volume2 className={className} />;
    }
  };

  // Playful periodic winking animation for living Dynamic Island
  const [isWinking, setIsWinking] = useState(false);
  useEffect(() => {
    const winkInterval = setInterval(() => {
      setIsWinking(true);
      setTimeout(() => setIsWinking(false), 700);
    }, 14000);
    return () => clearInterval(winkInterval);
  }, []);

  // Listen for realtime cross-window Settings updates from SettingsWindow
  useEffect(() => {
    let unlistenFn: (() => void) | null = null;

    if (isTauriEnv) {
      // Muat konfigurasi tersimpan dari disk backend Rust saat startup
      fetchStoredSettings().then((fresh) => {
        setSettings(fresh);
      });

      listen<AppSettings>(SETTINGS_EVENT, (event) => {
        if (event.payload) {
          setSettings(event.payload);
        }
      }).then((unlisten) => {
        unlistenFn = unlisten;
      }).catch(console.error);
    }

    const handleStorage = () => {
      setSettings(getStoredSettings());
    };
    window.addEventListener('storage', handleStorage);

    // Watch system dark theme preference
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handlePref = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mediaQuery.addEventListener('change', handlePref);

    return () => {
      if (unlistenFn) unlistenFn();
      window.removeEventListener('storage', handleStorage);
      mediaQuery.removeEventListener('change', handlePref);
    };
  }, []);

  // Auto-Updater: startup check, 30-min periodic check, reconnect check, & Settings sync
  useEffect(() => {
    if (!isTauriEnv) return;
    let isMounted = true;
    let unlistenSim: (() => void) | null = null;
    let onlineRetryTimer: number | null = null;

    const showUpdateToast = (meta: { version: string; body?: string }, autoDismiss = true) => {
      if (!isMounted) return;
      setUpdateMeta(meta);
      setUpdateError(null);
      setHasPendingUpdate(true);
      lastNotifiedVersionRef.current = meta.version;
      setState('update-alert');
      if (updateToastTimerRef.current) clearTimeout(updateToastTimerRef.current);
      if (autoDismiss) {
        updateToastTimerRef.current = window.setTimeout(() => {
          if (!isMounted) return;
          setState((prev) =>
            prev === 'update-alert'
              ? (isForegroundMaxRef.current || isGameFullscreenRef.current
                  ? 'stealth-micro'
                  : (isPlayingRef.current ? 'ambient-active' : 'pure-idle'))
              : prev
          );
        }, 6000);
      }
    };

    const fetchUpdateHandle = async (options?: {
      forceShowToast?: boolean;
      fallbackMeta?: { version?: string; body?: string };
    }) => {
      // Jangan pernah timpa atau tutup handle saat proses unduh/pasang sedang berjalan atau sudah siap
      if (updateStageRef.current !== 'idle' || isCheckingUpdateRef.current) {
        return;
      }
      isCheckingUpdateRef.current = true;
      try {
        const update = await check();
        if (!isMounted) {
          if (update) update.close().catch(() => {});
          return;
        }
        if (update) {
          const alreadyNotified = lastNotifiedVersionRef.current === update.version;
          setActiveUpdate(update);
          const meta = {
            version: update.version,
            body: update.body || options?.fallbackMeta?.body || 'Pembaruan versi terbaru Wink',
          };
          setUpdateMeta(meta);
          setHasPendingUpdate(true);

          if (options?.forceShowToast || !alreadyNotified) {
            showUpdateToast(meta);
          }
        } else if (options?.forceShowToast && options.fallbackMeta?.version && updateObjRef.current) {
          showUpdateToast({
            version: options.fallbackMeta.version,
            body: options.fallbackMeta.body || 'Pembaruan versi terbaru Wink',
          });
        }
      } catch {
        // Silent in offline/transient network environment; will retry on online event or next interval
      } finally {
        isCheckingUpdateRef.current = false;
      }
    };

    listen<{ version?: string; body?: string; silentBadgeOnly?: boolean }>('wink-trigger-update-alert', (event) => {
      if (updateStageRef.current !== 'idle') return;
      const forceToast = !event.payload?.silentBadgeOnly;
      if (updateObjRef.current && event.payload?.version === updateObjRef.current.version) {
        if (forceToast) {
          showUpdateToast({
            version: updateObjRef.current.version,
            body: updateObjRef.current.body || event.payload?.body || 'Pembaruan versi terbaru Wink',
          });
        } else {
          setHasPendingUpdate(true);
        }
      } else {
        fetchUpdateHandle({ forceShowToast: forceToast, fallbackMeta: event.payload });
      }
    }).then((un) => {
      if (isMounted) {
        unlistenSim = un;
      } else {
        un();
      }
    }).catch(() => {});

    // 1. Cek 5 detik setelah startup
    const startupTimer = window.setTimeout(() => {
      fetchUpdateHandle();
    }, 5000);

    // 2. Cek ulang 35 detik setelah startup jika laptop baru boot & Wi-Fi telat tersambung
    const bootRetryTimer = window.setTimeout(() => {
      if (!updateObjRef.current) {
        fetchUpdateHandle();
      }
    }, 35000);

    // 3. Cek berkala setiap 30 menit di background
    const periodicTimer = window.setInterval(() => {
      fetchUpdateHandle();
    }, 30 * 60 * 1000);

    // 4. Cek otomatis saat koneksi internet/Wi-Fi kembali online (habis sleep / baru connect)
    const handleOnline = () => {
      if (onlineRetryTimer) clearTimeout(onlineRetryTimer);
      onlineRetryTimer = window.setTimeout(() => {
        fetchUpdateHandle();
      }, 3000);
    };
    window.addEventListener('online', handleOnline);

    return () => {
      isMounted = false;
      clearTimeout(startupTimer);
      clearTimeout(bootRetryTimer);
      clearInterval(periodicTimer);
      if (onlineRetryTimer) clearTimeout(onlineRetryTimer);
      if (updateToastTimerRef.current) clearTimeout(updateToastTimerRef.current);
      window.removeEventListener('online', handleOnline);
      if (unlistenSim) unlistenSim();
      if (updateObjRef.current) {
        updateObjRef.current.close().catch(() => {});
        updateObjRef.current = null;
      }
    };
  }, []);

  const startDownload = async () => {
    if (updateStageRef.current === 'downloading' || updateStageRef.current === 'installing') return;
    if (updateToastTimerRef.current) clearTimeout(updateToastTimerRef.current);
    setUpdateError(null);
    setDownloadProgress({ percent: 0, currentMb: 0, totalMb: 0 });
    updateStageRef.current = 'downloading';
    setState('update-downloading');

    let activeUpdate = updateObjRef.current || updateObj;

    if (!activeUpdate && isTauriEnv) {
      // Fallback: ambil ulang handle Update asli dari server jika belum tersedia
      try {
        const fresh = await check();
        if (fresh) {
          setActiveUpdate(fresh);
          activeUpdate = fresh;
        }
      } catch (err) {
        console.error('Re-check update before download failed:', err);
      }
    }

    if (!activeUpdate) {
      updateStageRef.current = 'idle';
      if (isTauriEnv) {
        setUpdateError('Gagal mengambil data rilis dari GitHub.');
        setHasPendingUpdate(true);
        setState('update-alert');
        return;
      }

      // Hanya untuk preview non-Tauri (browser dev mode)
      let p = 15;
      const interval = setInterval(() => {
        p += 12;
        if (p >= 100) {
          p = 100;
          clearInterval(interval);
          setDownloadProgress({ percent: 100, currentMb: 24.8, totalMb: 24.8 });
          updateStageRef.current = 'ready';
          setTimeout(() => setState('update-ready'), 350);
        } else {
          setDownloadProgress({
            percent: p,
            currentMb: parseFloat(((p / 100) * 24.8).toFixed(1)),
            totalMb: 24.8,
          });
        }
      }, 160);
      return;
    }

    try {
      let downloaded = 0;
      let total = 0;
      await activeUpdate.download((event) => {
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
          // Hanya perbarui UI ke 100%; tunggu Promise download() selesai agar this.downloadedBytes terisi penuh!
          setDownloadProgress((prev) => ({ ...prev, percent: 100 }));
        }
      });
      // Aman masuk update-ready: downloadedBytes kini 100% tersimpan di resource table Rust
      updateStageRef.current = 'ready';
      setState('update-ready');
    } catch (e) {
      console.error('Download update error:', e);
      updateStageRef.current = 'idle';
      const msg = e instanceof Error ? e.message : String(e);
      setUpdateError(`Unduhan gagal: ${msg.slice(0, 60)}`);
      setHasPendingUpdate(true);
      setState('update-alert');
    }
  };

  const applyUpdateAndRestart = async () => {
    if (updateStageRef.current === 'installing') return;
    const activeUpdate = updateObjRef.current || updateObj;
    if (activeUpdate) {
      updateStageRef.current = 'installing';
      setIsInstallingUpdate(true);
      try {
        await activeUpdate.install({ restartAfterInstall: true });
      } catch (err) {
        console.error('Install error:', err);
        updateStageRef.current = 'idle';
        setIsInstallingUpdate(false);
        const msg = err instanceof Error ? err.message : String(err);
        setUpdateError(`Gagal memasang: ${msg.slice(0, 60)}`);
        setHasPendingUpdate(true);
        setState('update-alert');
      }
    } else if (!isTauriEnv) {
      // Simulation (browser preview only): reset back to ambient
      updateStageRef.current = 'idle';
      setState(isPlayingRef.current ? 'ambient-active' : 'pure-idle');
      setHasPendingUpdate(false);
    } else {
      updateStageRef.current = 'idle';
      setUpdateError('Berkas installer tidak ditemukan. Coba unduh ulang.');
      setState('update-alert');
    }
  };

  const dismissUpdateToast = () => {
    if (updateToastTimerRef.current) clearTimeout(updateToastTimerRef.current);
    setHasPendingUpdate(true);
    setState(isPlayingRef.current ? 'ambient-active' : 'pure-idle');
  };

  const openPendingUpdateAlert = () => {
    if (hoverDebounceRef.current) clearTimeout(hoverDebounceRef.current);
    if (leaveTimeoutRef.current) clearTimeout(leaveTimeoutRef.current);
    if (updateToastTimerRef.current) clearTimeout(updateToastTimerRef.current);
    setState('update-alert');
  };

  // Sync monitor mode whenever settings change
  useEffect(() => {
    if (isTauriEnv) {
      invoke('set_monitor_mode', { mode: settings.monitorPlacement }).catch(console.error);
    }
  }, [settings.monitorPlacement]);

  // Sync animation duration to root CSS variable for global spring physics
  useEffect(() => {
    document.documentElement.style.setProperty('--anim-duration', settings.animDuration);
  }, [settings.animDuration]);

  // Sync current capsule physical bounding box to Rust backend for pixel-perfect Win32 hit-testing.
  // This lets clicks pass 100% through to Spotify/tabs outside the capsule without resizing the OS window!
  useEffect(() => {
    let w = 192;
    let h = 34;
    let top = settings.verticalOffset;

    if (isColorPicking) {
      w = 380;
      h = 36;
      top = settings.verticalOffset;
    } else {
      switch (state) {
        case 'stealth-micro':
          // Hitbox pad (56x8px) di level hit-test OS agar kursor mudah menyentuh micro-pill
          w = isStealthPeeking ? 76 : 56;
          h = isStealthPeeking ? 16 : 8;
          top = 0;
          break;
        case 'pure-idle':
          w = 130;
          h = 34;
          top = settings.verticalOffset;
          break;
        case 'ambient-active':
          w = 204;
          h = 34;
          top = settings.verticalOffset;
          break;
        case 'update-alert':
          w = 375;
          h = 48;
          top = settings.verticalOffset;
          break;
        case 'update-downloading':
          w = 330;
          h = 44;
          top = settings.verticalOffset;
          break;
        case 'update-ready':
          w = 340;
          h = 48;
          top = settings.verticalOffset;
          break;
        case 'transient-toast':
          w = 340;
          h = 46;
          top = settings.verticalOffset;
          break;
        case 'hover-media':
        case 'pinned-shelf':
        case 'pinned-clip':
        case 'pinned-palette':
          w = 464;
          h = 194;
          top = 0;
          break;
        case 'volume-hud':
          w = 210;
          h = 36;
          top = previousNonVolumeState === 'stealth-micro' ? 0 : settings.verticalOffset;
          break;
      }
    }

    // Dynamically center relative to actual window canvas width
    const canvasWidth = window.innerWidth || 760;
    const left = Math.round((canvasWidth - w) / 2);
    if (isTauriEnv) {
      try {
        invoke('update_capsule_bounds', { x: left, y: top, width: w, height: h });
      } catch {
        // Fallback
      }
    }
  }, [state, isColorPicking, isStealthPeeking, previousNonVolumeState, settings.verticalOffset, isTauriEnv]);

  const currentTrack = liveTrack || playlist[trackIdx];

  // System clock ticker
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Poll Windows GSMTC (Global System Media Transport Controls)
  useEffect(() => {
    if (!isTauriEnv) return;
    let isMounted = true;

    const handleNoActiveMedia = () => {
      setIsGsmtcActive(false);
      setIsPlaying(false);
      if (lastPlayingRef.current === true) {
        stoppedSinceRef.current = Date.now();
      }
      lastPlayingRef.current = false;
      setState((curr) =>
        curr === 'ambient-active'
          ? (isForegroundMaxRef.current || isGameFullscreenRef.current ? 'stealth-micro' : 'pure-idle')
          : curr
      );
    };

    const pollMedia = async () => {
      try {
        const info = await invoke<MediaTrackInfo | null>('get_media_info');
        if (!isMounted) return;

        if (info && info.title && info.title.trim() !== '') {
          setIsGsmtcActive(true);
          const wasPlaying = lastPlayingRef.current;
          const isNowPlaying = info.is_playing;
          const titleChanged = lastGsmtcTitleRef.current !== '' && lastGsmtcTitleRef.current !== info.title;
          const justStartedPlaying = wasPlaying === false && isNowPlaying;

          setIsPlaying(isNowPlaying);
          if (typeof info.position === 'number') setProgress(info.position);

          const trackObj: Track = {
            title: info.title,
            artist: info.artist || 'Unknown Artist',
            album: info.album || '',
            duration: info.duration > 0 ? info.duration : 240,
            cover: info.cover || DEFAULT_PLAYLIST[0].cover,
            accent: '#A8C4FF',
          };
          setLiveTrack(trackObj);

          // Cek durasi sejak media berhenti: jika berhenti > 4 detik lalu di-play kembali, baru tampilkan toast banner
          const wasStoppedLongEnough = Date.now() - stoppedSinceRef.current >= 4000;
          const shouldShowToastOnPlay = justStartedPlaying && wasStoppedLongEnough;

          // Pergantian lagu otomatis saat playlist berjalan tetap update judul in-place tanpa memicu toast banner
          if (titleChanged) {
            // Updated in-place
          }

          if (isNowPlaying) {
            stoppedSinceRef.current = 0; // Sedang berputar
          }

          if (isSkipActionRef.current) {
            // User explicitly pressed next/prev, suppress the toast banner
            isSkipActionRef.current = false;
          } else if (shouldShowToastOnPlay) {
            // Hanya munculkan Toast Banner jika lagu mulai diputar setelah lama berhenti!
            // Pergantian lagu (titleChanged) atau next/prev TIDAK memicu toast banner!
            if (stealthPulseTimeoutRef.current) clearTimeout(stealthPulseTimeoutRef.current);

            setState((curr) => {
              if (curr === 'stealth-micro') {
                // Di mode stealth, jangan membesar jadi banner toast!
                // Trigger micro-peek: sedikit melebar (76px) & meninggi (16px) dengan wave selama 2.5s lalu susut kembali ke 36x5px.
                setIsStealthPeeking(true);
                stealthPulseTimeoutRef.current = window.setTimeout(() => {
                  setIsStealthPeeking(false);
                }, 2500);
                return 'stealth-micro';
              }
              if (curr === 'ambient-active' || curr === 'pure-idle') {
                if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
                toastTimeoutRef.current = window.setTimeout(() => {
                  setState(
                    isForegroundMaxRef.current || isGameFullscreenRef.current
                      ? 'stealth-micro'
                      : (isPlayingRef.current ? 'ambient-active' : 'pure-idle')
                  );
                }, 2500);
                return 'transient-toast';
              }
              return curr;
            });
          } else if (isNowPlaying && wasPlaying === null) {
            // Sesi sudah memutar media saat startup
            setState((curr) =>
              curr === 'pure-idle'
                ? (isForegroundMaxRef.current || isGameFullscreenRef.current ? 'stealth-micro' : 'ambient-active')
                : curr
            );
          } else if (!isNowPlaying) {
            // Media dijeda/stop: catat waktu berhenti dan pastikan ambient-active selalu kembali ke pure-idle / stealth
            if (wasPlaying === true) {
              stoppedSinceRef.current = Date.now();
            }
            setState((curr) =>
              curr === 'ambient-active'
                ? (isForegroundMaxRef.current || isGameFullscreenRef.current ? 'stealth-micro' : 'pure-idle')
                : curr
            );
          }

          lastGsmtcTitleRef.current = info.title;
          lastPlayingRef.current = isNowPlaying;
        } else {
          handleNoActiveMedia();
        }
      } catch (err) {
        handleNoActiveMedia();
      }
    };

    let timeoutId: number | null = null;
    let isPolling = false;

    const runPoll = async () => {
      if (!isMounted) return;
      if (isPolling) return;
      isPolling = true;
      try {
        await pollMedia();
      } finally {
        isPolling = false;
        if (isMounted) {
          timeoutId = window.setTimeout(runPoll, 1000);
        }
      }
    };

    runPoll();
    return () => {
      isMounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  // Poll Windows Real-Time Clipboard History (Guarded Chained Queue)
  useEffect(() => {
    if (!isTauriEnv) return;
    let isMounted = true;
    let timeoutId: number | null = null;
    let isPolling = false;

    const pollClipboard = async () => {
      try {
        const hist = await invoke<ClipboardEntry[]>('clipboard_get_history');
        if (isMounted && hist && hist.length > 0) {
          setClipboard(hist);
        }
      } catch (err) {
        // Fallback gracefully
      }
    };

    const runPoll = async () => {
      if (!isMounted) return;
      if (isPolling) return;
      isPolling = true;
      try {
        await pollClipboard();
      } finally {
        isPolling = false;
        if (isMounted) {
          timeoutId = window.setTimeout(runPoll, 800);
        }
      }
    };

    runPoll();
    return () => {
      isMounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  // Poll Windows OS Master Volume Events (Physical keys / System slider) (Guarded Chained Queue)
  useEffect(() => {
    if (!isTauriEnv) return;
    let isMounted = true;
    let timeoutId: number | null = null;
    let isPolling = false;

    const checkVolume = async () => {
      try {
        const [vol, changed] = await invoke<[number, boolean]>('get_volume_status');
        if (!isMounted) return;

        setCurrentVolume(vol);

        if (changed && settings.volumeHudEnabled) {
          // Volume level has changed from physical keys or Windows slider!
          setIsVolumeFading(false);
          setState((curr) => {
            if (curr !== 'volume-hud') {
              previousNonVolumeStateRef.current = curr;
              setPreviousNonVolumeState(curr);
            }
            return 'volume-hud';
          });

          // Debounced auto-retreat with configurable duration & 160ms pre-fade
          if (volumeTimeoutRef.current) clearTimeout(volumeTimeoutRef.current);
          volumeTimeoutRef.current = window.setTimeout(() => {
            setIsVolumeFading(true);
            setTimeout(() => {
              setIsVolumeFading(false);
              setState((curr) => {
                if (curr === 'volume-hud') {
                  const target = previousNonVolumeStateRef.current;
                  // Validasi ulang state tujuan terhadap kondisi fullscreen & media terkini
                  if (target === 'stealth-micro' && !isForegroundMaxRef.current && !isGameFullscreenRef.current) {
                    return isPlayingRef.current ? 'ambient-active' : 'pure-idle';
                  }
                  if (target === 'ambient-active' && !isPlayingRef.current) {
                    return isForegroundMaxRef.current || isGameFullscreenRef.current ? 'stealth-micro' : 'pure-idle';
                  }
                  return target;
                }
                return curr;
              });
            }, 160);
          }, Math.max(800, settings.volumeDuration - 160));
        }
      } catch {
        // Fallback
      }
    };

    const runPoll = async () => {
      if (!isMounted) return;
      if (isPolling) return;
      isPolling = true;
      try {
        await checkVolume();
      } finally {
        isPolling = false;
        if (isMounted) {
          timeoutId = window.setTimeout(runPoll, 120);
        }
      }
    };

    runPoll();
    return () => {
      isMounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [settings.volumeHudEnabled, settings.volumeDuration]);

  // Poll Foreground Window Maximized status (Universal Win32 Detection) (Guarded Chained Queue)
  useEffect(() => {
    if (!isTauriEnv) return;
    let isMounted = true;
    let timeoutId: number | null = null;
    let isPolling = false;

    const checkMaximized = async () => {
      try {
        const [isMax, isGame] = await Promise.all([
          invoke<boolean>('is_foreground_maximized'),
          invoke<boolean>('is_game_fullscreen'),
        ]);
        if (!isMounted) return;
        setIsForegroundMax(isMax);
        setIsGameFullscreen(isGame);

        // Auto transition into stealth-micro when maximized/gaming and not interacted
        setState((curr) => {
          if (isGame) {
            // When playing 3D full-screen game, lock into stealth-micro immediately!
            return 'stealth-micro';
          }
          if (settings.autoStealth && isMax) {
            // When user is not hovering capsule or opened a drawer or seeing transient toast
            if (curr === 'pure-idle' || (curr === 'ambient-active' && !isCapsuleHoveredRef.current)) {
              return 'stealth-micro';
            }
          } else {
            // If window un-maximized OR autoStealth disabled, restore from stealth to idle/ambient
            if (curr === 'stealth-micro') {
              return isPlaying ? 'ambient-active' : 'pure-idle';
            }
          }
          return curr;
        });
      } catch {
        // Fallback gracefully
      }
    };

    const runPoll = async () => {
      if (!isMounted) return;
      if (isPolling) return;
      isPolling = true;
      try {
        await checkMaximized();
      } finally {
        isPolling = false;
        if (isMounted) {
          timeoutId = window.setTimeout(runPoll, 500);
        }
      }
    };

    runPoll();
    return () => {
      isMounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [isPlaying, settings.autoStealth]);

  // Global cursor listener for Edge-Proximity Wake Gesture
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      // Solusi 1: Jangan bangunkan / trigger edgeWake jika sedang bermain game fullscreen
      if (isGameFullscreen) return;

      // Jika kursor sedang berada di dalam kapsul Island, jangan pernah paksa menutup!
      if (isCapsuleHoveredRef.current) {
        if (stealthRestoreRef.current) clearTimeout(stealthRestoreRef.current);
        return;
      }

      const near = e.clientY <= 14; // Topmost screen edge gesture

      if (near && settings.edgeWake) {
        if (stealthRestoreRef.current) clearTimeout(stealthRestoreRef.current);
        setState((curr) => {
          if (curr === 'stealth-micro') {
            return 'hover-media';
          }
          return curr;
        });
      } else {
        // Hanya tutup jika kursor benar-benar keluar dan autoStealth aktif
        if (settings.autoStealth && isForegroundMax && !isCapsuleHoveredRef.current) {
          if (stealthRestoreRef.current) clearTimeout(stealthRestoreRef.current);
          stealthRestoreRef.current = window.setTimeout(() => {
            if (!isCapsuleHoveredRef.current) {
              setState((curr) => {
                if (curr === 'pure-idle' || curr === 'ambient-active' || curr === 'hover-media') {
                  return 'stealth-micro';
                }
                return curr;
              });
            }
          }, 350); // HIG 350ms graceful retreat
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      if (stealthRestoreRef.current) clearTimeout(stealthRestoreRef.current);
    };
  }, [isForegroundMax, isGameFullscreen, isPlaying, settings.edgeWake, settings.autoStealth]);

  // Tauri native Window Drag & Drop Event Listener
  useEffect(() => {
    if (!isTauriEnv) return;
    let unlisten: (() => void) | undefined;

    try {
      getCurrentWebview()
        .onDragDropEvent(async (event) => {
          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            setIsDragOver(true);
            setState('pinned-shelf');
          } else if (event.payload.type === 'leave') {
            setIsDragOver(false);
          } else if (event.payload.type === 'drop') {
            setIsDragOver(false);
            const droppedPaths = event.payload.paths;
            if (droppedPaths && droppedPaths.length > 0) {
              for (const path of droppedPaths) {
                try {
                  const fileInfo = await invoke<ShelfFile>('shelf_inspect_file', { path });
                  setShelfFiles((prev) => {
                    if (prev.some((f) => f.path === path)) return prev;
                    return [fileInfo, ...prev];
                  });
                } catch (e) {
                  console.error('Failed to inspect dropped file:', e);
                }
              }
            }
          }
        })
        .then((fn) => {
          unlisten = fn;
        })
        .catch((e) => {
          console.warn('onDragDropEvent not available in browser mode:', e);
        });
    } catch (e) {
      console.warn('Webview not available:', e);
    }

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Local fallback progress ticker when GSMTC is not actively playing
  useEffect(() => {
    if (!isPlaying || isGsmtcActive) return;
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= currentTrack.duration) {
          setTrackIdx((idx) => (idx + 1) % playlist.length);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isPlaying, isGsmtcActive, currentTrack.duration, playlist.length]);

  // Escape key listener to dismiss pinned drawers or radial switcher, plus Arrow navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        if (isTauriEnv) {
          invoke('open_settings_window');
        }
        return;
      }
      if (e.key === 'Escape') {
        if (isRadialDialOpen) {
          setIsRadialDialOpen(false);
          return;
        }
        if (state === 'pinned-shelf' || state === 'pinned-clip' || state === 'pinned-palette' || state === 'hover-media') {
          setState(isPlaying ? 'ambient-active' : 'pure-idle');
        }
      }
      if (!isRadialDialOpen) {
        if (e.key === 'ArrowRight') {
          if (state === 'hover-media') setState('pinned-shelf');
          else if (state === 'pinned-shelf') setState('pinned-clip');
          else if (state === 'pinned-clip') setState('pinned-palette');
        } else if (e.key === 'ArrowLeft') {
          if (state === 'pinned-palette') setState('pinned-clip');
          else if (state === 'pinned-clip') setState('pinned-shelf');
          else if (state === 'pinned-shelf') setState('hover-media');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state, isPlaying, isRadialDialOpen]);

  const formatSeconds = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  const getInkAccent = (hex: string) => {
    if (theme === 'dark') return hex;
    const map: Record<string, string> = {
      '#A8C4FF': '#3F5FC4',
      '#A0DFBD': '#23784F',
      '#FDE2A7': '#9A6410',
      '#FFBDBD': '#B83E3E',
    };
    return map[hex.toUpperCase()] || '#1c1f26';
  };

  // --- Hover interaction handlers with 80ms intent guard & 380ms leave buffer ---
  const handleMouseEnter = () => {
    // Solusi 1: Jika sedang dalam game fullscreen, abaikan total event mouse hover
    if (isGameFullscreen) return;

    isCapsuleHoveredRef.current = true;
    if (leaveTimeoutRef.current) {
      clearTimeout(leaveTimeoutRef.current);
      leaveTimeoutRef.current = null;
    }
    if (stealthRestoreRef.current) clearTimeout(stealthRestoreRef.current);
    if (stealthPulseTimeoutRef.current) clearTimeout(stealthPulseTimeoutRef.current);
    setIsStealthPeeking(false);

    if (state === 'ambient-active' || state === 'pure-idle' || state === 'stealth-micro') {
      if (hoverDebounceRef.current) clearTimeout(hoverDebounceRef.current);
      hoverDebounceRef.current = window.setTimeout(() => {
        // Direct to hover-media: Natural HIG progression from Micro-Pulse directly to actionable controls
        setState('hover-media');
      }, 80);
    }
  };

  const handleMouseLeave = () => {
    isCapsuleHoveredRef.current = false;
    if (hoverDebounceRef.current) clearTimeout(hoverDebounceRef.current);
    if (leaveTimeoutRef.current) clearTimeout(leaveTimeoutRef.current);

    // 380ms grace period so moving near edge or clicking slider/dots won't accidentally collapse island
    leaveTimeoutRef.current = window.setTimeout(() => {
      if (isCapsuleHoveredRef.current) return;
      setIsRadialDialOpen(false);
      setHoveredRadialSector(null);
      if (state === 'hover-media') {
        if (isForegroundMax) {
          setState('stealth-micro');
        } else {
          setState(isPlaying ? 'ambient-active' : 'pure-idle');
        }
      }
    }, 380);
  };

  // --- Media Controls with Windows GSMTC Bridge ---
  const handleSkipNext = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    isSkipActionRef.current = settings.inPlaceTrack;
    if (isGsmtcActive) {
      try {
        await invoke('media_skip_next');
      } catch (err) {
        console.error(err);
      }
    } else {
      setTrackIdx((prev) => (prev + 1) % playlist.length);
      setProgress(0);
      setIsPlaying(true);
      if (!settings.inPlaceTrack && state !== 'hover-media') {
        setState('transient-toast');
        if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = window.setTimeout(() => setState('ambient-active'), 2000);
      }
    }
  };

  const handleSkipPrev = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    isSkipActionRef.current = settings.inPlaceTrack;
    if (isGsmtcActive) {
      try {
        await invoke('media_skip_previous');
      } catch (err) {
        console.error(err);
      }
    } else {
      if (progress > 4) {
        setProgress(0);
      } else {
        setTrackIdx((prev) => (prev - 1 + playlist.length) % playlist.length);
        setProgress(0);
      }
      setIsPlaying(true);
      if (!settings.inPlaceTrack && state !== 'hover-media') {
        setState('transient-toast');
        if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = window.setTimeout(() => setState('ambient-active'), 2000);
      }
    }
  };

  const handleTogglePlay = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextPlaying = !isPlaying;
    setIsPlaying(nextPlaying);

    if (isGsmtcActive) {
      try {
        await invoke('media_toggle_play_pause');
      } catch (err) {
        console.error(err);
      }
    }

    // Jika sedang di drawer (shelf/clipboard/palette), biarkan drawer tetap terbuka
    if (state === 'pinned-shelf' || state === 'pinned-clip' || state === 'pinned-palette') {
      return;
    }

    if (nextPlaying) {
      if (state === 'hover-media') {
        // Jika sedang di hover action menu, jangan pernah munculkan toast banner!
        // Biarkan tetap di hover action menu dengan ikon berubah jadi Pause & wave bergerak
        return;
      }

      if (state === 'stealth-micro') {
        // Trigger micro-peek: sedikit melebar & meninggi selama 2.5s lalu susut kembali ke 36x5px
        setIsStealthPeeking(true);
        if (stealthPulseTimeoutRef.current) clearTimeout(stealthPulseTimeoutRef.current);
        stealthPulseTimeoutRef.current = window.setTimeout(() => {
          setIsStealthPeeking(false);
        }, 2500);
        return;
      }

      // Cek apakah media sudah berhenti lama (>4s) sebelum di-play manual dari luar
      const wasStoppedLongEnough = Date.now() - stoppedSinceRef.current >= 4000;
      if (wasStoppedLongEnough) {
        setState('transient-toast');
        if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = window.setTimeout(() => {
          setState(
            isForegroundMaxRef.current || isGameFullscreenRef.current
              ? 'stealth-micro'
              : (isPlayingRef.current ? 'ambient-active' : 'pure-idle')
          );
        }, 2500);
      } else {
        setState(isForegroundMax ? 'stealth-micro' : 'ambient-active');
      }
    } else {
      stoppedSinceRef.current = Date.now();
      // Saat menekan tombol Pause di dalam Hover Action Menu:
      // JANGAN menutup menu! Tetap buka Hover Action Menu agar pengguna bisa scrub timeline, ganti lagu, dsb.
      if (state === 'hover-media') {
        return;
      }
      setState(isForegroundMax ? 'stealth-micro' : 'pure-idle');
    }
  };

  // --- Shelf File Actions ---
  const handleStartDragFile = async (e: React.DragEvent<HTMLDivElement>, file: ShelfFile) => {
    e.preventDefault();
    if (!file.path) return;
    try {
      await startDrag({
        item: [file.path],
        icon: SHELF_DRAG_ICON,
      });
    } catch (err) {
      console.error('Failed to drag out file from shelf:', err);
    }
  };

  const handleRevealInExplorer = async (filePath?: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!filePath) return;
    try {
      await invoke('shelf_reveal_in_explorer', { path: filePath });
    } catch (err) {
      console.error('Failed to reveal file:', err);
    }
  };

  // --- Clipboard Stash Actions ---
  const handleCopyClipboardItem = async (entry: ClipboardEntry, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await invoke('clipboard_copy', { text: entry.content });
    } catch {
      navigator.clipboard?.writeText(entry.content);
    }
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleRemoveClipboardItem = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await invoke('clipboard_remove', { id });
    } catch (err) {
      console.error(err);
    }
    setClipboard((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearClipboard = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await invoke('clipboard_clear');
    } catch (err) {
      console.error(err);
    }
    setClipboard([]);
  };

  // --- Satellite Color Palette Actions ---
  const handleAddColorToPalette = (hexColor: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const hex = hexColor.trim().toUpperCase();
    if (!hex.startsWith('#')) return;
    setPalette((prev) => {
      const filtered = prev.filter((c) => c.hex.toLowerCase() !== hex.toLowerCase());
      const newColor: PaletteColor = {
        hex,
        name: 'Warna Kustom',
        tailwind: 'custom',
      };
      return [newColor, ...filtered].slice(0, 8); // Max 8 colors
    });
    setActivePaletteIdx(0);
  };

  const handleRemovePaletteColor = (idx: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    setPalette((prev) => prev.filter((_, i) => i !== idx));
    setActivePaletteIdx((prev) => Math.max(0, Math.min(prev, Math.max(0, palette.length - 2))));
    setAudioFeedbackNotice('Warna dihapus');
    setTimeout(() => setAudioFeedbackNotice(null), 1200);
  };

  const handleClearAllPalette = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    setPalette([]);
    setActivePaletteIdx(0);
    setCopiedPaletteHex(null);
    setAudioFeedbackNotice('Palet warna dikosongkan');
    setTimeout(() => setAudioFeedbackNotice(null), 1500);
  };

  const handleCopyPaletteColor = (color: PaletteColor, idx: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setActivePaletteIdx(idx);
    setCopiedPaletteHex(color.hex);
    try {
      navigator.clipboard?.writeText(color.hex);
    } catch {
      // Fallback
    }
    // Record into clipboard history
    setClipboard((prev) => [
      {
        id: `col-${Date.now()}`,
        item_type: 'COLOR',
        content: color.hex,
        time: 'Baru saja',
      },
      ...prev.filter((p) => p.content !== color.hex),
    ]);
    setTimeout(() => {
      setCopiedPaletteHex(null);
    }, 1200);
  };

  const handleOpenEyeDropper = async (e?: React.MouseEvent) => {
    e?.stopPropagation();

    // In Tauri environment, start interactive session with crosshair cursor and live preview
    if (isTauriEnv) {
      try {
        await invoke('start_color_picker');
        return;
      } catch (err) {
        console.warn('Native interactive color picker start error:', err);
      }
    }

    let hex: string | null = null;
    if (typeof window !== 'undefined' && 'EyeDropper' in window) {
      try {
        const eyeDropper = new (window as any).EyeDropper();
        const result = await eyeDropper.open();
        if (result && result.sRGBHex) {
          hex = result.sRGBHex.toUpperCase();
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return; // User pressed Escape
      }
    }

    // Browser-only fallback
    if (!hex && !isTauriEnv) {
      const input = window.prompt('Masukkan kode warna HEX untuk ditambahkan ke palet:', '#38BDF8');
      if (input && /^#[0-9A-Fa-f]{3,8}$/.test(input.trim())) {
        hex = input.trim().toUpperCase();
      }
    }

    if (hex) {
      handleAddColorToPalette(hex);
      setCopiedPaletteHex(hex);
      setAudioFeedbackNotice(`Warna Tersalin: ${hex}`);
      try {
        await navigator.clipboard?.writeText(hex);
      } catch {}
      setTimeout(() => {
        setCopiedPaletteHex(null);
        setAudioFeedbackNotice(null);
      }, 1800);
    }
  };

  // Global Color Picker & Shortcut Event Listeners from Rust backend
  useEffect(() => {
    if (!isTauriEnv) return;
    const cleanups: (() => void)[] = [];

    // 1. Color Picker Started: enter interactive mode
    listen('color-picker-started', () => {
      setIsColorPicking(true);
      setPickerPreviewHex(null);
    })
      .then((fn) => cleanups.push(fn))
      .catch((e) => console.warn('color-picker-started listener error:', e));

    // 2. Real-time preview as cursor moves over any screen pixel
    listen<{ hex: string; x: number; y: number }>('color-picker-preview', (event) => {
      if (event.payload?.hex) {
        setPickerPreviewHex(event.payload.hex);
      }
    })
      .then((fn) => cleanups.push(fn))
      .catch((e) => console.warn('color-picker-preview listener error:', e));

    // 3. User clicked: color picked!
    listen<{ hex: string }>('palette-color-picked', (event) => {
      setIsColorPicking(false);
      setPickerPreviewHex(null);
      const hex = event.payload?.hex;
      if (hex) {
        handleAddColorToPalette(hex);
        setCopiedPaletteHex(hex);
        setAudioFeedbackNotice(`Warna Tersalin: ${hex}`);
        setTimeout(() => {
          setCopiedPaletteHex(null);
          setAudioFeedbackNotice(null);
        }, 1800);
      }
    })
      .then((fn) => cleanups.push(fn))
      .catch((e) => console.warn('palette-color-picked listener error:', e));

    // 4. Cancelled via ESC or Right-click
    listen('color-picker-cancelled', () => {
      setIsColorPicking(false);
      setPickerPreviewHex(null);
    })
      .then((fn) => cleanups.push(fn))
      .catch((e) => console.warn('color-picker-cancelled listener error:', e));

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [isTauriEnv]);

  // 2. Local in-app shortcut listener when Wink window has focus
  useEffect(() => {
    if (!settings.colorPickerShortcutEnabled) return;

    const handleShortcut = (e: KeyboardEvent) => {
      const isCtrl = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;
      const isAlt = e.altKey;
      const pressedKey = e.key.toUpperCase();

      const sc = (settings.colorPickerShortcut || 'Ctrl+Shift+C').toUpperCase();
      const reqCtrl = sc.includes('CTRL');
      const reqShift = sc.includes('SHIFT');
      const reqAlt = sc.includes('ALT');
      const reqKey = sc.split('+').pop()?.trim();

      if (isCtrl === reqCtrl && isShift === reqShift && isAlt === reqAlt && pressedKey === reqKey) {
        e.preventDefault();
        handleOpenEyeDropper();
      }
    };

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [settings.colorPickerShortcutEnabled, settings.colorPickerShortcut]);

  // --- Capsule Geometry per State ---
  const getCapsuleStyles = (): React.CSSProperties => {
    if (isColorPicking) {
      return {
        top: `${settings.verticalOffset}px`,
        width: '380px',
        height: '36px',
        borderRadius: '9999px',
      };
    }

    switch (state) {
      case 'stealth-micro':
        return {
          top: '0px',
          width: isStealthPeeking ? '76px' : '56px',
          height: isStealthPeeking ? '16px' : '6px',
          borderRadius: '0px 0px 8px 8px',
          opacity: isGameFullscreen ? 0.35 : 1,
          pointerEvents: isGameFullscreen ? 'none' : 'auto',
        };
      case 'pure-idle':
        return {
          top: `${settings.verticalOffset}px`,
          width: '130px',
          height: '34px',
          borderRadius: '9999px',
        };
      case 'transient-toast':
        return {
          top: `${settings.verticalOffset}px`,
          width: '340px',
          height: '46px',
          borderRadius: '9999px',
        };
      case 'ambient-active':
        return {
          top: `${settings.verticalOffset}px`,
          width: '204px',
          height: '34px',
          borderRadius: '9999px',
        };
      case 'hover-media':
      case 'pinned-shelf':
      case 'pinned-clip':
      case 'pinned-palette':
        return {
          top: '0px',
          width: '456px',
          height: '184px',
          borderRadius: '0px 0px 24px 24px',
        };
      case 'volume-hud':
        const fromStealth = previousNonVolumeState === 'stealth-micro';
        return {
          top: fromStealth ? '0px' : `${settings.verticalOffset}px`,
          width: '210px',
          height: fromStealth ? '32px' : '36px',
          borderRadius: fromStealth ? '0px 0px 16px 16px' : '9999px',
        };
      case 'update-alert':
        return {
          top: `${settings.verticalOffset}px`,
          width: '375px',
          height: '48px',
          borderRadius: '24px',
        };
      case 'update-downloading':
        return {
          top: `${settings.verticalOffset}px`,
          width: '330px',
          height: '44px',
          borderRadius: '22px',
        };
      case 'update-ready':
        return {
          top: `${settings.verticalOffset}px`,
          width: '340px',
          height: '48px',
          borderRadius: '24px',
        };
    }
  };

  const textPrimary = isDark ? '#f4f5f8' : '#1c1f26';
  const textMuted = isDark ? 'rgba(244, 245, 248, 0.55)' : 'rgba(28, 31, 38, 0.6)';
  const textSubtle = isDark ? 'rgba(244, 245, 248, 0.38)' : 'rgba(28, 31, 38, 0.45)';
  const cardBg = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.04)';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.1)';
  const cardBorderSubtle = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.08)';

  const getClipBadgeStyle = (type: string) => {
    switch (type) {
      case 'URL':
        return isDark
          ? { background: 'rgba(56, 189, 248, 0.15)', color: '#7dd3fc' }
          : { background: 'rgba(2, 132, 199, 0.12)', color: '#0369a1' };
      case 'CODE':
        return isDark
          ? { background: 'rgba(52, 211, 153, 0.15)', color: '#6ee7b7' }
          : { background: 'rgba(5, 150, 105, 0.12)', color: '#047857' };
      case 'COLOR':
        return isDark
          ? { background: 'rgba(251, 191, 36, 0.15)', color: '#fde047' }
          : { background: 'rgba(217, 119, 6, 0.12)', color: '#b45309' };
      default:
        return isDark
          ? { background: 'rgba(168, 85, 247, 0.15)', color: '#d8b4fe' }
          : { background: 'rgba(126, 34, 206, 0.12)', color: '#7e22ce' };
    }
  };

  const isCarouselOpen = CAROUSEL_STATES.includes(state);
  const slideIndex = Math.max(0, CAROUSEL_STATES.indexOf(state));

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
        if (state !== 'pinned-shelf') setState('pinned-shelf');
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
      }}
      className="relative w-screen h-screen flex justify-center items-start select-none"
    >
      {/* Dynamic Island Capsule */}
      <div
        id="islandCapsule"
        onClick={() => {
          if (hasPendingUpdate && (state === 'pure-idle' || state === 'ambient-active')) {
            openPendingUpdateAlert();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isTauriEnv) {
            invoke('open_settings_window');
          }
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`relative ${
          isDark ? 'hig-glass-dark' : 'hig-glass-light'
        } ${
          isDragOver ? 'ring-2 ring-teal-400 ring-offset-2 ring-offset-transparent' : ''
        } transition-all ease-apple overflow-hidden flex flex-col pointer-events-auto`}
        style={{
          ...getCapsuleStyles(),
          transitionDuration: settings.animDuration,
        }}
      >
        {/* INTERACTIVE COLOR PICKER HUD */}
        {isColorPicking ? (
          <div className="w-full h-full flex items-center justify-between px-3 select-none animate-in fade-in duration-150">
            <div className="flex items-center gap-2">
              <div className="w-5 h-5 rounded-full bg-teal-500/20 flex items-center justify-center text-teal-300">
                <Pipette className="w-3 h-3 animate-pulse" />
              </div>
              <span className="text-[11px] font-medium text-white/90">Arahkan kursor & Klik Kiri untuk ambil warna</span>
            </div>

            <div className="flex items-center gap-2">
              {pickerPreviewHex && (
                <div className="flex items-center gap-1.5 bg-black/40 px-2.5 py-0.5 rounded-full border border-white/10">
                  <div
                    className="w-3 h-3 rounded-full border border-white/40 shadow-sm"
                    style={{ backgroundColor: pickerPreviewHex }}
                  />
                  <span className="font-mono text-[10px] text-teal-300 font-semibold">{pickerPreviewHex}</span>
                </div>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (isTauriEnv) invoke('cancel_color_picker').catch(() => {});
                  setIsColorPicking(false);
                }}
                className="text-[10px] text-white/50 hover:text-white bg-white/5 hover:bg-white/10 px-2 py-0.5 rounded-md transition cursor-pointer"
                title="Batal pemilihan warna (atau tekan tombol ESC / klik kanan)"
              >
                ESC Batal
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* State 0: Stealth Micro-Pill */}
        {state === 'stealth-micro' && (
          <div
            onClick={() => setState('hover-media')}
            className="w-full h-full flex items-center justify-center cursor-pointer select-none"
          >
            {isStealthPeeking ? (
              <div className="w-full h-full flex items-center justify-center">
                <WaveCanvas width={64} height={14} isPlaying={isPlaying} theme={theme} />
              </div>
            ) : (
              <div className="w-4 h-[1.5px] rounded-full bg-white/60 hover:bg-white/90 transition-opacity" />
            )}
          </div>
        )}

        {/* State 7: Volume HUD Indicator (Apple HIG Micro-Bar) */}
        {state === 'volume-hud' && (
          <div
            className={`flex items-center gap-2.5 w-full h-full px-3 transition-opacity duration-150 ${
              isVolumeFading ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {currentVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-500 shrink-0" />
            ) : (
              <Volume2 className="w-4 h-4 shrink-0" style={{ color: isDark ? "#2dd4bf" : "#0d9488" }} />
            )}
            {/* Volume Slider Track */}
            <div
              className="flex-1 h-2 rounded-full overflow-hidden p-0.5 flex items-center"
              style={{ background: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.12)' }}
            >
              <div
                className={`h-full rounded-full transition-all duration-100 ${
                  isDark
                    ? 'bg-gradient-to-r from-teal-400 to-indigo-400'
                    : 'bg-gradient-to-r from-teal-600 to-indigo-600'
                }`}
                style={{ width: `${currentVolume}%` }}
              />
            </div>
            <span className="text-xs font-mono font-semibold tnum shrink-0 w-8 text-right" style={{ color: textPrimary }}>
              {currentVolume}%
            </span>
          </div>
        )}

        {/* State 1: Pure Idle (Clock + Floating Wink Glyph) */}
        {state === 'pure-idle' && (
          <div className="w-full h-full flex items-center justify-center gap-2.5 px-3">
            <div className="relative inline-flex items-center">
              <WinkGlyph
                width={26}
                height={11}
                color={isDark ? '#ffffff' : '#1c1f26'}
                isWinking={isWinking}
              />
              {hasPendingUpdate && (
                <span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#38bdf8] animate-pulse" />
              )}
            </div>
            <span className="text-xs font-semibold tnum" style={{ color: textPrimary }}>
              {currentTime}
            </span>
          </div>
        )}

        {/* State 2: Transient Toast Banner (New track 2.5s) */}
        {state === 'transient-toast' && (
          <div className="w-full h-full flex items-center gap-2.5 px-3">
            <img
              src={currentTrack.cover}
              className="w-7 h-7 rounded-full object-cover border border-white/10 shrink-0"
              alt="Art"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate tracking-tight" style={{ color: textPrimary }}>
                {currentTrack.title}
              </p>
              <p className="text-[10px] truncate" style={{ color: textMuted }}>
                {currentTrack.artist}
              </p>
            </div>
            <WaveCanvas width={48} height={18} isPlaying={isPlaying} theme={theme} />
          </div>
        )}

        {/* State 3: Ambient Active (Wink Glyph + Clock + One UI 8/9 3D Wave Canvas) */}
        {state === 'ambient-active' && (
          <div className="w-full h-full flex items-center justify-between px-3">
            <div className="flex items-center gap-2">
              <div className="relative inline-flex items-center">
                <WinkGlyph
                  width={22}
                  height={10}
                  color={isDark ? '#ffffff' : '#1c1f26'}
                  isWinking={isWinking}
                />
                {hasPendingUpdate && (
                  <span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#38bdf8] animate-pulse" />
                )}
              </div>
              <span className="text-xs font-semibold tnum" style={{ color: textPrimary }}>
                {currentTime}
              </span>
            </div>
            <WaveCanvas width={52} height={18} isPlaying={isPlaying} theme={theme} />
          </div>
        )}

        {/* State: Update Alert Toast */}
        {state === 'update-alert' && (
          <div className="w-full h-full flex items-center justify-between px-3 gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 relative">
                <WinkGlyph width={18} height={8} color="#38bdf8" isWinking={isWinking} />
                <span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
              </div>
              <div className="flex flex-col text-left min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-white tracking-tight truncate">
                    Update {updateMeta?.version || 'v1.2.1'}
                  </span>
                  <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 shrink-0">
                    Baru
                  </span>
                </div>
                <span
                  className={`text-[10px] truncate max-w-[165px] ${
                    updateError ? 'text-rose-400 font-medium' : 'text-zinc-400'
                  }`}
                  title={updateError || updateMeta?.body}
                >
                  {updateError || updateMeta?.body || 'Pembaruan versi terbaru Wink'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  startDownload();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-black font-semibold text-xs transition active:scale-95 flex items-center gap-1 shadow-sm"
              >
                <Download className="w-3.5 h-3.5 text-black" />
                <span>{updateError ? 'Coba Lagi' : 'Perbarui'}</span>
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  dismissUpdateToast();
                }}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition"
                title="Ingatkan Nanti"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* State: Update Downloading HUD */}
        {state === 'update-downloading' && (
          <div className="w-full h-full flex flex-col justify-center px-3 gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white text-[11px] flex items-center gap-1.5">
                <RotateCw className="w-3 h-3 text-cyan-400 animate-spin" />
                Mengunduh {updateMeta?.version || 'v1.2.1'}
              </span>
              <span className="font-mono text-[10px] text-cyan-400 font-medium">
                {downloadProgress.percent}% {downloadProgress.totalMb > 0 ? `(${downloadProgress.currentMb} / ${downloadProgress.totalMb} MB)` : ''}
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 rounded-full transition-all duration-200"
                style={{ width: `${downloadProgress.percent}%` }}
              />
            </div>
          </div>
        )}

        {/* State: Update Ready to Restart */}
        {state === 'update-ready' && (
          <div className="w-full h-full flex items-center justify-between px-3 gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Check className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-xs font-bold text-white">Unduhan Siap</div>
                <div className="text-[10px] text-zinc-400">Klik restart untuk menerapkan</div>
              </div>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                applyUpdateAndRestart();
              }}
              disabled={isInstallingUpdate}
              className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-black font-semibold text-xs transition active:scale-95 flex items-center gap-1 shadow-sm shrink-0 disabled:opacity-70"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isInstallingUpdate ? 'animate-spin' : ''}`} />
              <span>{isInstallingUpdate ? 'Memasang...' : 'Restart'}</span>
            </button>
          </div>
        )}

        {/* UNIFIED CAROUSEL SLIDER (Media | Shelf | Clipboard) */}
        {isCarouselOpen && (
          <div className="w-full h-full flex flex-col justify-between overflow-hidden relative select-none">
            {/* Horizontal Sliding Viewport */}
            <div className="w-full flex-1 overflow-hidden relative min-h-0">
              <div
                className="flex h-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{
                  width: '400%',
                  transform: `translateX(-${slideIndex * 25}%)`,
                }}
              >
                {/* SLIDE 0: Hover-to-Reveal Media Controls */}
                <div className="w-1/4 h-full px-3.5 pt-2.5 pb-1 flex flex-col justify-between shrink-0 box-border">
                  {/* ROW 1: Metadata (Left) + Radial Audio Switcher (Right) */}
                  <div className="flex items-center justify-between w-full gap-2">
                    {/* Left: Artwork + Title + Artist */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <img
                        src={currentTrack.cover}
                        className="w-11 h-11 rounded-xl object-cover border border-white/10 shrink-0 shadow-sm"
                        alt="Art"
                      />
                      <div className="min-w-0 flex-1 flex flex-col justify-center">
                        <p className="text-xs font-semibold truncate tracking-tight m-0" style={{ color: textPrimary }}>
                          {currentTrack.title}
                        </p>
                        <p className="text-[11px] truncate m-0 font-medium opacity-60 mt-0.5" style={{ color: textMuted }}>
                          {currentTrack.artist}
                        </p>
                      </div>
                    </div>

                    {/* Right: Quick Audio Switcher Button (Compact Circular Icon) */}
                    {SHOW_MEDIA_AUDIO_SWITCHER && (
                      <div className="relative shrink-0 flex items-center">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsRadialDialOpen(true);
                          }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-all active:scale-90 border cursor-pointer ${
                            isRadialDialOpen
                              ? 'bg-teal-500/25 border-teal-500/40 text-teal-300 shadow-[0_0_12px_rgba(20,184,166,0.35)]'
                              : 'bg-white/10 hover:bg-white/20 hover:scale-105 border-white/15 text-white/90'
                          }`}
                          title={`Audio Output: ${activeDevice.name} (Klik untuk membuka Diagram Audio)`}
                        >
                          {renderDeviceIcon(activeDevice.type, 'w-3.5 h-3.5 text-teal-400')}
                        </button>

                        {/* Micro Toast Feedback */}
                        {audioFeedbackNotice && (
                          <div className="absolute -top-7 right-0 text-[10px] font-mono px-2 py-0.5 rounded-md bg-teal-500/90 text-black font-semibold shadow-md whitespace-nowrap animate-in fade-in zoom-in-95 duration-150 pointer-events-none">
                            {audioFeedbackNotice}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ROW 2: Playback Controls (Anchor Visual Utama di Tengah) */}
                  <div className="flex items-center justify-center gap-6 w-full my-auto">
                    <button
                      onClick={handleSkipPrev}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-all active:scale-90 cursor-pointer"
                      title="Lagu Sebelumnya"
                    >
                      <SkipBack className="w-4 h-4 fill-current" />
                    </button>

                    <button
                      onClick={handleTogglePlay}
                      className="play-btn w-11 h-11 rounded-full flex items-center justify-center font-bold shadow-lg shadow-white/15 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                      style={{ backgroundColor: currentTrack.accent || '#ffffff', color: '#121316' }}
                      title={isPlaying ? 'Jeda (Pause)' : 'Putar (Play)'}
                    >
                      {isPlaying ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>

                    <button
                      onClick={handleSkipNext}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-all active:scale-90 cursor-pointer"
                      title="Lagu Berikutnya"
                    >
                      <SkipForward className="w-4 h-4 fill-current" />
                    </button>
                  </div>

                  {/* ROW 3: Interactive Scrubbing Bar (Full Width with Time Indicator) */}
                  <div className="w-full flex items-center gap-2 pb-1">
                    <span className="text-[10px] font-mono tnum shrink-0 w-8 text-right" style={{ color: textMuted }}>
                      {formatSeconds(progress)}
                    </span>
                    <div
                      className="flex-1 h-3 flex items-center cursor-pointer group"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        setProgress(Math.round(pos * currentTrack.duration));
                      }}
                    >
                      <div className="w-full h-1 bg-white/15 rounded-full overflow-hidden group-hover:h-1.5 transition-all">
                        <div
                          className="h-full rounded-full transition-all duration-100 bg-gradient-to-r from-teal-400 to-cyan-400"
                          style={{
                            width: `${Math.min(100, (progress / currentTrack.duration) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <span className="text-[10px] font-mono tnum shrink-0 w-8" style={{ color: textMuted }}>
                      {formatSeconds(currentTrack.duration)}
                    </span>
                  </div>
                </div>

                {/* SLIDE 1: Pinned Top-Docked Shelf Drawer */}
                <div className="w-1/4 h-full px-3 pt-2 pb-0.5 flex flex-col justify-between shrink-0 box-border">
                  {/* Header */}
                  <div
                    className="flex items-center justify-between pb-1.5"
                    style={{ borderBottom: `1px solid ${cardBorderSubtle}` }}
                  >
                    <div className="flex items-center gap-2">
                      <FolderDown className="w-4 h-4" style={{ color: isDark ? '#2dd4bf' : '#0d9488' }} />
                      <span className="text-xs font-semibold tracking-tight" style={{ color: textPrimary }}>
                        Drop Shelf
                      </span>
                      <span
                        className="text-[10px] font-mono px-2 py-0.5 rounded-full font-medium"
                        style={{
                          background: isDark ? 'rgba(45, 212, 191, 0.15)' : 'rgba(13, 148, 136, 0.15)',
                          color: isDark ? '#5eead4' : '#0f766e',
                        }}
                      >
                        {shelfFiles.length} Berkas
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {shelfFiles.length > 0 && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShelfFiles([]);
                          }}
                          className="text-[10px] hover:text-rose-500 transition flex items-center gap-1"
                          style={{ color: textSubtle }}
                          title="Kosongkan Shelf"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Kosongkan</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Drag Over Hint Zone */}
                  {isDragOver ? (
                    <div
                      className="flex-1 my-1 border-2 border-dashed rounded-xl flex items-center justify-center"
                      style={{
                        borderColor: isDark ? 'rgba(45, 212, 191, 0.6)' : 'rgba(13, 148, 136, 0.6)',
                        background: isDark ? 'rgba(45, 212, 191, 0.1)' : 'rgba(13, 148, 136, 0.1)',
                      }}
                    >
                      <span
                        className="text-xs font-medium animate-pulse"
                        style={{ color: isDark ? '#5eead4' : '#0d9488' }}
                      >
                        Lepaskan berkas di sini untuk simpan ke Shelf
                      </span>
                    </div>
                  ) : shelfFiles.length === 0 ? (
                    <div
                      className="flex-1 my-1 border border-dashed rounded-xl flex flex-col items-center justify-center gap-1 select-none"
                      style={{ borderColor: cardBorder }}
                    >
                      <FolderDown className="w-5 h-5" style={{ color: textSubtle }} />
                      <span className="text-xs" style={{ color: textMuted }}>Shelf masih kosong</span>
                      <span className="text-[10px]" style={{ color: isDark ? '#2dd4bf' : '#0d9488' }}>
                        Tarik berkas dari mana saja & letakkan di sini
                      </span>
                    </div>
                  ) : (
                    /* File Items Grid */
                    <div className="grid grid-cols-2 gap-2 my-1 overflow-y-auto hig-scrollbar h-[112px] pr-1">
                      {shelfFiles.map((file) => (
                        <div
                          key={file.id}
                          draggable
                          onDragStart={(e) => handleStartDragFile(e, file)}
                          className="group relative flex items-center gap-1.5 p-1.5 rounded-xl transition cursor-grab active:cursor-grabbing hover:border-teal-400/40 hover:bg-white/[0.05] select-none shadow-sm"
                          style={{ background: cardBg, border: `1px solid ${cardBorder}` }}
                          title="Tarik berkas keluar untuk gunakan di File Explorer, Desktop, atau aplikasi lain"
                        >
                          {/* Drag Grip indicator */}
                          <div className="opacity-30 group-hover:opacity-80 transition text-zinc-400 shrink-0">
                            <GripVertical className="w-3 h-3" />
                          </div>

                          {/* Extension Badge */}
                          <div
                            className="w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-[9px] shrink-0 pointer-events-none"
                            style={{
                              background: `${file.color}${isDark ? '20' : '33'}`,
                              color: isDark ? file.color : getInkAccent(file.color),
                            }}
                          >
                            {file.ext}
                          </div>

                          {/* File Info */}
                          <div className="min-w-0 flex-1 pointer-events-none">
                            <p className="text-[11px] font-medium truncate" style={{ color: textPrimary }}>
                              {file.name}
                            </p>
                            <p className="text-[9px] font-mono" style={{ color: textMuted }}>
                              {file.size}
                            </p>
                          </div>

                          {/* Action buttons on card hover */}
                          <div className="flex items-center gap-0.5 shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                            {file.path && (
                              <button
                                onClick={(e) => handleRevealInExplorer(file.path, e)}
                                className="p-1 hover:text-teal-500 transition"
                                style={{ color: textSubtle }}
                                title="Buka di File Explorer"
                              >
                                <ExternalLink className="w-3 h-3" style={{ color: isDark ? '#2dd4bf' : '#0d9488' }} />
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setShelfFiles((prev) => prev.filter((f) => f.id !== file.id));
                              }}
                              className="p-1 hover:text-rose-500 transition"
                              style={{ color: textSubtle }}
                              title="Hapus dari Shelf"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* SLIDE 2: Pinned Top-Docked Clipboard Drawer */}
                <div className="w-1/4 h-full px-3 pt-2 pb-0.5 flex flex-col justify-between shrink-0 box-border">
                  {/* Header */}
                  <div
                    className="flex items-center justify-between pb-1.5"
                    style={{ borderBottom: `1px solid ${cardBorderSubtle}` }}
                  >
                    <div className="flex items-center gap-2">
                      <Clipboard className="w-4 h-4" style={{ color: isDark ? '#fbbf24' : '#d97706' }} />
                      <span className="text-xs font-semibold tracking-tight" style={{ color: textPrimary }}>
                        Papan Klip Cepat
                      </span>
                      <span
                        className="text-[10px] font-mono px-2 py-0.5 rounded-full font-medium"
                        style={{
                          background: isDark ? 'rgba(245, 158, 11, 0.15)' : 'rgba(217, 119, 6, 0.15)',
                          color: isDark ? '#fcd34d' : '#b45309',
                        }}
                      >
                        {clipboard.length} Riwayat
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {clipboard.length > 0 && (
                        <button
                          onClick={handleClearClipboard}
                          className="text-[10px] hover:text-rose-500 transition flex items-center gap-1 cursor-pointer"
                          style={{ color: textSubtle }}
                          title="Kosongkan Riwayat Clipboard"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Kosongkan</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Clipboard Items List */}
                  {clipboard.length === 0 ? (
                    <div
                      className="flex-1 my-1 border border-dashed rounded-xl flex flex-col items-center justify-center gap-1"
                      style={{ borderColor: cardBorder }}
                    >
                      <Clipboard className="w-5 h-5" style={{ color: textSubtle }} />
                      <span className="text-xs" style={{ color: textMuted }}>Riwayat clipboard kosong</span>
                      <span className="text-[10px]" style={{ color: isDark ? '#fbbf24' : '#d97706' }}>
                        Salin teks di mana saja (Ctrl+C)
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1.5 my-1 overflow-y-auto hig-scrollbar h-[112px] pr-1">
                      {clipboard.map((entry) => {
                        const isCopied = copiedId === entry.id;
                        const isColor = entry.item_type === 'COLOR';

                        return (
                          <div
                            key={entry.id}
                            onClick={(e) => handleCopyClipboardItem(entry, e)}
                            className="group flex items-center justify-between p-1.5 rounded-xl transition cursor-pointer text-xs"
                            style={{ background: cardBg, border: `1px solid ${cardBorder}` }}
                            title="Klik untuk salin instan"
                          >
                            <div className="flex items-center gap-2 truncate flex-1 min-w-0">
                              {/* Type badge */}
                              <span
                                className="text-[9px] font-mono px-1.5 py-0.5 rounded font-bold shrink-0"
                                style={getClipBadgeStyle(entry.item_type)}
                              >
                                {entry.item_type}
                              </span>

                              {/* Color Preview Swatch */}
                              {isColor && (
                                <div
                                  className="w-3.5 h-3.5 rounded shrink-0"
                                  style={{
                                    backgroundColor: entry.content.trim(),
                                    border: `1px solid ${cardBorder}`,
                                  }}
                                />
                              )}

                              {/* Snippet text */}
                              <span className="truncate font-mono text-[11px]" style={{ color: textPrimary }}>
                                {entry.content}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 ml-2">
                              {isCopied ? (
                                <span
                                  className="text-[9px] font-mono px-1.5 py-0.5 rounded font-semibold flex items-center gap-0.5"
                                  style={{
                                    background: isDark ? 'rgba(52, 211, 153, 0.2)' : 'rgba(5, 150, 105, 0.15)',
                                    color: isDark ? '#6ee7b7' : '#047857',
                                  }}
                                >
                                  <Check className="w-2.5 h-2.5" />
                                  <span>Tersalin!</span>
                                </span>
                              ) : (
                                <span className="text-[10px]" style={{ color: textMuted }}>
                                  {entry.time}
                                </span>
                              )}

                              <button
                                onClick={(e) => handleRemoveClipboardItem(entry.id, e)}
                                className="p-1 opacity-0 group-hover:opacity-100 hover:text-rose-500 transition cursor-pointer"
                                style={{ color: textSubtle }}
                                title="Hapus baris ini"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* SLIDE 3: Pinned Color Palette Drawer */}
                <div className="w-1/4 h-full px-3 pt-2 pb-0.5 flex flex-col justify-between shrink-0 box-border">
                  {/* Header */}
                  <div
                    className="flex items-center justify-between pb-1.5"
                    style={{ borderBottom: `1px solid ${cardBorderSubtle}` }}
                  >
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-purple-400" />
                      <span className="text-xs font-semibold tracking-tight" style={{ color: textPrimary }}>
                        Palet Warna
                      </span>
                      <span
                        className="text-[10px] font-mono px-2 py-0.5 rounded-full font-medium"
                        style={{
                          background: isDark ? 'rgba(192, 132, 252, 0.15)' : 'rgba(147, 51, 234, 0.15)',
                          color: isDark ? '#d8b4fe' : '#7e22ce',
                        }}
                      >
                        {palette.length}/8 Warna
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={handleOpenEyeDropper}
                        className="text-[10px] hover:text-purple-400 transition flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 cursor-pointer"
                        style={{ color: textSubtle }}
                        title="Ambil warna dari layar dengan Eyedropper"
                      >
                        <Pipette className="w-2.5 h-2.5" />
                        <span>+ Ambil Warna</span>
                      </button>
                      {palette.length > 0 && (
                        <button
                          onClick={handleClearAllPalette}
                          className="text-[10px] hover:text-rose-400 transition flex items-center gap-1 cursor-pointer px-1.5 py-0.5 rounded bg-white/5 hover:bg-rose-500/10 active:scale-95"
                          style={{ color: textSubtle }}
                          title="Kosongkan Semua Warna di Palet"
                        >
                          <Trash2 className="w-3 h-3 text-rose-400" />
                          <span>Kosongkan</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Body Content */}
                  {palette.length === 0 ? (
                    <div
                      className="flex-1 my-1 border border-dashed rounded-xl flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:bg-white/[0.02] transition"
                      style={{ borderColor: cardBorder }}
                      onClick={handleOpenEyeDropper}
                    >
                      <Palette className="w-5 h-5 text-purple-400/60" />
                      <div className="text-center">
                        <span className="text-xs block" style={{ color: textMuted }}>Belum ada warna tersimpan</span>
                        <span className="text-[10px] text-purple-400 font-medium">Klik untuk ambil warna via Eyedropper</span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5 my-1 h-[112px] overflow-y-auto hig-scrollbar pr-0.5">
                      {palette.map((color, idx) => {
                        const isCopied = copiedPaletteHex === color.hex;
                        return (
                          <div
                            key={`${color.hex}-${idx}`}
                            onClick={(e) => handleCopyPaletteColor(color, idx, e)}
                            onContextMenu={(e) => handleRemovePaletteColor(idx, e)}
                            className="group relative flex flex-col items-center justify-center p-1.5 rounded-xl transition cursor-pointer hover:scale-[1.03] active:scale-95 shadow-sm"
                            style={{ background: cardBg, border: `1px solid ${cardBorder}` }}
                            title={`${color.hex} • Klik untuk salin • Klik Kanan untuk hapus`}
                          >
                            <div
                              className="w-6 h-6 rounded-full shadow-inner border border-white/20 flex items-center justify-center mb-1 shrink-0"
                              style={{ backgroundColor: color.hex }}
                            >
                              {isCopied && <Check className="w-3.5 h-3.5 text-black stroke-[3]" />}
                            </div>
                            <span className="text-[10px] font-mono font-semibold truncate max-w-full" style={{ color: textPrimary }}>
                              {isCopied ? 'Tersalin!' : color.hex}
                            </span>
                            <button
                              onClick={(e) => handleRemovePaletteColor(idx, e)}
                              className="absolute top-1 right-1 w-5 h-5 flex items-center justify-center opacity-0 group-hover:opacity-100 hover:text-rose-400 text-white/50 rounded-full hover:bg-rose-500/20 transition-all cursor-pointer z-10"
                              title="Hapus warna ini (atau Klik Kanan)"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}

                      {Array.from({ length: 8 - palette.length }).map((_, slotIdx) => (
                        <button
                          key={`empty-slot-${slotIdx}`}
                          onClick={handleOpenEyeDropper}
                          className="flex flex-col items-center justify-center p-1.5 rounded-xl border border-dashed border-white/10 hover:border-purple-400/40 hover:bg-purple-500/5 transition cursor-pointer group active:scale-95"
                          title="Klik untuk ambil/tambah warna baru"
                        >
                          <div className="w-5 h-5 rounded-full border border-dashed border-white/20 flex items-center justify-center mb-1 group-hover:border-purple-400 transition">
                            <Plus className="w-2.5 h-2.5 text-white/40 group-hover:text-purple-400 transition" />
                          </div>
                          <span className="text-[9px] font-mono text-white/30 group-hover:text-purple-400/80 transition">
                            + Slot
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RADIAL PIE WHEEL OVERLAY (Backdrop Blur + Dead-Centered Diagram + Full Label) */}
            {SHOW_MEDIA_AUDIO_SWITCHER && isRadialDialOpen && (
              <div
                className="absolute inset-0 z-50 rounded-[0px_0px_24px_24px] bg-black/92 backdrop-blur-2xl flex flex-col items-center justify-center p-2.5 animate-in fade-in zoom-in-95 duration-150 select-none shadow-2xl"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsRadialDialOpen(false);
                }}
              >
                {/* Close Button (Absolute Top Right) */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsRadialDialOpen(false);
                  }}
                  className="absolute top-2 right-2.5 w-6 h-6 rounded-full flex items-center justify-center text-white/40 hover:text-white hover:bg-white/10 transition active:scale-90 cursor-pointer z-10"
                  title="Tutup (Esc)"
                >
                  <X className="w-3.5 h-3.5" />
                </button>

                {/* Dead-Centered Radial Wheel Container */}
                <div
                  className="flex flex-col items-center justify-center cursor-pointer"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="relative flex items-center justify-center">
                    <svg width="76" height="76" viewBox="0 0 76 76" className="drop-shadow-xl overflow-visible">
                      {audioDevices.map((device, idx) => {
                        const count = Math.max(1, audioDevices.length);
                        const sliceAngle = 360 / count;
                        const startAngle = -90 + idx * sliceAngle;
                        const endAngle = startAngle + sliceAngle;
                        const midAngle = startAngle + sliceAngle / 2;
                        const midRad = (midAngle * Math.PI) / 180;
                        const iconDist = 26.5;
                        const iconX = 38 + iconDist * Math.cos(midRad) - 6;
                        const iconY = 38 + iconDist * Math.sin(midRad) - 6;

                        const isHovered = hoveredRadialSector === device.id;
                        const isActive = activeDeviceId === device.id;
                        const gap = count > 1 ? (count >= 5 ? 1.5 : 2) : 0;

                        return (
                          <g
                            key={device.id}
                            className="cursor-pointer transition-all duration-150"
                            onMouseEnter={() => setHoveredRadialSector(device.id)}
                            onMouseLeave={() => setHoveredRadialSector(null)}
                            onClick={async () => {
                              setActiveDeviceId(device.id);
                              setAudioFeedbackNotice(`Output: ${device.shortName}`);
                              if (isTauriEnv) {
                                try {
                                  await invoke('set_default_audio_device', { id: device.id });
                                } catch (err) {
                                  console.error('Failed to set default audio device:', err);
                                }
                              }
                              setIsRadialDialOpen(false);
                              setTimeout(() => setAudioFeedbackNotice(null), 1800);
                            }}
                          >
                            <path
                              d={
                                count === 1
                                  ? getSectorPath(38, 38, 17, 36, 0, 359.99)
                                  : getSectorPath(38, 38, 17, 36, startAngle + gap, endAngle - gap)
                              }
                              fill={
                                isHovered
                                  ? 'rgba(45, 212, 191, 0.45)'
                                  : isActive
                                  ? 'rgba(56, 189, 248, 0.28)'
                                  : 'rgba(255, 255, 255, 0.08)'
                              }
                              stroke={
                                isHovered
                                  ? '#2dd4bf'
                                  : isActive
                                  ? '#38bdf8'
                                  : 'rgba(255, 255, 255, 0.16)'
                              }
                              strokeWidth={isHovered ? 1.5 : 1}
                              className="transition-all duration-150"
                            />
                            {/* Device Icon inside Sector */}
                            <foreignObject x={iconX} y={iconY} width="12" height="12" className="pointer-events-none">
                              <div
                                className={`w-full h-full flex items-center justify-center transition-colors ${
                                  isHovered ? 'text-teal-200' : isActive ? 'text-cyan-300' : 'text-white/70'
                                }`}
                              >
                                {renderDeviceIcon(device.type, 'w-3 h-3')}
                              </div>
                            </foreignObject>
                          </g>
                        );
                      })}

                      {/* Center Hub Circle */}
                      <circle
                        cx="38"
                        cy="38"
                        r="15"
                        fill="#121316"
                        stroke="rgba(255, 255, 255, 0.18)"
                        strokeWidth="1.5"
                      />
                    </svg>

                    {/* Center Hub Icon Only */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      {(() => {
                        const displayDevice =
                          audioDevices.find((d) => d.id === (hoveredRadialSector || activeDeviceId)) || activeDevice;
                        return (
                          <div className="flex items-center justify-center">
                            {renderDeviceIcon(displayDevice.type, 'w-3.5 h-3.5 text-cyan-400')}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Device Name Display (Full Text, Never Cut-off or Truncated) */}
                  <div className="flex flex-col items-center justify-center text-center mt-2 max-w-[340px]">
                    {(() => {
                      const displayDevice =
                        audioDevices.find((d) => d.id === (hoveredRadialSector || activeDeviceId)) || activeDevice;
                      return (
                        <span className="text-xs font-semibold text-white tracking-tight animate-in fade-in duration-100 truncate w-full px-2 leading-tight">
                          {displayDevice.name}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}

            {/* UNIFIED PERSISTENT FOOTER & CAROUSEL DOTS (Dead-centered across all 4 slides) */}
            <div
              className="w-full h-8 shrink-0 flex items-center justify-between px-6 pb-1 relative border-t select-none"
              style={{ borderColor: cardBorderSubtle, color: textMuted }}
            >
              {/* Left: Previous Slide Arrow Button + Pending Update Badge */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (slideIndex > 0) {
                      setState(CAROUSEL_STATES[slideIndex - 1]);
                    }
                  }}
                  disabled={slideIndex === 0}
                  className={`w-7 h-6 rounded-lg flex items-center justify-center transition-all ${
                    slideIndex === 0
                      ? 'opacity-20 text-white/30 cursor-default'
                      : 'text-white/70 hover:text-white hover:bg-white/10 active:scale-90 cursor-pointer'
                  }`}
                  title="Slide Sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                {hasPendingUpdate && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openPendingUpdateAlert();
                    }}
                    className="h-5 px-2 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 text-[10px] font-semibold flex items-center gap-1 transition active:scale-95 cursor-pointer"
                    title={`Pembaruan ${updateMeta?.version || 'baru'} tersedia — klik untuk memperbarui`}
                  >
                    <Download className="w-2.5 h-2.5" />
                    <span>Update</span>
                  </button>
                )}
              </div>

              {/* CENTER: ROCK-SOLID CAROUSEL DOTS */}
              <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-1 z-20">
                {[
                  { state: 'hover-media' as const, color: 'bg-cyan-400', shadow: 'shadow-[0_0_8px_rgba(34,211,238,0.6)]', title: 'Slide 1: Kontrol Media' },
                  { state: 'pinned-shelf' as const, color: 'bg-teal-400', shadow: 'shadow-[0_0_8px_rgba(45,212,191,0.6)]', title: `Slide 2: Drop Shelf (${shelfFiles.length} berkas)` },
                  { state: 'pinned-clip' as const, color: 'bg-amber-400', shadow: 'shadow-[0_0_8px_rgba(251,191,36,0.6)]', title: `Slide 3: Riwayat Clipboard (${clipboard.length} klip)` },
                  { state: 'pinned-palette' as const, color: 'bg-purple-400', shadow: 'shadow-[0_0_8px_rgba(192,132,252,0.6)]', title: `Slide 4: Palet Warna (${palette.length}/8 warna)` },
                ].map((item, idx) => (
                  <button
                    key={item.state}
                    onClick={(e) => {
                      e.stopPropagation();
                      setState(item.state);
                    }}
                    className="py-2 px-1.5 cursor-pointer group flex items-center justify-center"
                    title={item.title}
                  >
                    <div
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        slideIndex === idx
                          ? `w-5 ${item.color} ${item.shadow}`
                          : 'w-2 bg-white/30 group-hover:bg-white/60'
                      }`}
                    />
                  </button>
                ))}
              </div>

              {/* Right: Next Slide Arrow Button + Settings Shortcut */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (slideIndex < CAROUSEL_STATES.length - 1) {
                      setState(CAROUSEL_STATES[slideIndex + 1]);
                    }
                  }}
                  disabled={slideIndex >= CAROUSEL_STATES.length - 1}
                  className={`w-7 h-6 rounded-lg flex items-center justify-center transition-all ${
                    slideIndex >= CAROUSEL_STATES.length - 1
                      ? 'opacity-20 text-white/30 cursor-default'
                      : 'text-white/70 hover:text-white hover:bg-white/10 active:scale-90 cursor-pointer'
                  }`}
                  title="Slide Berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="w-[1px] h-3 bg-white/15 mx-0.5" />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isTauriEnv) {
                      invoke('open_settings_window');
                    }
                  }}
                  className="w-7 h-6 rounded-lg flex items-center justify-center text-white/40 hover:text-teal-300 hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
                  title="Buka Pengaturan Wink (Ctrl+, atau Klik Kanan pulau)"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
          </>
        )}
      </div>

      {/* SATELLITE COLOR PALETTE (Expands Horizontally to the Right from Idle Notch only when >= 1 color is set) */}
      {palette.length > 0 && (
        <div
          onMouseEnter={() => setIsPaletteHovered(true)}
          onMouseLeave={() => setIsPaletteHovered(false)}
          className={`absolute z-40 transition-all duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] select-none flex items-center ${
            isDark ? 'hig-glass-dark' : 'hig-glass-light'
          } ${
            state === 'pure-idle' || state === 'ambient-active'
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          } shadow-lg shadow-black/20`}
          style={{
            top: `${settings.verticalOffset}px`,
            height: '34px',
            borderRadius: '9999px',
            left: `calc(50% + ${(state === 'ambient-active' ? 204 : 130) / 2 + 8}px)`,
            width: isPaletteHovered ? `${Math.max(76, palette.length * 26 + 48)}px` : '34px',
          }}
        >
          {!isPaletteHovered ? (
            /* Collapsed Satellite: Single Glowing Swatch Orb */
            <div className="w-full h-full flex items-center justify-center cursor-pointer relative group">
              <div
                className="w-4 h-4 rounded-full shadow-sm border border-white/25 transition-transform group-hover:scale-110"
                style={{ backgroundColor: palette[activePaletteIdx]?.hex || palette[0]?.hex || '#2DD4BF' }}
              />
              {/* Tooltip on tiny hover */}
              <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/90 px-1.5 py-0.5 rounded text-[9px] font-mono text-zinc-300 pointer-events-none whitespace-nowrap shadow">
                Palet ({palette.length})
              </div>
            </div>
          ) : (
            /* Expanded Horizontal Ribbon: 1-8 Swatches + Eyedropper */
            <div className="w-full h-full flex items-center justify-between px-2.5 gap-1 animate-in fade-in duration-200">
              {/* Color Swatches */}
              <div className="flex items-center gap-1.5">
                {palette.map((color, idx) => {
                  const isActive = activePaletteIdx === idx;
                  const isCopied = copiedPaletteHex === color.hex;
                  return (
                    <button
                      key={`${color.hex}-${idx}`}
                      onClick={(e) => handleCopyPaletteColor(color, idx, e)}
                      onContextMenu={(e) => handleRemovePaletteColor(idx, e)}
                      className="relative group w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-transform hover:scale-125 active:scale-90 cursor-pointer shadow-sm"
                      style={{
                        backgroundColor: color.hex,
                        outline: isActive ? '2px solid rgba(255, 255, 255, 0.8)' : 'none',
                        outlineOffset: '1px',
                      }}
                      title={`${color.hex} (${color.name || 'Warna'}) - Klik kiri salin, Klik kanan hapus`}
                    >
                      {isCopied && (
                        <Check className="w-3 h-3 text-black stroke-[3]" />
                      )}

                      {/* Floating Micro Tooltip */}
                      <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/90 px-1.5 py-0.5 rounded text-[9px] font-mono text-white pointer-events-none whitespace-nowrap shadow-md z-50">
                        {isCopied ? 'Tersalin!' : color.hex}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Hairline Divider */}
              <div className="h-3.5 w-[1px] bg-white/20 shrink-0 mx-0.5" />

              {/* Eyedropper / Sample Button */}
              <button
                onClick={handleOpenEyeDropper}
                className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70 hover:text-white transition active:scale-90 cursor-pointer shrink-0"
                title="Ambil Warna Baru (Eyedropper)"
              >
                <Pipette className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
