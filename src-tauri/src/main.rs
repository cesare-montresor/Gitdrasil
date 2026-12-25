#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // Prevents WebKitGTK DMABUF rendering glitches/freezes on Linux RPM/DEB installs
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    gitdrasil_lib::run();
}
