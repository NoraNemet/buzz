//! Fork-local filesystem bridge for the channel file viewer (`flowstart-files`).
//!
//! The desktop app has no `tauri-plugin-fs`, which is deliberate: these
//! commands are the only filesystem surface the webview can reach, so reads can
//! be sandboxed to folders the user explicitly picked.
//!
//! # Security model
//!
//! The frontend supplies `root` on every call, and the webview renders
//! relay-controlled markdown, so `root` is untrusted input and must be
//! validated rather than believed. Two independent checks apply:
//!
//! 1. **Root allowlist.** [`flowstart_pick_folder`] is the only way a directory
//!    enters `flowstart-file-roots.json`. Every read command rejects a `root`
//!    that is not listed. The root is re-canonicalized on each call, so a path
//!    component that later becomes a symlink cannot smuggle in a new target.
//! 2. **Path sandbox.** `rel_path` may not be absolute and may not contain a
//!    `..` component. The joined path is canonicalized *after* joining and must
//!    still be contained by the canonical root — which closes symlink escapes.
//!    Containment uses [`Path::starts_with`], which compares whole components,
//!    so a root of `/a/proj` does not admit `/a/project-secrets`.
//!
//! Deleting this module and its registration in `mod.rs` / `lib.rs` removes the
//! entire filesystem surface again.

use std::collections::BTreeSet;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine as _;
use serde::Serialize;
use tauri::{AppHandle, Manager};

/// Largest text payload returned inline. Longer files come back truncated with
/// `truncated: true` so the viewer can show a banner.
const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;

/// Largest non-UTF-8 payload returned as base64.
///
/// Binary content is never truncated: a partial base64 stream is corrupt rather
/// than merely incomplete, so an oversized image would decode to a broken
/// picture instead of showing a "too large" state. Past this cap the command
/// returns metadata only (`encoding: "none"`).
const MAX_BINARY_BYTES: usize = 8 * 1024 * 1024;

/// File name of the root allowlist inside the app data directory.
const ROOTS_FILE: &str = "flowstart-file-roots.json";

/// One entry in a directory listing.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryDto {
    /// File or directory name, without any parent path.
    pub name: String,
    /// Path relative to the bound root, using `/` separators.
    pub rel_path: String,
    /// Either `"file"` or `"dir"`.
    pub kind: String,
    /// Size in bytes; `None` for directories.
    pub size_bytes: Option<u64>,
    /// Last-modified time in milliseconds since the Unix epoch, when available.
    pub modified_ms: Option<u64>,
}

/// Contents of a single file.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileContentDto {
    /// Path relative to the bound root, using `/` separators.
    pub rel_path: String,
    /// `"utf-8"` for text, `"base64"` for binary, `"none"` when the file
    /// exceeded [`MAX_BINARY_BYTES`] and only metadata was returned.
    pub encoding: String,
    /// The payload, or an empty string when `encoding` is `"none"`.
    pub content: String,
    /// Full size of the file on disk, regardless of what was returned.
    pub bytes: u64,
    /// Whether `content` is a prefix of the file. Only ever true for `"utf-8"`.
    pub truncated: bool,
    /// MIME type inferred from the file extension, when recognized.
    pub content_type: Option<String>,
}

/// Existence and metadata probe, used by the clickable file-path chips.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StatDto {
    /// Whether the path resolves to something inside the root.
    pub exists: bool,
    /// `"file"`, `"dir"`, or `None` when the path does not exist.
    pub kind: Option<String>,
    /// Size in bytes for files.
    pub size_bytes: Option<u64>,
    /// Last-modified time in milliseconds since the Unix epoch, when available.
    pub modified_ms: Option<u64>,
}

/// Reject a `rel_path` that could escape the root before it is ever joined.
///
/// Absolute paths are refused outright (joining them would replace the root),
/// as is any `..` component. `.` components are allowed and ignored.
fn validate_rel_path(rel_path: &str) -> Result<PathBuf, String> {
    let candidate = Path::new(rel_path);
    if candidate.is_absolute() {
        return Err("path must be relative to the bound folder".to_string());
    }

    let mut normalized = PathBuf::new();
    for component in candidate.components() {
        match component {
            Component::Normal(part) => normalized.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("path escapes the bound folder".to_string());
            }
        }
    }
    Ok(normalized)
}

/// Resolve `rel_path` inside `root`, returning `None` when it does not exist.
///
/// `root` must already be canonical. The join is canonicalized before the
/// containment check so that a symlink pointing outside the root is caught.
fn resolve_optional(root: &Path, rel_path: &str) -> Result<Option<PathBuf>, String> {
    let relative = validate_rel_path(rel_path)?;
    let joined = root.join(relative);

    match joined.canonicalize() {
        Ok(resolved) => {
            if resolved.starts_with(root) {
                Ok(Some(resolved))
            } else {
                Err("path escapes the bound folder".to_string())
            }
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("resolve path: {error}")),
    }
}

/// Resolve `rel_path` inside `root`, failing when it does not exist.
fn resolve_within_root(root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    resolve_optional(root, rel_path)?.ok_or_else(|| "file not found".to_string())
}

/// Express `path` relative to `root` using `/` separators.
fn relative_display(root: &Path, path: &Path) -> String {
    let tail = path.strip_prefix(root).unwrap_or(path);
    tail.components()
        .filter_map(|component| match component {
            Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

/// Milliseconds since the Unix epoch for a file's modified time.
fn modified_ms(metadata: &std::fs::Metadata) -> Option<u64> {
    let modified = metadata.modified().ok()?;
    let since_epoch = modified.duration_since(UNIX_EPOCH).ok()?;
    u64::try_from(since_epoch.as_millis()).ok()
}

/// Best-effort MIME type from a file extension.
///
/// Only the `image/*` answers are load-bearing (they decide whether the viewer
/// offers a preview); the rest are advisory.
fn content_type_for(path: &Path) -> Option<String> {
    let extension = path.extension()?.to_string_lossy().to_lowercase();
    let mime = match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "pdf" => "application/pdf",
        "json" => "application/json",
        "md" => "text/markdown",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "csv" => "text/csv",
        "txt" | "log" => "text/plain",
        _ => return None,
    };
    Some(mime.to_string())
}

/// Path to the allowlist file inside the app data directory.
fn roots_file(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("resolve app data dir: {error}"))?;
    Ok(data_dir.join(ROOTS_FILE))
}

/// Read the set of allowed roots. A missing or unreadable file is an empty set,
/// which fails closed: every read command then rejects its `root`.
fn read_roots(app: &AppHandle) -> BTreeSet<PathBuf> {
    let Ok(path) = roots_file(app) else {
        return BTreeSet::new();
    };
    let Ok(raw) = std::fs::read_to_string(path) else {
        return BTreeSet::new();
    };
    let parsed: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    parsed.into_iter().map(PathBuf::from).collect()
}

/// Persist the set of allowed roots.
fn write_roots(app: &AppHandle, roots: &BTreeSet<PathBuf>) -> Result<(), String> {
    let path = roots_file(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("create app data dir: {error}"))?;
    }
    let listed: Vec<String> = roots
        .iter()
        .map(|root| root.to_string_lossy().into_owned())
        .collect();
    let encoded =
        serde_json::to_string_pretty(&listed).map_err(|error| format!("encode roots: {error}"))?;
    std::fs::write(path, encoded).map_err(|error| format!("write roots: {error}"))
}

/// Canonicalize `root` and confirm it is on the allowlist.
///
/// Re-canonicalizing on every call is deliberate — a stored root whose parent
/// later becomes a symlink must not silently start resolving somewhere else.
fn ensure_root_allowed(app: &AppHandle, root: &str) -> Result<PathBuf, String> {
    let canonical = Path::new(root)
        .canonicalize()
        .map_err(|error| format!("bound folder is unavailable: {error}"))?;
    if !read_roots(app).contains(&canonical) {
        return Err("folder is not an allowed root".to_string());
    }
    Ok(canonical)
}

/// Prompt for a folder and add it to the allowlist.
///
/// Returns `None` when the user cancels. This is the only way a directory
/// becomes readable by the other commands in this module.
#[tauri::command]
pub async fn flowstart_pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |picked| {
        let _ = tx.send(picked);
    });

    let Some(picked) = rx.await.map_err(|_| "dialog cancelled".to_string())? else {
        return Ok(None);
    };
    let path = picked.as_path().ok_or("invalid folder path")?.to_path_buf();
    let canonical = path
        .canonicalize()
        .map_err(|error| format!("resolve folder: {error}"))?;

    let mut roots = read_roots(&app);
    roots.insert(canonical.clone());
    write_roots(&app, &roots)?;

    Ok(Some(canonical.to_string_lossy().into_owned()))
}

/// Drop a root from the allowlist once its last channel binding is removed.
#[tauri::command]
pub async fn flowstart_forget_root(app: AppHandle, root: String) -> Result<(), String> {
    let mut roots = read_roots(&app);
    // Compare against both the raw and canonical forms so a root whose folder
    // has since been deleted (canonicalize fails) can still be forgotten.
    let raw = PathBuf::from(&root);
    let canonical = raw.canonicalize().ok();
    roots.remove(&raw);
    if let Some(canonical) = canonical {
        roots.remove(&canonical);
    }
    write_roots(&app, &roots)
}

/// List the immediate children of `rel_path` inside `root`.
///
/// Directories sort before files, then case-insensitively by name. Entries that
/// cannot be read are skipped rather than failing the whole listing.
#[tauri::command]
pub async fn flowstart_list_dir(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<Vec<DirEntryDto>, String> {
    let root = ensure_root_allowed(&app, &root)?;
    let dir = resolve_within_root(&root, &rel_path)?;
    list_dir_at(&root, &dir)
}

/// Listing implementation, split out so tests can exercise it without Tauri.
fn list_dir_at(root: &Path, dir: &Path) -> Result<Vec<DirEntryDto>, String> {
    let reader = std::fs::read_dir(dir).map_err(|error| format!("read directory: {error}"))?;

    let mut entries = Vec::new();
    for entry in reader.flatten() {
        let path = entry.path();
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let is_dir = metadata.is_dir();
        entries.push(DirEntryDto {
            name: entry.file_name().to_string_lossy().into_owned(),
            rel_path: relative_display(root, &path),
            kind: if is_dir { "dir" } else { "file" }.to_string(),
            size_bytes: if is_dir { None } else { Some(metadata.len()) },
            modified_ms: modified_ms(&metadata),
        });
    }

    entries.sort_by(|left, right| {
        let by_kind = (left.kind == "file").cmp(&(right.kind == "file"));
        by_kind.then_with(|| {
            left.name
                .to_lowercase()
                .cmp(&right.name.to_lowercase())
                .then_with(|| left.name.cmp(&right.name))
        })
    });
    Ok(entries)
}

/// Read a single file, applying the text and binary size caps.
#[tauri::command]
pub async fn flowstart_read_file(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<FileContentDto, String> {
    let root = ensure_root_allowed(&app, &root)?;
    let path = resolve_within_root(&root, &rel_path)?;
    read_file_at(&root, &path)
}

/// Read implementation, split out so tests can exercise it without Tauri.
fn read_file_at(root: &Path, path: &Path) -> Result<FileContentDto, String> {
    let metadata = std::fs::metadata(path).map_err(|error| format!("stat file: {error}"))?;
    if metadata.is_dir() {
        return Err("path is a directory".to_string());
    }

    let bytes_on_disk = metadata.len();
    let rel_path = relative_display(root, path);
    let content_type = content_type_for(path);

    // Oversized files are reported without a payload: truncating binary content
    // would hand the viewer a corrupt byte stream.
    if bytes_on_disk > MAX_BINARY_BYTES as u64 {
        return Ok(FileContentDto {
            rel_path,
            encoding: "none".to_string(),
            content: String::new(),
            bytes: bytes_on_disk,
            truncated: false,
            content_type,
        });
    }

    let raw = std::fs::read(path).map_err(|error| format!("read file: {error}"))?;
    match String::from_utf8(raw) {
        Ok(mut text) => {
            let truncated = text.len() > MAX_TEXT_BYTES;
            if truncated {
                let mut end = MAX_TEXT_BYTES;
                while end > 0 && !text.is_char_boundary(end) {
                    end -= 1;
                }
                text.truncate(end);
            }
            Ok(FileContentDto {
                rel_path,
                encoding: "utf-8".to_string(),
                content: text,
                bytes: bytes_on_disk,
                truncated,
                content_type,
            })
        }
        Err(error) => Ok(FileContentDto {
            rel_path,
            encoding: "base64".to_string(),
            content: base64::engine::general_purpose::STANDARD.encode(error.as_bytes()),
            bytes: bytes_on_disk,
            truncated: false,
            content_type,
        }),
    }
}

/// Probe whether `rel_path` exists inside `root`.
///
/// A path that does not exist is reported as `exists: false` rather than an
/// error, since the file-path chips probe speculatively.
#[tauri::command]
pub async fn flowstart_stat(
    app: AppHandle,
    root: String,
    rel_path: String,
) -> Result<StatDto, String> {
    let root = ensure_root_allowed(&app, &root)?;
    let Some(path) = resolve_optional(&root, &rel_path)? else {
        return Ok(StatDto {
            exists: false,
            kind: None,
            size_bytes: None,
            modified_ms: None,
        });
    };
    let metadata = std::fs::metadata(&path).map_err(|error| format!("stat path: {error}"))?;
    let is_dir = metadata.is_dir();
    Ok(StatDto {
        exists: true,
        kind: Some(if is_dir { "dir" } else { "file" }.to_string()),
        size_bytes: if is_dir { None } else { Some(metadata.len()) },
        modified_ms: modified_ms(&metadata),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `TempDir` paths go through `/var` on macOS, which is a symlink to
    /// `/private/var`; the root must be canonical for containment to hold.
    fn temp_root() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("create temp dir");
        let root = dir.path().canonicalize().expect("canonicalize temp dir");
        (dir, root)
    }

    #[test]
    fn rejects_parent_traversal() {
        let (_guard, root) = temp_root();
        let error = resolve_optional(&root, "../secrets.txt").unwrap_err();
        assert!(error.contains("escapes"), "unexpected error: {error}");
    }

    #[test]
    fn rejects_nested_parent_traversal() {
        let (_guard, root) = temp_root();
        let error = resolve_optional(&root, "src/../../secrets.txt").unwrap_err();
        assert!(error.contains("escapes"), "unexpected error: {error}");
    }

    #[test]
    fn rejects_absolute_paths() {
        let (_guard, root) = temp_root();
        let error = resolve_optional(&root, "/etc/passwd").unwrap_err();
        assert!(error.contains("relative"), "unexpected error: {error}");
    }

    #[test]
    fn allows_current_dir_components() {
        let (_guard, root) = temp_root();
        std::fs::write(root.join("a.txt"), "hi").expect("write file");
        let resolved = resolve_optional(&root, "./a.txt").expect("resolve");
        assert_eq!(resolved, Some(root.join("a.txt")));
    }

    #[test]
    fn missing_paths_resolve_to_none() {
        let (_guard, root) = temp_root();
        assert_eq!(resolve_optional(&root, "nope.txt").expect("resolve"), None);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escape() {
        let (_guard, root) = temp_root();
        let (_outside_guard, outside) = temp_root();
        let secret = outside.join("secret.txt");
        std::fs::write(&secret, "classified").expect("write secret");
        std::os::unix::fs::symlink(&secret, root.join("link.txt")).expect("symlink");

        let error = resolve_optional(&root, "link.txt").unwrap_err();
        assert!(error.contains("escapes"), "unexpected error: {error}");
    }

    #[test]
    fn containment_compares_whole_components() {
        // A string-prefix check would let `/…/proj` admit `/…/project-secrets`.
        let (_guard, base) = temp_root();
        let root = base.join("proj");
        let sibling = base.join("project-secrets");
        std::fs::create_dir(&root).expect("create root");
        std::fs::create_dir(&sibling).expect("create sibling");
        std::fs::write(sibling.join("keys.txt"), "shh").expect("write");

        assert!(
            !sibling.starts_with(&root),
            "component-wise containment must reject a sibling sharing a name prefix"
        );
        let error = resolve_optional(&root, "../project-secrets/keys.txt").unwrap_err();
        assert!(error.contains("escapes"), "unexpected error: {error}");
    }

    #[test]
    fn reads_utf8_text_untruncated() {
        let (_guard, root) = temp_root();
        let path = root.join("hello.txt");
        std::fs::write(&path, "hello world").expect("write");

        let dto = read_file_at(&root, &path).expect("read");
        assert_eq!(dto.encoding, "utf-8");
        assert_eq!(dto.content, "hello world");
        assert!(!dto.truncated);
        assert_eq!(dto.bytes, 11);
        assert_eq!(dto.rel_path, "hello.txt");
    }

    #[test]
    fn truncates_oversized_text_at_a_char_boundary() {
        let (_guard, root) = temp_root();
        let path = root.join("big.txt");
        // Multi-byte characters so a naive byte cut would split one.
        let body = "é".repeat(MAX_TEXT_BYTES);
        std::fs::write(&path, &body).expect("write");

        let dto = read_file_at(&root, &path).expect("read");
        assert_eq!(dto.encoding, "utf-8");
        assert!(dto.truncated);
        assert!(dto.content.len() <= MAX_TEXT_BYTES);
        // The payload must still be valid UTF-8 that round-trips.
        assert!(body.starts_with(&dto.content));
    }

    #[test]
    fn encodes_binary_as_base64_without_truncating() {
        let (_guard, root) = temp_root();
        let path = root.join("blob.bin");
        let bytes = vec![0xF0, 0x9F, 0x00, 0xFF, 0xFE];
        std::fs::write(&path, &bytes).expect("write");

        let dto = read_file_at(&root, &path).expect("read");
        assert_eq!(dto.encoding, "base64");
        assert!(!dto.truncated, "base64 payloads must never be truncated");
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(&dto.content)
            .expect("decode base64");
        assert_eq!(decoded, bytes);
    }

    #[test]
    fn reports_metadata_only_past_the_binary_cap() {
        let (_guard, root) = temp_root();
        let path = root.join("huge.bin");
        let bytes = vec![0u8; MAX_BINARY_BYTES + 1];
        std::fs::write(&path, &bytes).expect("write");

        let dto = read_file_at(&root, &path).expect("read");
        assert_eq!(dto.encoding, "none");
        assert!(dto.content.is_empty());
        assert!(!dto.truncated);
        assert_eq!(dto.bytes, MAX_BINARY_BYTES as u64 + 1);
        // The third `encoding` variant, checked on the wire while the file
        // that produces it is already on disk.
        let json = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(json["encoding"], "none");
    }

    #[test]
    fn rejects_reading_a_directory() {
        let (_guard, root) = temp_root();
        let dir = root.join("sub");
        std::fs::create_dir(&dir).expect("create dir");
        assert!(read_file_at(&root, &dir).is_err());
    }

    #[test]
    fn lists_directories_before_files() {
        let (_guard, root) = temp_root();
        std::fs::write(root.join("b.txt"), "b").expect("write");
        std::fs::write(root.join("A.txt"), "a").expect("write");
        std::fs::create_dir(root.join("zed")).expect("create dir");

        let entries = list_dir_at(&root, &root).expect("list");
        let names: Vec<&str> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, vec!["zed", "A.txt", "b.txt"]);
        assert_eq!(entries[0].kind, "dir");
        assert_eq!(entries[1].kind, "file");
        assert_eq!(entries[0].size_bytes, None);
        assert_eq!(entries[1].size_bytes, Some(1));
    }

    #[test]
    fn nested_rel_paths_use_forward_slashes() {
        let (_guard, root) = temp_root();
        let nested = root.join("src").join("ui");
        std::fs::create_dir_all(&nested).expect("create dirs");
        std::fs::write(nested.join("App.tsx"), "x").expect("write");

        let entries = list_dir_at(&root, &nested).expect("list");
        assert_eq!(entries[0].rel_path, "src/ui/App.tsx");
    }

    // The e2e suite uses a fork-local `MockFileSource` and never crosses
    // `invoke`, so nothing else checks that these payloads match the TypeScript
    // interfaces. Serde defaults to snake_case; without the `rename_all`
    // attributes every field would arrive as `undefined` in a green test run.
    //
    // The string-valued fields are checked against the exact literals the
    // TypeScript unions accept, not just for presence. `kind`, `encoding`, and
    // `contentType` are stringly typed on both sides, so a typo in one of them
    // type-checks in Rust, type-checks in TypeScript, and shows up only as a
    // viewer that renders a text file as an unopenable binary at runtime.
    #[test]
    fn dir_entry_serializes_camel_case_keys() {
        let json = serde_json::to_value(DirEntryDto {
            name: "App.tsx".to_string(),
            rel_path: "src/App.tsx".to_string(),
            kind: "file".to_string(),
            size_bytes: Some(12),
            modified_ms: Some(1700),
        })
        .expect("serialize");
        let object = json.as_object().expect("object");
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            vec!["kind", "modifiedMs", "name", "relPath", "sizeBytes"]
        );
        assert_eq!(object["kind"], "file");
        assert_eq!(object["name"], "App.tsx");
        assert_eq!(object["relPath"], "src/App.tsx");
    }

    /// `kind` is the one `DirEntryDto` field the frontend branches on, and
    /// `"dir"` is the variant the camel-case test above does not carry.
    #[test]
    fn dir_entry_kind_matches_the_typescript_union() {
        let (_guard, root) = temp_root();
        std::fs::create_dir(root.join("src")).expect("create dir");
        std::fs::write(root.join("a.txt"), "a").expect("write");

        let entries = list_dir_at(&root, &root).expect("list");
        let kinds: Vec<serde_json::Value> = entries
            .iter()
            .map(|entry| serde_json::to_value(entry).expect("serialize")["kind"].clone())
            .collect();
        assert_eq!(kinds, vec!["dir", "file"]);
    }

    #[test]
    fn file_content_serializes_camel_case_keys() {
        let json = serde_json::to_value(FileContentDto {
            rel_path: "a.txt".to_string(),
            encoding: "utf-8".to_string(),
            content: "hi".to_string(),
            bytes: 2,
            truncated: false,
            content_type: Some("text/plain".to_string()),
        })
        .expect("serialize");
        let object = json.as_object().expect("object");
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            vec![
                "bytes",
                "content",
                "contentType",
                "encoding",
                "relPath",
                "truncated"
            ]
        );
        assert_eq!(object["encoding"], "utf-8");
        assert_eq!(object["contentType"], "text/plain");
        assert_eq!(object["relPath"], "a.txt");
    }

    /// The other two `encoding` variants, read out of real files rather than
    /// hand-built, so the literals in `read_file_at` are the ones under test.
    #[test]
    fn file_content_encodings_match_the_typescript_union() {
        let (_guard, root) = temp_root();

        let text = root.join("a.txt");
        std::fs::write(&text, "hi").expect("write");
        let text_json =
            serde_json::to_value(read_file_at(&root, &text).expect("read")).expect("serialize");
        assert_eq!(text_json["encoding"], "utf-8");

        let binary = root.join("a.bin");
        std::fs::write(&binary, [0xff, 0xfe, 0x00]).expect("write");
        let binary_json =
            serde_json::to_value(read_file_at(&root, &binary).expect("read")).expect("serialize");
        assert_eq!(binary_json["encoding"], "base64");
    }

    #[test]
    fn stat_serializes_camel_case_keys() {
        let json = serde_json::to_value(StatDto {
            exists: true,
            kind: Some("file".to_string()),
            size_bytes: Some(3),
            modified_ms: None,
        })
        .expect("serialize");
        let object = json.as_object().expect("object");
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(keys, vec!["exists", "kind", "modifiedMs", "sizeBytes"]);
        assert_eq!(object["exists"], true);
        assert_eq!(object["kind"], "file");
        assert_eq!(object["modifiedMs"], serde_json::Value::Null);
    }

    /// The chip existence probe rejects anything whose `kind` is not exactly
    /// `"file"`, so `"dir"` has to survive serialization spelled that way.
    #[test]
    fn stat_dir_kind_matches_the_typescript_union() {
        let json = serde_json::to_value(StatDto {
            exists: true,
            kind: Some("dir".to_string()),
            size_bytes: None,
            modified_ms: None,
        })
        .expect("serialize");
        assert_eq!(json["kind"], "dir");
        assert_eq!(json["sizeBytes"], serde_json::Value::Null);
    }

    #[test]
    fn infers_image_content_types() {
        assert_eq!(
            content_type_for(Path::new("a/b/logo.PNG")),
            Some("image/png".to_string())
        );
        assert_eq!(content_type_for(Path::new("notes")), None);
    }
}
