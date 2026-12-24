mod git_native;
mod ssh_native;

use git_native::{
    clone_native_git_repo_impl, delete_native_working_file_impl, init_native_git_repo_impl,
    inspect_commit_changes, inspect_file_history, inspect_local_repo, inspect_ref_files,
    read_folder_text_files, read_global_git_identity, run_native_git_cli,
    write_native_working_file_impl, NativeCommitFileChange, NativeFileHistoryEntry,
    NativeGitCommandResult, NativeRepoSnapshot,
};
use serde::Serialize;
use ssh_native::{
    generate_local_ssh_key_impl, list_local_ssh_keys_impl, test_ssh_host_impl, LocalSshKeyInfo,
    SshHostTestResult,
};
use std::collections::HashMap;
use tauri_plugin_dialog::DialogExt;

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
async fn pick_local_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let picked = tokio::task::spawn_blocking(move || app.dialog().file().blocking_pick_folder())
        .await
        .map_err(|e| e.to_string())?;
    Ok(picked.map(|fp| fp.to_string()))
}

#[tauri::command]
async fn read_local_folder_files(dir_path: String) -> Result<HashMap<String, String>, String> {
    tokio::task::spawn_blocking(move || read_folder_text_files(&dir_path, 60))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_native_git_repo(path: String) -> Result<NativeRepoSnapshot, String> {
    tokio::task::spawn_blocking(move || inspect_local_repo(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn run_native_git_command(
    path: String,
    args: Vec<String>,
    refresh_snapshot: Option<bool>,
) -> Result<NativeGitCommandResult, String> {
    let refresh = refresh_snapshot.unwrap_or(true);
    tokio::task::spawn_blocking(move || run_native_git_cli(&path, &args, refresh))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clone_native_git_repo(
    remote_url: String,
    dest_dir: String,
    shallow: Option<bool>,
    sparse: Option<bool>,
) -> Result<NativeRepoSnapshot, String> {
    let is_shallow = shallow.unwrap_or(false);
    let is_sparse = sparse.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        clone_native_git_repo_impl(&remote_url, &dest_dir, is_shallow, is_sparse)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn init_native_git_repo(
    dest_dir: String,
    default_branch: Option<String>,
) -> Result<NativeRepoSnapshot, String> {
    tokio::task::spawn_blocking(move || {
        init_native_git_repo_impl(&dest_dir, default_branch.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn write_native_working_file(
    path: String,
    rel_path: String,
    content: String,
) -> Result<NativeRepoSnapshot, String> {
    tokio::task::spawn_blocking(move || write_native_working_file_impl(&path, &rel_path, &content))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_native_working_file(
    path: String,
    rel_path: String,
) -> Result<NativeRepoSnapshot, String> {
    tokio::task::spawn_blocking(move || delete_native_working_file_impl(&path, &rel_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_native_commit_changes(
    path: String,
    commit_id: String,
) -> Result<Vec<NativeCommitFileChange>, String> {
    tokio::task::spawn_blocking(move || inspect_commit_changes(&path, &commit_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_native_ref_files(
    path: String,
    git_ref: String,
) -> Result<HashMap<String, String>, String> {
    tokio::task::spawn_blocking(move || inspect_ref_files(&path, &git_ref))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_native_file_history(
    path: String,
    file_path: String,
) -> Result<Vec<NativeFileHistoryEntry>, String> {
    tokio::task::spawn_blocking(move || inspect_file_history(&path, &file_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_local_ssh_keys() -> Result<Vec<LocalSshKeyInfo>, String> {
    tokio::task::spawn_blocking(list_local_ssh_keys_impl)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn generate_local_ssh_key(
    algorithm: String,
    key_name: String,
    comment: String,
) -> Result<LocalSshKeyInfo, String> {
    tokio::task::spawn_blocking(move || {
        generate_local_ssh_key_impl(&algorithm, &key_name, &comment)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn test_ssh_host(host: String, user: String, port: u16) -> Result<SshHostTestResult, String> {
    tokio::task::spawn_blocking(move || test_ssh_host_impl(&host, &user, port))
        .await
        .map_err(|e| e.to_string())?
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
            pick_local_folder,
            read_local_folder_files,
            open_native_git_repo,
            run_native_git_command,
            clone_native_git_repo,
            init_native_git_repo,
            write_native_working_file,
            delete_native_working_file,
            get_native_commit_changes,
            get_native_ref_files,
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
