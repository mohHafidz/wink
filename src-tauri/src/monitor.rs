use serde::{Deserialize, Serialize};
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{Manager, PhysicalPosition, Position, WebviewWindow};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowPlacement, GetWindowRect,
    IsIconic, IsWindow, IsWindowVisible, SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE,
    SWP_NOMOVE, SWP_NOSIZE, SW_SHOWMAXIMIZED, WINDOWPLACEMENT,
};
use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitorDetails {
    pub index: usize,
    pub name: String,
    pub is_primary: bool,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum MonitorTargetMode {
    Auto,
    Fixed(usize),
}

static TARGET_MODE: Mutex<MonitorTargetMode> = Mutex::new(MonitorTargetMode::Auto);
static CURRENT_MONITOR_IDX: AtomicUsize = AtomicUsize::new(0);
static FOREGROUND_MAXIMIZED: AtomicBool = AtomicBool::new(false);
static IS_FULLSCREEN_GAME: AtomicBool = AtomicBool::new(false);
static LAST_MAXIMIZED_HWND: AtomicIsize = AtomicIsize::new(0);
static CAPSULE_RECT: Mutex<(i32, i32, i32, i32)> = Mutex::new((315, 8, 130, 34));
static SATELLITE_RECT: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);

/// Checks if Windows detects an active full-screen DirectX/3D game (e.g. Valorant, CS2, etc.)
pub fn is_d3d_game_running() -> bool {
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            state == QUNS_RUNNING_D3D_FULL_SCREEN
        } else {
            false
        }
    }
}

pub fn get_game_fullscreen_status() -> bool {
    IS_FULLSCREEN_GAME.load(Ordering::Relaxed)
}

pub fn update_capsule_bounds(x: i32, y: i32, width: i32, height: i32) {
    let mut lock = CAPSULE_RECT.lock().unwrap();
    *lock = (x, y, width, height);
}

pub fn update_satellite_bounds(bounds: Option<(i32, i32, i32, i32)>) {
    let mut lock = SATELLITE_RECT.lock().unwrap();
    *lock = bounds;
}

pub fn is_point_inside_capsule(px: i32, py: i32) -> bool {
    let (cx, cy, cw, ch) = *CAPSULE_RECT.lock().unwrap();
    if px >= cx && px <= (cx + cw) && py >= cy && py <= (cy + ch) {
        return true;
    }

    if let Some((sx, sy, sw, sh)) = *SATELLITE_RECT.lock().unwrap() {
        if px >= sx && px <= (sx + sw) && py >= sy && py <= (sy + sh) {
            return true;
        }
    }

    false
}

fn get_window_class_name(hwnd: windows::Win32::Foundation::HWND) -> String {
    let mut class_name = [0u16; 256];
    let len = unsafe { GetClassNameW(hwnd, &mut class_name) };
    if len > 0 {
        String::from_utf16_lossy(&class_name[..len as usize])
    } else {
        String::new()
    }
}

/// Checks if a window class belongs to the Windows Desktop itself (Progman / WorkerW).
/// When focus returns to the Desktop (e.g. after closing a fullscreen/maximized app),
/// Wink MUST exit stealth mode and return to normal.
fn is_desktop_window(class_name: &str) -> bool {
    class_name == "Progman" || class_name == "WorkerW"
}

/// Checks if a window class belongs to a temporary Windows Shell flyout/bar
/// (Taskbar, Start Menu, Search, Action Center) — excludes Desktop (Progman / WorkerW).
fn is_transient_shell_window(class_name: &str) -> bool {
    class_name == "Shell_TrayWnd"
        || class_name == "Shell_SecondaryTrayWnd"
        || class_name == "Windows.UI.Core.CoreWindow"
        || (class_name.starts_with("ApplicationFrameWindow") && class_name.contains("Shell"))
}

/// Checks whether a specific HWND is alive, visible, not minimized, and currently:
/// 1) Maximized (SW_SHOWMAXIMIZED),
/// 2) True Fullscreen (covering full monitor rect), or
/// 3) Windows Snap / Split-Screen (side-by-side / top-snapped touching the top screen edge).
fn is_hwnd_maximized_or_fullscreen(hwnd: windows::Win32::Foundation::HWND) -> bool {
    if hwnd.0.is_null() {
        return false;
    }

    unsafe {
        if !IsWindow(Some(hwnd)).as_bool()
            || !IsWindowVisible(hwnd).as_bool()
            || IsIconic(hwnd).as_bool()
        {
            return false;
        }

        // 1. Check Win32 standard maximized flag (SW_SHOWMAXIMIZED)
        let mut wp = WINDOWPLACEMENT::default();
        wp.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;

        if GetWindowPlacement(hwnd, &mut wp).is_ok() && wp.showCmd == SW_SHOWMAXIMIZED.0 as u32 {
            return true;
        }

        // 2. Check true Fullscreen & Windows Snap Layouts (Split Screen / Side-by-Side)
        let mut rect = windows::Win32::Foundation::RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_ok() {
            let h_monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut mi = MONITORINFO::default();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;

            if GetMonitorInfoW(h_monitor, &mut mi).as_bool() {
                let mon_rect = mi.rcMonitor;
                let work = mi.rcWork;

                // 2a. True Fullscreen (HTML5 video full-screen, games, borderless full window)
                if rect.left <= mon_rect.left
                    && rect.top <= mon_rect.top
                    && rect.right >= mon_rect.right
                    && rect.bottom >= mon_rect.bottom
                {
                    return true;
                }

                // 2b. Windows Snap / Split Screen (Side-by-Side, 2/3-column, or Top-Quadrant Snap)
                // Account for Windows 10/11 invisible DWM resize borders (~7-16px depending on DPI).
                let work_w = (work.right - work.left).max(1);
                let work_h = (work.bottom - work.top).max(1);
                let win_w = rect.right - rect.left;
                let win_h = rect.bottom - rect.top;

                let touches_top = rect.top <= work.top + 10;
                let touches_bottom = rect.bottom >= work.bottom - 20;
                let touches_side = rect.left <= work.left + 16 || rect.right >= work.right - 16;

                // Full-height side-by-side / column snap (e.g. Left 50% + Right 50%, or 3 columns)
                let is_vertical_split = touches_top && touches_bottom && win_w >= work_w / 4;

                // Top-half / top-quadrant snap touching top + left/right edge
                let is_top_quadrant_snap =
                    touches_top && touches_side && win_w >= work_w / 4 && win_h >= (work_h * 4) / 10;

                if is_vertical_split || is_top_quadrant_snap {
                    return true;
                }
            }
        }
    }

    false
}

/// Checks if the currently active/focused Windows application is maximized OR true fullscreen (e.g. YouTube / VLC / Games)
pub fn is_foreground_window_maximized(our_hwnd: isize) -> bool {
    unsafe {
        // 0. Always refresh D3D fullscreen game state first
        if is_d3d_game_running() {
            IS_FULLSCREEN_GAME.store(true, Ordering::Relaxed);
            FOREGROUND_MAXIMIZED.store(true, Ordering::Relaxed);
            return true;
        } else {
            IS_FULLSCREEN_GAME.store(false, Ordering::Relaxed);
        }

        let fg_hwnd = GetForegroundWindow();
        if fg_hwnd.0.is_null() {
            // No foreground window (e.g. right after closing an app): reset to normal
            LAST_MAXIMIZED_HWND.store(0, Ordering::Relaxed);
            FOREGROUND_MAXIMIZED.store(false, Ordering::Relaxed);
            return false;
        }

        let class_name = get_window_class_name(fg_hwnd);

        // If focus returned to the Windows Desktop, no fullscreen/maximized app is active anymore
        if is_desktop_window(&class_name) {
            LAST_MAXIMIZED_HWND.store(0, Ordering::Relaxed);
            FOREGROUND_MAXIMIZED.store(false, Ordering::Relaxed);
            return false;
        }

        // If focus is on our island window or a temporary Shell overlay (Taskbar / Start Menu),
        // preserve stealth ONLY if the previously tracked maximized window is still alive, visible,
        // not minimized, and still maximized/fullscreen.
        if fg_hwnd.0 as isize == our_hwnd || is_transient_shell_window(&class_name) {
            let last_raw = LAST_MAXIMIZED_HWND.load(Ordering::Relaxed);
            if last_raw != 0 {
                let last_hwnd = windows::Win32::Foundation::HWND(last_raw as *mut c_void);
                if is_hwnd_maximized_or_fullscreen(last_hwnd) {
                    FOREGROUND_MAXIMIZED.store(true, Ordering::Relaxed);
                    return true;
                }
            }
            LAST_MAXIMIZED_HWND.store(0, Ordering::Relaxed);
            FOREGROUND_MAXIMIZED.store(false, Ordering::Relaxed);
            return false;
        }

        if is_hwnd_maximized_or_fullscreen(fg_hwnd) {
            LAST_MAXIMIZED_HWND.store(fg_hwnd.0 as isize, Ordering::Relaxed);
            FOREGROUND_MAXIMIZED.store(true, Ordering::Relaxed);
            return true;
        }

        // The foreground window is an active user application (e.g. Spotify, Notepad) and it is NOT maximized!
        // Island naturally blooms back to Normal (Ambient / Pure-Idle)
        LAST_MAXIMIZED_HWND.store(0, Ordering::Relaxed);
        FOREGROUND_MAXIMIZED.store(false, Ordering::Relaxed);
        false
    }
}

pub fn get_foreground_maximized_status() -> bool {
    FOREGROUND_MAXIMIZED.load(Ordering::Relaxed)
}

pub fn get_available_monitors(window: &WebviewWindow) -> Vec<MonitorDetails> {
    let mut list = Vec::new();
    if let Ok(monitors) = window.available_monitors() {
        for (i, m) in monitors.into_iter().enumerate() {
            let is_primary = m.position().x == 0 && m.position().y == 0;
            let name = m.name().cloned().unwrap_or_else(|| {
                if is_primary {
                    "Layar Utama (Laptop)".to_string()
                } else {
                    format!("Layar Eksternal {}", i)
                }
            });
            list.push(MonitorDetails {
                index: i,
                name,
                is_primary,
                width: m.size().width,
                height: m.size().height,
                scale_factor: m.scale_factor(),
            });
        }
    }
    list
}

fn get_logical_window_width(window: &WebviewWindow) -> f64 {
    if let (Ok(outer), Ok(scale)) = (window.outer_size(), window.scale_factor()) {
        if scale > 0.0 && outer.width > 0 {
            return outer.width as f64 / scale;
        }
    }
    760.0
}

/// Centers the main Wink window dynamically at the horizontal midpoint of the target monitor,
/// adapting to any monitor resolution, DPI scale factor, and actual window width.
pub fn move_window_to_monitor(window: &WebviewWindow, monitor_index: usize) -> Result<(), String> {
    let monitors = window.available_monitors().map_err(|e| format!("{:?}", e))?;
    if let Some(target) = monitors.get(monitor_index) {
        let pos = target.position();
        let size = target.size();
        let target_scale = target.scale_factor();

        let logical_w = get_logical_window_width(window);
        let expected_phys_w = (logical_w * target_scale).round() as i32;

        let x = pos.x + (size.width as i32 - expected_phys_w) / 2;
        let y = pos.y; // Flush with the top edge of the target monitor

        window
            .set_position(Position::Physical(PhysicalPosition { x, y }))
            .map_err(|e| format!("{:?}", e))?;

        // Mixed-DPI precision pass: if Windows resized the window due to WM_DPICHANGED on the target
        // monitor, re-center once more using the exact post-move physical outer width.
        if let Ok(actual_outer) = window.outer_size() {
            let actual_w = actual_outer.width as i32;
            if actual_w > 0 && (actual_w - expected_phys_w).abs() > 1 {
                let exact_x = pos.x + (size.width as i32 - actual_w) / 2;
                let _ = window.set_position(Position::Physical(PhysicalPosition { x: exact_x, y }));
            }
        }

        CURRENT_MONITOR_IDX.store(monitor_index, Ordering::SeqCst);
    }
    Ok(())
}

/// Centers the main Wink window on the system's primary monitor (fallback to index 0).
pub fn move_window_to_primary_monitor(window: &WebviewWindow) -> Result<(), String> {
    let monitors = window.available_monitors().map_err(|e| format!("{:?}", e))?;
    let primary_idx = if let Ok(Some(primary)) = window.primary_monitor() {
        let p_pos = primary.position();
        let p_size = primary.size();
        monitors
            .iter()
            .position(|m| m.position() == p_pos && m.size() == p_size)
            .unwrap_or(0)
    } else {
        monitors
            .iter()
            .position(|m| m.position().x == 0 && m.position().y == 0)
            .unwrap_or(0)
    };
    move_window_to_monitor(window, primary_idx)
}

pub fn set_mode(mode: MonitorTargetMode, window: &WebviewWindow) -> Result<(), String> {
    {
        let mut lock = TARGET_MODE.lock().unwrap();
        *lock = mode.clone();
    }
    if let MonitorTargetMode::Fixed(idx) = mode {
        move_window_to_monitor(window, idx)?;
    }
    Ok(())
}

pub fn get_mode() -> String {
    let lock = TARGET_MODE.lock().unwrap();
    match *lock {
        MonitorTargetMode::Auto => "auto".to_string(),
        MonitorTargetMode::Fixed(idx) => format!("fixed:{}", idx),
    }
}

pub fn enforce_window_topmost(hwnd: windows::Win32::Foundation::HWND) {
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

pub fn start_monitor_follower(app: tauri::AppHandle) {
    thread::spawn(move || {
        let mut was_inside_capsule = true;
        let mut zorder_tick = 0u32;
        // (x, y, width, height, scale_milli)
        let mut cached_monitors: Vec<(i32, i32, i32, i32, i32)> = Vec::new();

        loop {
            thread::sleep(Duration::from_millis(50));
            zorder_tick = zorder_tick.wrapping_add(1);

            if let Some(window) = app.get_webview_window("main") {
                let is_game = is_d3d_game_running();
                IS_FULLSCREEN_GAME.store(is_game, Ordering::Relaxed);

                // Periodic Z-Order enforcement (every 500ms / 10 ticks):
                // Guarantees Island-Win never sinks beneath desktop apps, but does not fight full-screen 3D games
                if !is_game && zorder_tick % 10 == 0 {
                    if let Ok(raw_hwnd) = window.hwnd() {
                        enforce_window_topmost(raw_hwnd);
                    }
                }

                // Check if global cursor is inside the capsule bounding box relative to our window
                let mut pt = windows::Win32::Foundation::POINT::default();
                let has_cursor = unsafe { GetCursorPos(&mut pt) }.is_ok();
                if has_cursor {
                    if let Ok(win_pos) = window.outer_position() {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        // Convert physical screen coordinates to logical client coordinates of our window
                        let client_x = ((pt.x - win_pos.x) as f64 / scale).round() as i32;
                        let client_y = ((pt.y - win_pos.y) as f64 / scale).round() as i32;

                        // Solusi 1 - Ghost / Passthrough Mode saat Fullscreen Game:
                        // Ketika game 3D (seperti Valorant) aktif, kursor dipaksa tembus 100% (is_inside = false).
                        // Notch tidak akan menangkap hover ataupun mengganggu gameplay user.
                        let is_inside = if is_game {
                            false
                        } else {
                            is_point_inside_capsule(client_x, client_y)
                        };

                        if is_inside != was_inside_capsule {
                            was_inside_capsule = is_inside;
                            // When outside (or in game): mouse passes 100% through to game/app!
                            // When inside (and not in game): window catches cursor events immediately!
                            let _ = window.set_ignore_cursor_events(!is_inside);
                        }
                    }
                }

                // Check if foreground app is maximized / fullscreen / split-screen snapped
                let our_hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                is_foreground_window_maximized(our_hwnd);

                let mode = {
                    let lock = TARGET_MODE.lock().unwrap();
                    lock.clone()
                };

                // Refresh monitor topology every 3 seconds (60 ticks) to detect resolution, DPI,
                // or monitor connect/disconnect changes and auto re-center the window!
                if zorder_tick % 60 == 0 || cached_monitors.is_empty() {
                    if let Ok(monitors) = window.available_monitors() {
                        let next_monitors: Vec<(i32, i32, i32, i32, i32)> = monitors
                            .into_iter()
                            .map(|m| {
                                let pos = m.position();
                                let size = m.size();
                                let scale_milli = (m.scale_factor() * 1000.0).round() as i32;
                                (pos.x, pos.y, size.width as i32, size.height as i32, scale_milli)
                            })
                            .collect();

                        let topology_changed = !cached_monitors.is_empty() && next_monitors != cached_monitors;
                        cached_monitors = next_monitors;

                        let active_idx = match mode {
                            MonitorTargetMode::Fixed(idx) => idx.min(cached_monitors.len().saturating_sub(1)),
                            MonitorTargetMode::Auto => {
                                CURRENT_MONITOR_IDX.load(Ordering::SeqCst).min(cached_monitors.len().saturating_sub(1))
                            }
                        };

                        // Re-center if monitor resolution/DPI changed OR if window drifted > 2px off-center
                        let mut drifted = false;
                        if let Some(&(mx, my, mw, _, _)) = cached_monitors.get(active_idx) {
                            if let (Ok(win_pos), Ok(win_size)) = (window.outer_position(), window.outer_size()) {
                                let expected_x = mx + (mw - win_size.width as i32) / 2;
                                if (win_pos.x - expected_x).abs() > 2 || (win_pos.y - my).abs() > 2 {
                                    drifted = true;
                                }
                            }
                        }

                        if topology_changed || drifted {
                            let _ = move_window_to_monitor(&window, active_idx);
                        }
                    }
                }

                if mode != MonitorTargetMode::Auto {
                    continue;
                }

                if has_cursor && !cached_monitors.is_empty() {
                    let target_idx = cached_monitors.iter().position(|&(mx, my, mw, mh, _)| {
                        pt.x >= mx && pt.x < (mx + mw) && pt.y >= my && pt.y < (my + mh)
                    });

                    if let Some(idx) = target_idx {
                        let current = CURRENT_MONITOR_IDX.load(Ordering::SeqCst);
                        if idx != current {
                            let _ = move_window_to_monitor(&window, idx);
                        }
                    }
                }
            }
        }
    });
}
