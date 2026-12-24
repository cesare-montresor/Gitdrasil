use git2::{BranchType, Repository, Sort, Status, StatusOptions};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCommit {
    pub id: String,
    pub short_id: String,
    pub summary: String,
    pub body: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
    pub parents: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeBranch {
    pub name: String,
    pub commit_id: String,
    pub is_remote: bool,
    pub remote: Option<String>,
    pub upstream: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTag {
    pub name: String,
    pub commit_id: String,
    pub message: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeStash {
    pub index: usize,
    pub message: String,
    pub commit_id: String,
    pub timestamp: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeFileStatusEntry {
    pub path: String,
    pub staged: Option<String>,
    pub unstaged: Option<String>,
    pub conflicted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRepoSnapshot {
    pub path: String,
    pub name: String,
    pub remote_url: String,
    pub default_branch: String,
    pub current_branch: Option<String>,
    pub head_commit_id: Option<String>,
    pub commits: Vec<NativeCommit>,
    pub branches: Vec<NativeBranch>,
    pub tags: Vec<NativeTag>,
    pub stashes: Vec<NativeStash>,
    pub remotes: Vec<String>,
    pub statuses: Vec<NativeFileStatusEntry>,
    pub head_files: HashMap<String, String>,
    pub index_overrides: HashMap<String, Option<String>>,
    pub working_overrides: HashMap<String, Option<String>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGitCommandResult {
    pub ok: bool,
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub snapshot: Option<NativeRepoSnapshot>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCommitFileChange {
    pub path: String,
    pub status: String,
    pub old_content: String,
    pub new_content: String,
    pub additions: usize,
    pub deletions: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeFileHistoryEntry {
    pub id: String,
    pub short_id: String,
    pub summary: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
    pub additions: usize,
    pub deletions: usize,
}

fn read_small_utf8_file(full_path: &Path) -> Option<String> {
    let meta = fs::metadata(full_path).ok()?;
    if !meta.is_file() || meta.len() > 256_000 {
        return None;
    }
    let bytes = fs::read(full_path).ok()?;
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

fn read_blob_utf8(repo: &Repository, oid: git2::Oid) -> Option<String> {
    let blob = repo.find_blob(oid).ok()?;
    if blob.is_binary() || blob.size() > 256_000 {
        return None;
    }
    std::str::from_utf8(blob.content()).ok().map(|s| s.to_string())
}

pub fn inspect_local_repo(repo_path: &str) -> Result<NativeRepoSnapshot, String> {
    let path = Path::new(repo_path);
    let mut repo = Repository::open(path).map_err(|e| format!("Unable to open Git repo: {e}"))?;
    let canonical_root = repo
        .workdir()
        .map(|w| w.to_path_buf())
        .unwrap_or_else(|| path.to_path_buf());
    let normalized_path = canonical_root
        .to_string_lossy()
        .trim_end_matches(&['/', '\\'][..])
        .to_string();

    let name = canonical_root
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("repository")
        .to_string();

    let (current_branch, head_commit_id) = match repo.head() {
        Ok(head) => {
            let branch = if head.is_branch() {
                head.shorthand().map(|s| s.to_string())
            } else {
                None
            };
            let commit_id = head.target().map(|oid| oid.to_string());
            (branch, commit_id)
        }
        Err(_) => (None, None),
    };

    // Collect remotes and origin URL
    let remotes: Vec<String> = repo
        .remotes()
        .map(|arr| arr.iter().flatten().map(|s| s.to_string()).collect())
        .unwrap_or_default();
    let remote_url = repo
        .find_remote("origin")
        .ok()
        .and_then(|r| r.url().map(|u| u.to_string()))
        .or_else(|| {
            remotes.first().and_then(|name| {
                repo.find_remote(name)
                    .ok()
                    .and_then(|r| r.url().map(|u| u.to_string()))
            })
        })
        .unwrap_or_default();

    // Collect local and remote branches
    let mut branches = Vec::new();
    let mut default_branch = String::new();
    for branch_type in [BranchType::Local, BranchType::Remote] {
        if let Ok(iter) = repo.branches(Some(branch_type)) {
            for item in iter.flatten() {
                let (branch, btype) = item;
                if let (Ok(Some(bname)), Some(oid)) = (branch.name(), branch.get().target()) {
                    let is_remote = btype == BranchType::Remote;
                    if is_remote && bname.ends_with("/HEAD") {
                        continue;
                    }
                    let (remote, clean_name) = if is_remote {
                        let mut parts = bname.splitn(2, '/');
                        let r = parts.next().map(|s| s.to_string());
                        let n = parts.next().unwrap_or(bname).to_string();
                        (r, n)
                    } else {
                        (None, bname.to_string())
                    };
                    if !is_remote && (clean_name == "main" || clean_name == "master") && default_branch.is_empty() {
                        default_branch = clean_name.clone();
                    }
                    let upstream = if !is_remote {
                        branch
                            .upstream()
                            .ok()
                            .and_then(|u| u.name().ok().flatten().map(|s| s.to_string()))
                    } else {
                        None
                    };
                    branches.push(NativeBranch {
                        name: clean_name,
                        commit_id: oid.to_string(),
                        is_remote,
                        remote,
                        upstream,
                    });
                }
            }
        }
    }
    if default_branch.is_empty() {
        default_branch = current_branch
            .clone()
            .or_else(|| branches.iter().find(|b| !b.is_remote).map(|b| b.name.clone()))
            .unwrap_or_else(|| "main".to_string());
    }

    // Collect tags
    let mut tags = Vec::new();
    if let Ok(tag_names) = repo.tag_names(None) {
        for tag_name in tag_names.iter().flatten() {
            let ref_name = format!("refs/tags/{tag_name}");
            if let Ok(reference) = repo.find_reference(&ref_name) {
                if let Ok(obj) = reference.peel(git2::ObjectType::Commit) {
                    if let Some(commit) = obj.as_commit() {
                        let message = reference
                            .peel_to_tag()
                            .ok()
                            .and_then(|t| t.message().map(|m| m.trim().to_string()))
                            .filter(|m| !m.is_empty());
                        tags.push(NativeTag {
                            name: tag_name.to_string(),
                            commit_id: commit.id().to_string(),
                            message,
                            created_at: commit.time().seconds() * 1000,
                        });
                    }
                }
            }
        }
    }

    // Collect stashes
    let mut stashes = Vec::new();
    let _ = repo.stash_foreach(|index, message, oid| {
        stashes.push(NativeStash {
            index,
            message: message.to_string(),
            commit_id: oid.to_string(),
            timestamp: 0,
        });
        true
    });
    for s in &mut stashes {
        if let Ok(oid) = git2::Oid::from_str(&s.commit_id) {
            if let Ok(commit) = repo.find_commit(oid) {
                s.timestamp = commit.time().seconds() * 1000;
            }
        }
    }

    // Walk recent commits across all refs (topological + time order)
    let mut commits = Vec::new();
    if let Ok(mut revwalk) = repo.revwalk() {
        let _ = revwalk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME);
        let _ = revwalk.push_glob("refs/heads/*");
        let _ = revwalk.push_glob("refs/remotes/*");
        let _ = revwalk.push_glob("refs/tags/*");
        let _ = revwalk.push_head();

        for oid_res in revwalk.take(250) {
            if let Ok(oid) = oid_res {
                if let Ok(commit) = repo.find_commit(oid) {
                    let id = oid.to_string();
                    let short_id = id.chars().take(7).collect();
                    let summary = commit.summary().unwrap_or("").to_string();
                    let body = commit.body().unwrap_or("").trim().to_string();
                    let author = commit.author();
                    let author_name = author.name().unwrap_or("Author").to_string();
                    let author_email = author.email().unwrap_or("").to_string();
                    let timestamp = commit.time().seconds() * 1000;
                    let parents = commit.parent_ids().map(|p| p.to_string()).collect();

                    commits.push(NativeCommit {
                        id,
                        short_id,
                        summary,
                        body,
                        author_name,
                        author_email,
                        timestamp,
                        parents,
                    });
                }
            }
        }
    }

    // Collect working tree & index statuses via git2
    let mut status_opts = StatusOptions::new();
    status_opts
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(false);

    let mut statuses = Vec::new();
    let mut changed_paths = HashSet::new();
    if let Ok(stat_list) = repo.statuses(Some(&mut status_opts)) {
        for entry in stat_list.iter() {
            let st = entry.status();
            let Some(p) = entry.path() else { continue };
            let rel_path = p.replace('\\', "/");

            let staged = if st.contains(Status::INDEX_NEW) {
                Some("added".to_string())
            } else if st.contains(Status::INDEX_DELETED) {
                Some("deleted".to_string())
            } else if st.contains(Status::INDEX_MODIFIED) || st.contains(Status::INDEX_RENAMED) || st.contains(Status::INDEX_TYPECHANGE) {
                Some("modified".to_string())
            } else {
                None
            };

            let unstaged = if st.contains(Status::WT_NEW) {
                Some("added".to_string())
            } else if st.contains(Status::WT_DELETED) {
                Some("deleted".to_string())
            } else if st.contains(Status::WT_MODIFIED) || st.contains(Status::WT_RENAMED) || st.contains(Status::WT_TYPECHANGE) {
                Some("modified".to_string())
            } else {
                None
            };

            let conflicted = st.contains(Status::CONFLICTED);

            if staged.is_some() || unstaged.is_some() || conflicted {
                changed_paths.insert(rel_path.clone());
                statuses.push(NativeFileStatusEntry {
                    path: rel_path,
                    staged,
                    unstaged,
                    conflicted,
                });
            }
        }
    }

    // Build HEAD tree file snapshot (prioritizing changed files + up to 80 source files)
    let mut head_files = HashMap::new();
    if let Ok(head_ref) = repo.head() {
        if let Ok(tree) = head_ref.peel_to_tree() {
            // Always load HEAD version of any currently changed path so diffs are exact
            for rel in &changed_paths {
                if let Ok(entry) = tree.get_path(Path::new(rel)) {
                    if let Some(text) = read_blob_utf8(&repo, entry.id()) {
                        head_files.insert(rel.clone(), text);
                    }
                }
            }
            // Also preload up to 80 readable source files for instant preview
            let _ = tree.walk(git2::TreeWalkMode::PreOrder, |root, entry| {
                if head_files.len() >= 80 {
                    return git2::TreeWalkResult::Abort;
                }
                if entry.kind() == Some(git2::ObjectType::Blob) {
                    if let Some(fname) = entry.name() {
                        let rel_path = format!("{root}{fname}");
                        if !head_files.contains_key(&rel_path)
                            && !rel_path.contains("node_modules/")
                            && !rel_path.contains("target/")
                            && !rel_path.contains(".git/")
                        {
                            if let Some(text) = read_blob_utf8(&repo, entry.id()) {
                                head_files.insert(rel_path, text);
                            }
                        }
                    }
                }
                git2::TreeWalkResult::Ok
            });
        }
    }

    // Build delta-only staging index overrides (relative to HEAD) to avoid cloning all head_files
    let mut index_overrides: HashMap<String, Option<String>> = HashMap::new();
    if let Ok(index) = repo.index() {
        for st in &statuses {
            if let Some(ref staged_kind) = st.staged {
                if staged_kind == "deleted" {
                    index_overrides.insert(st.path.clone(), None);
                } else if let Some(entry) = index.get_path(Path::new(&st.path), 0) {
                    if let Some(text) = read_blob_utf8(&repo, entry.id) {
                        index_overrides.insert(st.path.clone(), Some(text));
                    }
                }
            }
        }
    }

    // Build delta-only working tree overrides (relative to staging index)
    let mut working_overrides: HashMap<String, Option<String>> = HashMap::new();
    for st in &statuses {
        if let Some(ref wt_kind) = st.unstaged {
            if wt_kind == "deleted" {
                working_overrides.insert(st.path.clone(), None);
            } else {
                let full_file = canonical_root.join(&st.path);
                if let Some(text) = read_small_utf8_file(&full_file) {
                    working_overrides.insert(st.path.clone(), Some(text));
                }
            }
        } else if st.conflicted {
            let full_file = canonical_root.join(&st.path);
            if let Some(text) = read_small_utf8_file(&full_file) {
                working_overrides.insert(st.path.clone(), Some(text));
            }
        }
    }

    Ok(NativeRepoSnapshot {
        path: normalized_path,
        name,
        remote_url,
        default_branch,
        current_branch,
        head_commit_id,
        commits,
        branches,
        tags,
        stashes,
        remotes,
        statuses,
        head_files,
        index_overrides,
        working_overrides,
    })
}

pub fn run_native_git_cli(
    repo_path: &str,
    args: &[String],
    refresh_snapshot: bool,
) -> Result<NativeGitCommandResult, String> {
    let dir = Path::new(repo_path);
    if !dir.exists() {
        return Err(format!("Repository directory does not exist: {repo_path}"));
    }

    let output = Command::new("git")
        .args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .map_err(|e| format!("Failed to invoke git CLI: {e}"))?;

    let exit_code = output.status.code().unwrap_or(-1);
    let ok = output.status.success();
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    let snapshot = if refresh_snapshot {
        inspect_local_repo(repo_path).ok()
    } else {
        None
    };

    Ok(NativeGitCommandResult {
        ok,
        exit_code,
        stdout,
        stderr,
        snapshot,
    })
}

fn derive_repo_folder_name(remote_url: &str) -> String {
    let trimmed = remote_url.trim().trim_end_matches('/').trim_end_matches(".git");
    let last = trimmed
        .rsplit(|c| c == '/' || c == ':')
        .next()
        .unwrap_or("repository")
        .trim();
    if last.is_empty() {
        "repository".to_string()
    } else {
        last.to_string()
    }
}

pub fn clone_native_git_repo_impl(
    remote_url: &str,
    dest_dir: &str,
    shallow: bool,
    sparse: bool,
) -> Result<NativeRepoSnapshot, String> {
    let url = remote_url.trim();
    if url.is_empty() {
        return Err("Remote repository URL is required.".to_string());
    }
    let raw_dest = dest_dir.trim();
    if raw_dest.is_empty() {
        return Err("Destination folder is required.".to_string());
    }

    // Expand leading ~/ to user's home directory
    let expanded_dest = if raw_dest == "~" || raw_dest.starts_with("~/") || raw_dest.starts_with("~\\") {
        if let Some(home) = dirs::home_dir() {
            let suffix = raw_dest.trim_start_matches('~').trim_start_matches(&['/', '\\'][..]);
            if suffix.is_empty() {
                home
            } else {
                home.join(suffix)
            }
        } else {
            Path::new(raw_dest).to_path_buf()
        }
    } else {
        Path::new(raw_dest).to_path_buf()
    };

    // If user picked an existing parent directory (e.g. ~/Projects/), clone into <parent>/<repo-name>
    let target = if expanded_dest.is_dir() && !expanded_dest.join(".git").exists() {
        let is_empty = fs::read_dir(&expanded_dest)
            .map(|mut rd| rd.next().is_none())
            .unwrap_or(false);
        if is_empty {
            expanded_dest
        } else {
            expanded_dest.join(derive_repo_folder_name(url))
        }
    } else {
        expanded_dest
    };

    if let Some(parent) = target.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let mut cmd = Command::new("git");
    cmd.arg("clone");
    if shallow {
        cmd.args(["--depth", "1"]);
    }
    if sparse {
        cmd.args(["--filter=blob:none", "--sparse"]);
    }
    cmd.arg("--").arg(url).arg(&target);

    let output = cmd
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .map_err(|e| format!("Failed to invoke git clone: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(if !stderr.is_empty() { stderr } else { stdout });
    }

    inspect_local_repo(&target.to_string_lossy())
}

pub fn init_native_git_repo_impl(
    dest_dir: &str,
    default_branch: Option<&str>,
) -> Result<NativeRepoSnapshot, String> {
    let raw_dest = dest_dir.trim();
    if raw_dest.is_empty() {
        return Err("Directory path is required.".to_string());
    }
    let target = if raw_dest == "~" || raw_dest.starts_with("~/") || raw_dest.starts_with("~\\") {
        if let Some(home) = dirs::home_dir() {
            let suffix = raw_dest.trim_start_matches('~').trim_start_matches(&['/', '\\'][..]);
            home.join(suffix)
        } else {
            Path::new(raw_dest).to_path_buf()
        }
    } else {
        Path::new(raw_dest).to_path_buf()
    };

    fs::create_dir_all(&target).map_err(|e| format!("Unable to create directory: {e}"))?;

    let branch = default_branch
        .map(|b| b.trim())
        .filter(|b| !b.is_empty())
        .unwrap_or("main");

    let output = Command::new("git")
        .args(["init", "-b", branch])
        .current_dir(&target)
        .output()
        .map_err(|e| format!("Failed to invoke git init: {e}"))?;

    if !output.status.success() {
        let fallback = Command::new("git")
            .arg("init")
            .current_dir(&target)
            .output()
            .map_err(|e| format!("Failed to invoke git init: {e}"))?;
        if !fallback.status.success() {
            return Err(String::from_utf8_lossy(&fallback.stderr).trim().to_string());
        }
    }

    inspect_local_repo(&target.to_string_lossy())
}

pub fn write_native_working_file_impl(
    repo_path: &str,
    rel_path: &str,
    content: &str,
) -> Result<NativeRepoSnapshot, String> {
    let clean = rel_path.trim().trim_start_matches('/');
    if clean.is_empty() || clean.contains("..") || clean.starts_with(".git/") {
        return Err("Invalid repository file path.".to_string());
    }
    let full = Path::new(repo_path).join(clean);
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create folder: {e}"))?;
    }
    fs::write(&full, content).map_err(|e| format!("Failed to write file: {e}"))?;
    inspect_local_repo(repo_path)
}

pub fn delete_native_working_file_impl(
    repo_path: &str,
    rel_path: &str,
) -> Result<NativeRepoSnapshot, String> {
    let clean = rel_path.trim().trim_start_matches('/');
    if clean.is_empty() || clean.contains("..") || clean.starts_with(".git/") {
        return Err("Invalid repository file path.".to_string());
    }
    let full = Path::new(repo_path).join(clean);
    if full.exists() {
        fs::remove_file(&full).map_err(|e| format!("Failed to delete file: {e}"))?;
    }
    inspect_local_repo(repo_path)
}

pub fn inspect_commit_changes(
    repo_path: &str,
    commit_id: &str,
) -> Result<Vec<NativeCommitFileChange>, String> {
    let repo = Repository::open(Path::new(repo_path))
        .map_err(|e| format!("Unable to open Git repo: {e}"))?;
    let oid = git2::Oid::from_str(commit_id).map_err(|e| format!("Invalid commit SHA: {e}"))?;
    let commit = repo
        .find_commit(oid)
        .map_err(|e| format!("Commit not found: {e}"))?;
    let tree = commit.tree().map_err(|e| format!("Commit tree error: {e}"))?;
    let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());

    let diff = repo
        .diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), None)
        .map_err(|e| format!("Diff failed: {e}"))?;

    let mut changes = Vec::new();
    for idx in 0..diff.deltas().len() {
        if changes.len() >= 120 {
            break;
        }
        let Some(delta) = diff.get_delta(idx) else {
            continue;
        };
        let path = delta
            .new_file()
            .path()
            .or_else(|| delta.old_file().path())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if path.is_empty() {
            continue;
        }
        let status = match delta.status() {
            git2::Delta::Added => "added",
            git2::Delta::Deleted => "deleted",
            _ => "modified",
        }
        .to_string();

        let old_content = if !delta.old_file().id().is_zero() {
            read_blob_utf8(&repo, delta.old_file().id()).unwrap_or_default()
        } else {
            String::new()
        };
        let new_content = if !delta.new_file().id().is_zero() {
            read_blob_utf8(&repo, delta.new_file().id()).unwrap_or_default()
        } else {
            String::new()
        };

        let mut additions = 0usize;
        let mut deletions = 0usize;
        if let Ok(Some(patch)) = git2::Patch::from_diff(&diff, idx) {
            if let Ok((_, adds, dels)) = patch.line_stats() {
                additions = adds;
                deletions = dels;
            }
        }

        changes.push(NativeCommitFileChange {
            path,
            status,
            old_content,
            new_content,
            additions,
            deletions,
        });
    }

    Ok(changes)
}

pub fn inspect_ref_files(
    repo_path: &str,
    git_ref: &str,
) -> Result<HashMap<String, String>, String> {
    let repo = Repository::open(Path::new(repo_path))
        .map_err(|e| format!("Unable to open Git repo: {e}"))?;
    let obj = repo
        .revparse_single(git_ref)
        .map_err(|e| format!("Unable to resolve ref '{git_ref}': {e}"))?;
    let tree = obj
        .peel_to_tree()
        .map_err(|e| format!("Unable to load tree for '{git_ref}': {e}"))?;

    let mut files = HashMap::new();
    let _ = tree.walk(git2::TreeWalkMode::PreOrder, |root, entry| {
        if files.len() >= 180 {
            return git2::TreeWalkResult::Abort;
        }
        if entry.kind() == Some(git2::ObjectType::Blob) {
            if let Some(fname) = entry.name() {
                let rel_path = format!("{root}{fname}");
                if !rel_path.contains("node_modules/") && !rel_path.contains("target/") {
                    if let Some(text) = read_blob_utf8(&repo, entry.id()) {
                        files.insert(rel_path, text);
                    }
                }
            }
        }
        git2::TreeWalkResult::Ok
    });

    Ok(files)
}

pub fn read_global_git_identity() -> (String, String) {
    if let Ok(cfg) = git2::Config::open_default() {
        let name = cfg.get_string("user.name").unwrap_or_default();
        let email = cfg.get_string("user.email").unwrap_or_default();
        return (name, email);
    }
    (String::new(), String::new())
}

pub fn inspect_file_history(
    repo_path: &str,
    rel_file_path: &str,
) -> Result<Vec<NativeFileHistoryEntry>, String> {
    let repo = Repository::open(Path::new(repo_path))
        .map_err(|e| format!("Unable to open Git repo: {e}"))?;
    let mut revwalk = repo.revwalk().map_err(|e| format!("Revwalk failed: {e}"))?;
    revwalk
        .set_sorting(Sort::TIME)
        .map_err(|e| e.to_string())?;
    let _ = revwalk.push_head();

    let mut entries = Vec::new();
    let mut diff_opts = git2::DiffOptions::new();
    diff_opts.pathspec(rel_file_path);

    for oid_res in revwalk.take(300) {
        if entries.len() >= 60 {
            break;
        }
        if let Ok(oid) = oid_res {
            if let Ok(commit) = repo.find_commit(oid) {
                let tree = match commit.tree() {
                    Ok(t) => t,
                    Err(_) => continue,
                };
                let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());
                if let Ok(diff) = repo.diff_tree_to_tree(
                    parent_tree.as_ref(),
                    Some(&tree),
                    Some(&mut diff_opts),
                ) {
                    if let Ok(stats) = diff.stats() {
                        if stats.files_changed() > 0 {
                            let id = oid.to_string();
                            let short_id = id.chars().take(7).collect();
                            let author = commit.author();
                            entries.push(NativeFileHistoryEntry {
                                id,
                                short_id,
                                summary: commit.summary().unwrap_or("").to_string(),
                                author_name: author.name().unwrap_or("Author").to_string(),
                                author_email: author.email().unwrap_or("").to_string(),
                                timestamp: commit.time().seconds() * 1000,
                                additions: stats.insertions(),
                                deletions: stats.deletions(),
                            });
                        }
                    }
                }
            }
        }
    }

    Ok(entries)
}

fn collect_folder_files_recursive(
    root: &Path,
    dir: &Path,
    out: &mut HashMap<String, String>,
    limit: usize,
) {
    if out.len() >= limit {
        return;
    }
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        if out.len() >= limit {
            break;
        }
        let path = entry.path();
        let fname = entry.file_name().to_string_lossy().to_string();
        if fname == ".git" || fname == "node_modules" || fname == "target" || fname == "dist" {
            continue;
        }
        if path.is_dir() {
            collect_folder_files_recursive(root, &path, out, limit);
        } else if path.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if let Some(text) = read_small_utf8_file(&path) {
                    out.insert(rel_str, text);
                }
            }
        }
    }
}

pub fn read_folder_text_files(dir_path: &str, max_files: usize) -> Result<HashMap<String, String>, String> {
    let root = Path::new(dir_path);
    if !root.is_dir() {
        return Err(format!("Selected path is not a folder: {dir_path}"));
    }
    let mut files = HashMap::new();
    collect_folder_files_recursive(root, root, &mut files, max_files.clamp(1, 120));
    Ok(files)
}

