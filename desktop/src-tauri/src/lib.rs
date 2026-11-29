// Kalshi Advisor's desktop shell (the same pattern as Command Central's).
//
// This small program gives the advisor an app feel: its own window, a tray icon and a real Quit. It does not contain the
// app. The engine, web server, edge sidecar and bot are the same programs as before, started by `node scripts/trade.mjs`
// (tests and a production build first). The shell starts that without a console window, shows the dashboard in a
// window, and stops the whole tree when you quit.
//
// Closing the window destroys it, so nothing of the dashboard stays in memory while the advisor sits in the tray (the
// engine and bot keep running). The tray icon builds a fresh window when you open it again.
//
// The shell does no work for the engine: it only polls the dashboard port every few seconds.

use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{SocketAddr, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const PORT: u16 = 3000;
const DASHBOARD: &str = "http://127.0.0.1:3000/";
/// Windows flag: start a helper program without a console window.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Tauri's own WebView2 switches (they are replaced once extra ones are given), plus: sound alerts play without a click
/// first (what the old Chrome profile was started with), and timers keep running while the window is behind others.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
/// The running app, found by its command line (started by this shell, by the old launcher or by `npm run trade`).
const FIND_TRADE: &str = r"Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'scripts[\\/]trade\.mjs' } | ForEach-Object { $_.ProcessId }";

/// Set once Quit was chosen, so the watcher does not also react to the server going away.
static QUITTING: AtomicBool = AtomicBool::new(false);
/// True once the dashboard answers. Until then a new window shows the "Starting Kalshi Advisor" page.
static READY: AtomicBool = AtomicBool::new(false);
/// Why the app could not start, shown by every new window until you quit.
static START_ERROR: Mutex<Option<String>> = Mutex::new(None);
/// The dashboard page that was open when the window was last closed, so reopening returns to it.
static LAST_PAGE: Mutex<Option<tauri::Url>> = Mutex::new(None);
/// `node scripts/trade.mjs`, when this shell started it.
static CHILD: Mutex<Option<Child>> = Mutex::new(None);

/// The project folder. The exe sits in <project>/desktop, so the folder can be moved freely; a build run straight from
/// `target/` falls back to where it was compiled.
fn project_dir() -> PathBuf {
    if let Ok(home) = std::env::var("KALSHI_ADVISOR_HOME") {
        return PathBuf::from(home);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent().and_then(|d| d.parent()) {
            if dir.join("package.json").exists() {
                return dir.to_path_buf();
            }
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..")
}

/// One line in logs/desktop.log, for working out what the shell did.
fn log(message: &str) {
    let dir = project_dir().join("logs");
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(dir.join("desktop.log")) {
        let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let _ = writeln!(file, "{secs} {message}");
    }
}

/// Any answer on the port counts; the web server binds IPv4 loopback.
fn server_up() -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], PORT));
    TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_ok()
}

fn trade_pids() -> Vec<u32> {
    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", FIND_TRADE])
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    match out {
        Ok(out) => String::from_utf8_lossy(&out.stdout).lines().filter_map(|l| l.trim().parse().ok()).collect(),
        Err(_) => Vec::new(),
    }
}

/// Ends a process and everything it started (engine, web, edge, bot, keep-awake), as trade.mjs does itself on Ctrl+C.
fn kill_tree(pid: u32) {
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

/// trade.mjs writes a `startup-failed` line to logs/launcher.log when tests, the build or the type check fail. Only lines
/// written after `offset` (this launch) count.
fn startup_failure(path: &Path, offset: u64) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(offset.min(len))).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let line = text.lines().find(|l| l.contains("\"event\":\"startup-failed\""))?;
    let value: serde_json::Value = serde_json::from_str(line).unwrap_or(serde_json::Value::Null);
    let message = value["message"].as_str().unwrap_or(line).to_string();
    let tail = value["tail"].as_str().unwrap_or("").trim();
    let tail: String = tail.chars().rev().take(900).collect::<Vec<_>>().into_iter().rev().collect();
    Some(if tail.is_empty() { message } else { format!("{message}\n\n{tail}") })
}

fn child_exited() -> bool {
    match CHILD.lock().unwrap().as_mut() {
        Some(child) => matches!(child.try_wait(), Ok(Some(_))),
        None => true,
    }
}

/// Starts the app unless it is already running or starting, and waits until the dashboard answers. trade.mjs runs the
/// tests and a production build first, so this usually takes 1-2 minutes.
fn start_backend() -> Result<(), String> {
    if server_up() {
        log("the dashboard is already running");
        return Ok(());
    }
    let dir = project_dir();
    if !dir.join("scripts").join("trade.mjs").exists() {
        return Err(format!("The Kalshi Advisor project was not found at {}. Run scripts\\install-shortcut.ps1 from the project folder.", dir.display()));
    }
    let logs = dir.join("logs");
    let _ = std::fs::create_dir_all(&logs);
    let launcher_log = logs.join("launcher.log");
    let offset = std::fs::metadata(&launcher_log).map(|m| m.len()).unwrap_or(0);

    if trade_pids().is_empty() {
        let out = OpenOptions::new().create(true).append(true).open(logs.join("app.log")).map_err(|e| format!("logs\\app.log could not be opened: {e}"))?;
        let err = out.try_clone().map_err(|e| format!("logs\\app.log could not be opened: {e}"))?;
        let child = Command::new("node")
            .arg(Path::new("scripts").join("trade.mjs"))
            .current_dir(&dir)
            .stdin(Stdio::null())
            .stdout(out)
            .stderr(err)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Node.js could not be started ({e}). Install Node.js 22 or newer from nodejs.org, then open Kalshi Advisor again."))?;
        log(&format!("started node scripts/trade.mjs (pid {})", child.id()));
        *CHILD.lock().unwrap() = Some(child);
    } else {
        log("the app is already starting; waiting for it");
    }

    let deadline = Instant::now() + Duration::from_secs(6 * 60);
    while Instant::now() < deadline {
        std::thread::sleep(Duration::from_secs(2));
        if QUITTING.load(Ordering::SeqCst) {
            return Err("Shutting down.".into());
        }
        if let Some(reason) = startup_failure(&launcher_log, offset) {
            return Err(reason);
        }
        if server_up() {
            return Ok(());
        }
        let owned = CHILD.lock().unwrap().is_some();
        if owned && child_exited() {
            return Err("The app stopped while starting. Details are in logs\\app.log in the project folder.".into());
        }
    }
    Err("The dashboard did not come up within 6 minutes. Details are in logs\\app.log in the project folder.".into())
}

/// Stops the app: the tree this shell started, and any other run of trade.mjs (the old launcher, a terminal).
fn shutdown_backend() {
    if let Some(mut child) = CHILD.lock().unwrap().take() {
        kill_tree(child.id());
        let _ = child.wait();
    }
    for pid in trade_pids() {
        kill_tree(pid);
    }
}

/// Builds the one window. It shows the dashboard once that is running, and the small built-in
/// "Starting Kalshi Advisor" page before then.
fn create_window(app: &AppHandle) {
    let url = if READY.load(Ordering::SeqCst) {
        let last = LAST_PAGE.lock().unwrap().take();
        match last.or_else(|| DASHBOARD.parse().ok()) {
            Some(page) => WebviewUrl::External(page),
            None => WebviewUrl::App("index.html".into()),
        }
    } else {
        WebviewUrl::App("index.html".into())
    };
    let error = START_ERROR.lock().unwrap().clone();
    let mut builder = WebviewWindowBuilder::new(app, "main", url)
        .title("Kalshi Advisor")
        .inner_size(1440.0, 920.0)
        .min_inner_size(900.0, 600.0)
        .center()
        .theme(Some(tauri::Theme::Dark))
        .background_color(Color(9, 13, 22, 255))
        .additional_browser_args(BROWSER_ARGS)
        .zoom_hotkeys_enabled(true);
    if let Some(reason) = error {
        let text = serde_json::to_string(&reason).unwrap_or_else(|_| "\"Kalshi Advisor could not start.\"".into());
        builder = builder.initialization_script(format!("window.__startError = {text};"));
    }
    if let Err(e) = builder.build() {
        log(&format!("the window could not be created: {e}"));
    }
}

/// Brings the window forward, or builds a new one if it was closed to the tray.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    // Windows must not be created from inside an event handler on Windows, so do it from its own thread.
    let app = app.clone();
    std::thread::spawn(move || create_window(&app));
}

fn quit(app: &AppHandle) {
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    log("quit chosen: stopping the engine, web server, edge and bot");
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    // Finding the processes takes a second; keep the tray responsive meanwhile.
    let app = app.clone();
    std::thread::spawn(move || {
        shutdown_backend();
        app.exit(0);
    });
}

/// Runs in the background after launch: start the app, point the window at it, then watch for it going away.
fn boot(app: AppHandle) {
    log(&format!("shell started; project folder {}", project_dir().display()));
    if let Err(reason) = start_backend() {
        if QUITTING.load(Ordering::SeqCst) {
            return;
        }
        log(&format!("start failed: {reason}"));
        *START_ERROR.lock().unwrap() = Some(reason.clone());
        match app.get_webview_window("main") {
            Some(window) => {
                let text = serde_json::to_string(&reason).unwrap_or_else(|_| "\"Kalshi Advisor could not start.\"".into());
                let _ = window.eval(format!("window.showError && window.showError({text})"));
            }
            None => show_main(&app),
        }
        return;
    }
    READY.store(true, Ordering::SeqCst);
    log("dashboard is answering; opening it in the window");
    if let (Some(window), Ok(url)) = (app.get_webview_window("main"), DASHBOARD.parse::<tauri::Url>()) {
        let _ = window.navigate(url);
    }

    // The supervisor restarts a crashed web server within 30 s, so only a long outage with trade.mjs gone ends the shell.
    let mut down_since: Option<Instant> = None;
    loop {
        std::thread::sleep(Duration::from_secs(3));
        if QUITTING.load(Ordering::SeqCst) {
            return;
        }
        if server_up() {
            down_since = None;
            continue;
        }
        let since = *down_since.get_or_insert_with(Instant::now);
        if since.elapsed() > Duration::from_secs(90) && child_exited() && trade_pids().is_empty() {
            log("the app stopped (trade.mjs is gone): closing the shell");
            QUITTING.store(true, Ordering::SeqCst);
            app.exit(0);
            return;
        }
    }
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Kalshi Advisor", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Shut down Kalshi Advisor", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &separator, &quit_item])?;

    let mut tray = TrayIconBuilder::with_id("kalshi-advisor-tray")
        .tooltip("Kalshi Advisor is running. Click to open, right-click to shut it down.")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        tray = tray.icon(icon);
    }
    tray.build(app)?;
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        // Must be first: opening Kalshi Advisor a second time just brings the running window forward.
        // `"Kalshi Advisor.exe" --quit` asks the running copy to shut everything down (same as the tray menu).
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|a| a == "--quit") { quit(app) } else { show_main(app) }
        }))
        .setup(|app| {
            // `--quit` with no shell running: there is nothing to shut down here.
            if std::env::args().any(|a| a == "--quit") {
                std::process::exit(0);
            }
            build_tray(app)?;
            create_window(app.handle());
            let handle = app.handle().clone();
            std::thread::spawn(move || boot(handle));
            Ok(())
        })
        // Closing the window lets it go completely; remember the page so reopening returns to it.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                if let Some(webview) = window.app_handle().get_webview_window("main") {
                    if let Ok(url) = webview.url() {
                        if url.as_str().starts_with(DASHBOARD) {
                            *LAST_PAGE.lock().unwrap() = Some(url);
                        }
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Kalshi Advisor");

    app.run(|_app, event| {
        // With the window closed, the advisor keeps running in the tray (engine, bot, journal).
        // Only a real quit (tray menu, or the app stopping) carries an exit code.
        if let RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none() {
                api.prevent_exit();
            }
        }
    });
}
