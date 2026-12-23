use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSshKeyInfo {
    pub name: String,
    pub public_key_path: String,
    pub private_key_path: String,
    pub public_key: String,
    pub key_type: String,
    pub comment: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshHostTestResult {
    pub host: String,
    pub ok: bool,
    pub message: String,
}

fn ssh_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Unable to locate user home directory.".to_string())?;
    Ok(home.join(".ssh"))
}

fn is_valid_key_filename(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
}

fn is_valid_ssh_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && !host.starts_with('-')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
}

fn is_valid_ssh_user(user: &str) -> bool {
    !user.is_empty()
        && user.len() <= 64
        && !user.starts_with('-')
        && user
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
}

pub fn list_local_ssh_keys_impl() -> Result<Vec<LocalSshKeyInfo>, String> {
    let dir = ssh_dir()?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut keys = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| format!("Cannot read ~/.ssh: {}", e))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("pub") {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let trimmed = content.trim().to_string();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let key_type = parts.next().unwrap_or("unknown").to_string();
        let _key_data = parts.next().unwrap_or("");
        let comment = parts.collect::<Vec<_>>().join(" ");
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("id_key")
            .to_string();
        let priv_path = dir.join(&stem);

        keys.push(LocalSshKeyInfo {
            name: stem,
            public_key_path: path.to_string_lossy().to_string(),
            private_key_path: priv_path.to_string_lossy().to_string(),
            public_key: trimmed,
            key_type,
            comment,
        });
    }
    keys.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(keys)
}

pub fn generate_local_ssh_key_impl(
    algorithm: &str,
    key_name: &str,
    comment: &str,
) -> Result<LocalSshKeyInfo, String> {
    if !is_valid_key_filename(key_name) {
        return Err("Key filename may only contain letters, digits, '.', '_', or '-'.".to_string());
    }
    let dir = ssh_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create ~/.ssh: {}", e))?;

    let target_private = dir.join(key_name);
    if target_private.exists() {
        return Err(format!("SSH key '{}' already exists in ~/.ssh.", key_name));
    }

    let safe_comment: String = comment
        .chars()
        .filter(|c| c.is_ascii_graphic() || *c == ' ')
        .take(120)
        .collect();

    let mut cmd = Command::new("ssh-keygen");
    if algorithm == "rsa" {
        cmd.args(["-t", "rsa", "-b", "4096"]);
    } else {
        cmd.args(["-t", "ed25519"]);
    }
    cmd.args(["-C", &safe_comment, "-N", "", "-f"])
        .arg(&target_private);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute ssh-keygen: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ssh-keygen failed: {}", stderr.trim()));
    }

    let target_public = dir.join(format!("{}.pub", key_name));
    let public_key = fs::read_to_string(&target_public)
        .map_err(|e| format!("Generated key but failed to read .pub file: {}", e))?
        .trim()
        .to_string();
    let key_type = public_key
        .split_whitespace()
        .next()
        .unwrap_or(if algorithm == "rsa" { "ssh-rsa" } else { "ssh-ed25519" })
        .to_string();

    Ok(LocalSshKeyInfo {
        name: key_name.to_string(),
        public_key_path: target_public.to_string_lossy().to_string(),
        private_key_path: target_private.to_string_lossy().to_string(),
        public_key,
        key_type,
        comment: safe_comment,
    })
}

pub fn test_ssh_host_impl(host: &str, user: &str, port: u16) -> Result<SshHostTestResult, String> {
    if !is_valid_ssh_host(host) {
        return Err("Invalid SSH hostname.".to_string());
    }
    if !is_valid_ssh_user(user) {
        return Err("Invalid SSH username.".to_string());
    }
    let port_num = if port == 0 { 22 } else { port };
    let target = format!("{}@{}", user, host);

    let output = Command::new("ssh")
        .args([
            "-T",
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=6",
            "-o",
            "StrictHostKeyChecking=accept-new",
            "-p",
            &port_num.to_string(),
            "--",
            &target,
        ])
        .output()
        .map_err(|e| format!("Failed to run ssh: {}", e))?;

    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
    .trim()
    .to_string();

    // Git hosts (GitHub, GitLab, Bitbucket, Gitea/Forgejo) intentionally exit with 0 or 1
    // after printing "Hi <user>! You've successfully authenticated..." / "Welcome to GitLab..."
    let lower = combined.to_lowercase();
    let auth_ok = output.status.success()
        || lower.contains("successfully authenticated")
        || lower.contains("welcome to gitlab")
        || lower.contains("logged in as")
        || lower.contains("hi ") && !lower.contains("permission denied");

    Ok(SshHostTestResult {
        host: host.to_string(),
        ok: auth_ok,
        message: if combined.is_empty() {
            "SSH handshake completed.".to_string()
        } else {
            combined
        },
    })
}
