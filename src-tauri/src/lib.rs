mod git_native;
mod ssh_native;

use git_native::{
    inspect_file_history, inspect_local_repo, read_global_git_identity, NativeFileHistoryEntry,
    NativeRepoSnapshot,
};
use serde::Serialize;
use ssh_native::{
    generate_local_ssh_key_impl, list_local_ssh_keys_impl, test_ssh_host_impl, LocalSshKeyInfo,
    SshHostTestResult,
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeInfo {
    pub platform: String,
    pub arch: String,
    pub version: String,
    pub home_dir: String,
    pub git_user_name: String,
    pub git_user_email: String,
}

#[tauri::command]
fn get_desktop_runtime_info() -> DesktopRuntimeInfo {
    let (git_user_name, git_user_email) = read_global_git_identity();
    let home_dir = dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| "~".to_string());

    DesktopRuntimeInfo {
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        home_dir,
        git_user_name,
        git_user_email,
    }
}

#[tauri::command]
fn open_native_git_repo(path: String) -> Result<NativeRepoSnapshot, String> {
    inspect_local_repo(&path)
}

#[tauri::command]
fn get_native_file_history(
    path: String,
    file_path: String,
) -> Result<Vec<NativeFileHistoryEntry>, String> {
    inspect_file_history(&path, &file_path)
}

#[tauri::command]
fn list_local_ssh_keys() -> Result<Vec<LocalSshKeyInfo>, String> {
    list_local_ssh_keys_impl()
}

#[tauri::command]
fn generate_local_ssh_key(
    algorithm: String,
    key_name: String,
    comment: String,
) -> Result<LocalSshKeyInfo, String> {
    generate_local_ssh_key_impl(&algorithm, &key_name, &comment)
}

#[tauri::command]
fn test_ssh_host(host: String, user: String, port: u16) -> Result<SshHostTestResult, String> {
    test_ssh_host_impl(&host, &user, port)
}

#[tauri::command]
fn save_keychain_secret(service: String, account: String, secret: String) -> Result<(), String> {
    let entry = keyring::Entry::new(&service, &account).map_err(|e| e.to_string())?;
    entry.set_password(&secret).map_err(|e| e.to_string())
}

#[tauri::command]
fn has_keychain_secret(service: String, account: String) -> bool {
    keyring::Entry::new(&service, &account)
        .and_then(|e| e.get_password())
        .is_ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_desktop_runtime_info,
            open_native_git_repo,
            get_native_file_history,
            list_local_ssh_keys,
            generate_local_ssh_key,
            test_ssh_host,
            save_keychain_secret,
            has_keychain_secret,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gitdrasil desktop application");
}
