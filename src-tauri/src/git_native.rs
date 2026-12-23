use git2::{BranchType, Repository, Sort};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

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
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRepoSnapshot {
    pub path: String,
    pub name: String,
    pub current_branch: Option<String>,
    pub head_commit_id: Option<String>,
    pub commits: Vec<NativeCommit>,
    pub branches: Vec<NativeBranch>,
    pub remotes: Vec<String>,
    pub working_files: HashMap<String, String>,
}

pub fn inspect_local_repo(repo_path: &str) -> Result<NativeRepoSnapshot, String> {
    let path = Path::new(repo_path);
    let repo = Repository::open(path).map_err(|e| format!("Unable to open Git repo: {e}"))?;

    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("repository")
        .to_string();

    let head = repo.head().ok();
    let current_branch = head
        .as_ref()
        .and_then(|h| if h.is_branch() { h.shorthand().map(|s| s.to_string()) } else { None });
    let head_commit_id = head
        .as_ref()
        .and_then(|h| h.target())
        .map(|oid| oid.to_string());

    // Collect local and remote branches
    let mut branches = Vec::new();
    for branch_type in [BranchType::Local, BranchType::Remote] {
        if let Ok(iter) = repo.branches(Some(branch_type)) {
            for item in iter.flatten() {
                let (branch, btype) = item;
                if let (Ok(Some(bname)), Some(oid)) = (branch.name(), branch.get().target()) {
                    let is_remote = btype == BranchType::Remote;
                    let (remote, clean_name) = if is_remote {
                        let mut parts = bname.splitn(2, '/');
                        let r = parts.next().map(|s| s.to_string());
                        let n = parts.next().unwrap_or(bname).to_string();
                        (r, n)
                    } else {
                        (None, bname.to_string())
                    };
                    branches.push(NativeBranch {
                        name: clean_name,
                        commit_id: oid.to_string(),
                        is_remote,
                        remote,
                    });
                }
            }
        }
    }

    // Collect remotes
    let remotes = repo
        .remotes()
        .map(|arr| arr.iter().flatten().map(|s| s.to_string()).collect())
        .unwrap_or_default();

    // Walk recent commits across all refs (topological + time order)
    let mut revwalk = repo.revwalk().map_err(|e| format!("Revwalk failed: {e}"))?;
    revwalk
        .set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
        .map_err(|e| e.to_string())?;
    let _ = revwalk.push_glob("refs/heads/*");
    let _ = revwalk.push_glob("refs/remotes/*");
    let _ = revwalk.push_head();

    let mut commits = Vec::new();
    for oid_res in revwalk.take(100) {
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

    // Read small UTF-8 files from HEAD tree for instant inspection
    let mut working_files = HashMap::new();
    if let Ok(head_ref) = repo.head() {
        if let Ok(tree) = head_ref.peel_to_tree() {
            let _ = tree.walk(git2::TreeWalkMode::PreOrder, |root, entry| {
                if working_files.len() >= 40 {
                    return git2::TreeWalkResult::Abort;
                }
                if entry.kind() == Some(git2::ObjectType::Blob) {
                    if let Some(name) = entry.name() {
                        let rel_path = format!("{root}{name}");
                        if !rel_path.contains("node_modules/") && !rel_path.contains("target/") {
                            if let Ok(blob) = repo.find_blob(entry.id()) {
                                if !blob.is_binary() && blob.size() < 64_000 {
                                    if let Ok(text) = std::str::from_utf8(blob.content()) {
                                        working_files.insert(rel_path, text.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
                git2::TreeWalkResult::Ok
            });
        }
    }

    Ok(NativeRepoSnapshot {
        path: repo_path.to_string(),
        name,
        current_branch,
        head_commit_id,
        commits,
        branches,
        remotes,
        working_files,
    })
}

pub fn read_global_git_identity() -> (String, String) {
    if let Ok(cfg) = git2::Config::open_default() {
        let name = cfg.get_string("user.name").unwrap_or_default();
        let email = cfg.get_string("user.email").unwrap_or_default();
        return (name, email);
    }
    (String::new(), String::new())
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

    for oid_res in revwalk.take(250) {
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
