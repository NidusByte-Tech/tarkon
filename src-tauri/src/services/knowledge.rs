//! Local knowledge sources for "chat with your documents".
//!
//! The user adds text files or folders; their text is chunked and stored in
//! `app-data/knowledge/index.json`. Questions are matched with BM25 keyword scoring
//! (`domain::knowledge`), so nothing leaves the machine and no embedding model is needed.
//! Document contents are never logged.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::knowledge::{bm25_rank, chunk_text};
use crate::domain::{AppError, ErrorCode};
use crate::services::chats::write_json_atomic;

const INDEX_SCHEMA_VERSION: u32 = 1;
/// Largest single file that is indexed.
pub const MAX_SOURCE_FILE_BYTES: u64 = 5 * 1024 * 1024;
/// Most files taken from one folder, and how deep the folder is searched.
pub const MAX_FILES_PER_FOLDER: usize = 500;
const MAX_FOLDER_DEPTH: usize = 6;
/// Most chunks returned for one question.
pub const MAX_SEARCH_RESULTS: usize = 8;

/// Plain-text formats that can be indexed. PDF and Office documents are not supported.
const TEXT_EXTENSIONS: &[&str] = &[
    "txt", "md", "markdown", "rst", "csv", "tsv", "json", "yaml", "yml", "toml", "xml", "html",
    "htm", "log", "ini", "rs", "py", "js", "ts", "tsx", "jsx", "java", "kt", "c", "h", "cpp",
    "hpp", "cs", "go", "rb", "php", "sql", "sh", "ps1", "css", "tex",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeSource {
    pub id: String,
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub chunk_count: u32,
    pub added_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KnowledgeChunk {
    source_id: String,
    ordinal: u32,
    text: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KnowledgeIndex {
    schema_version: u32,
    sources: Vec<KnowledgeSource>,
    chunks: Vec<KnowledgeChunk>,
}

/// One passage found for a question.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeHit {
    pub source_id: String,
    pub source_name: String,
    /// Position of the passage within its source, starting at 1.
    pub ordinal: u32,
    pub text: String,
    pub score: f64,
}

/// What adding a file or folder did.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeAddResult {
    pub sources: Vec<KnowledgeSource>,
    pub added: u32,
    /// Files that were not indexed: unsupported type, too large, empty or unreadable.
    pub skipped: u32,
}

fn index_path(root: &Path) -> PathBuf {
    root.join("knowledge").join("index.json")
}

fn load_index(root: &Path) -> KnowledgeIndex {
    std::fs::read(index_path(root))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<KnowledgeIndex>(&bytes).ok())
        .unwrap_or_default()
}

fn save_index(root: &Path, index: &KnowledgeIndex) -> Result<(), AppError> {
    write_json_atomic(&index_path(root), index)
}

pub(crate) fn is_supported_text_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| TEXT_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}

/// Path as shown to the user: without the `\\?\` prefix Windows adds to canonical paths.
fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}

fn source_id_for(path: &Path) -> String {
    let digest = Sha256::digest(path.to_string_lossy().as_bytes());
    digest.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

fn collect_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > MAX_FOLDER_DEPTH || out.len() >= MAX_FILES_PER_FOLDER {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_FILES_PER_FOLDER {
            return;
        }
        let hidden = path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with('.'));
        if hidden {
            continue;
        }
        // Symlinked folders are not followed, so a link cannot lead outside the chosen folder.
        let Ok(metadata) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if metadata.is_dir() {
            collect_files(&path, depth + 1, out);
        } else if metadata.is_file() {
            out.push(path);
        }
    }
}

/// Reads and chunks one file. `None` when it is unsupported, too large, empty or unreadable.
fn index_file(path: &Path) -> Option<(KnowledgeSource, Vec<KnowledgeChunk>)> {
    if !is_supported_text_file(path) {
        return None;
    }
    let metadata = std::fs::metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() > MAX_SOURCE_FILE_BYTES {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let pieces = chunk_text(&text);
    if pieces.is_empty() {
        return None;
    }
    let id = source_id_for(path);
    let chunks: Vec<KnowledgeChunk> = pieces
        .into_iter()
        .enumerate()
        .map(|(i, text)| KnowledgeChunk {
            source_id: id.clone(),
            ordinal: u32::try_from(i + 1).unwrap_or(u32::MAX),
            text,
        })
        .collect();
    let source = KnowledgeSource {
        id,
        name: path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default(),
        path: display_path(path),
        size_bytes: metadata.len(),
        chunk_count: u32::try_from(chunks.len()).unwrap_or(u32::MAX),
        added_at: utc_now_iso8601(),
    };
    Some((source, chunks))
}

/// Lists the indexed sources, newest first.
pub fn list_sources(root: &Path) -> Vec<KnowledgeSource> {
    let mut sources = load_index(root).sources;
    sources.sort_by(|a, b| b.added_at.cmp(&a.added_at).then(a.name.cmp(&b.name)));
    sources
}

/// Indexes a text file, or every supported text file in a folder. A file that is already
/// indexed is re-read, so adding it again refreshes its content.
pub fn add_source(root: &Path, source_path: &str) -> Result<KnowledgeAddResult, AppError> {
    let trimmed = source_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Enter a file or folder path."));
    }
    let path = std::fs::canonicalize(trimmed).map_err(|_| AppError {
        code: ErrorCode::NotFound,
        message: "The file or folder was not found.".to_string(),
        retryable: false,
        details: None,
    })?;

    let files: Vec<PathBuf> = if path.is_dir() {
        let mut found = Vec::new();
        collect_files(&path, 0, &mut found);
        found
    } else {
        vec![path]
    };

    let mut index = load_index(root);
    index.schema_version = INDEX_SCHEMA_VERSION;
    let mut added = 0u32;
    let mut skipped = 0u32;
    for file in &files {
        match index_file(file) {
            Some((source, chunks)) => {
                index.sources.retain(|s| s.id != source.id);
                index.chunks.retain(|c| c.source_id != source.id);
                index.sources.push(source);
                index.chunks.extend(chunks);
                added += 1;
            }
            None => skipped += 1,
        }
    }
    if added == 0 {
        return Err(AppError::invalid_input(
            "No supported text file was found. Plain text, Markdown, CSV, JSON and source files up to 5 MB can be indexed; PDF and Office documents cannot.",
        ));
    }
    save_index(root, &index)?;
    Ok(KnowledgeAddResult {
        sources: list_sources(root),
        added,
        skipped,
    })
}

/// Removes one source and its passages. The original file is not touched.
pub fn remove_source(root: &Path, source_id: &str) -> Result<Vec<KnowledgeSource>, AppError> {
    let mut index = load_index(root);
    index.sources.retain(|s| s.id != source_id);
    index.chunks.retain(|c| c.source_id != source_id);
    save_index(root, &index)?;
    Ok(list_sources(root))
}

/// Returns the passages that best match `query`, best first.
pub fn search(root: &Path, query: &str, top_k: usize) -> Vec<KnowledgeHit> {
    let index = load_index(root);
    let documents: Vec<&str> = index.chunks.iter().map(|c| c.text.as_str()).collect();
    bm25_rank(&documents, query, top_k.clamp(1, MAX_SEARCH_RESULTS))
        .into_iter()
        .filter_map(|(i, score)| {
            let chunk = index.chunks.get(i)?;
            let source = index.sources.iter().find(|s| s.id == chunk.source_id)?;
            Some(KnowledgeHit {
                source_id: source.id.clone(),
                source_name: source.name.clone(),
                ordinal: chunk.ordinal,
                text: chunk.text.clone(),
                score,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indexes_a_folder_searches_it_and_removes_a_source() {
        let sandbox = tempfile::tempdir().expect("tempdir");
        let root = sandbox.path().join("app-data");
        let docs = sandbox.path().join("docs");
        std::fs::create_dir_all(docs.join("nested")).expect("docs dir");
        std::fs::write(
            docs.join("handbook.md"),
            "# Handbook\n\nVacation requests must be approved two weeks ahead.",
        )
        .expect("write");
        std::fs::write(
            docs.join("nested").join("billing.txt"),
            "Invoices are due within thirty days. Late invoices incur a fee.",
        )
        .expect("write");
        std::fs::write(docs.join("photo.png"), [0u8, 1, 2]).expect("write");
        std::fs::write(docs.join("empty.txt"), "").expect("write");
        std::fs::create_dir_all(docs.join(".git")).expect("hidden dir");
        std::fs::write(docs.join(".git").join("config.txt"), "secret invoice").expect("write");

        let result = add_source(&root, &docs.to_string_lossy()).expect("folder indexes");
        assert_eq!(result.added, 2);
        assert_eq!(
            result.skipped, 2,
            "the image and the empty file are skipped"
        );
        let names: Vec<&str> = result.sources.iter().map(|s| s.name.as_str()).collect();
        assert!(names.contains(&"handbook.md") && names.contains(&"billing.txt"));

        let hits = search(&root, "When are invoices due?", 3);
        assert_eq!(hits.len(), 1, "hidden folders are not indexed");
        assert_eq!(hits[0].source_name, "billing.txt");
        assert_eq!(hits[0].ordinal, 1);
        assert!(search(&root, "zebra", 3).is_empty());

        // Adding the same file again refreshes it instead of duplicating it.
        let billing = docs.join("nested").join("billing.txt");
        std::fs::write(&billing, "Invoices are now due within sixty days.").expect("write");
        let again = add_source(&root, &billing.to_string_lossy()).expect("file re-indexes");
        assert_eq!(again.sources.len(), 2);
        assert!(search(&root, "invoices due", 3)[0].text.contains("sixty"));

        let billing_id = again
            .sources
            .iter()
            .find(|s| s.name == "billing.txt")
            .expect("billing source")
            .id
            .clone();
        let remaining = remove_source(&root, &billing_id).expect("remove");
        assert_eq!(remaining.len(), 1);
        assert!(search(&root, "invoices", 3).is_empty());
        assert!(billing.exists(), "the original file is left alone");
    }

    #[test]
    fn rejects_missing_paths_and_folders_without_text_files() {
        let sandbox = tempfile::tempdir().expect("tempdir");
        let root = sandbox.path().join("app-data");
        assert!(add_source(&root, "   ").is_err());
        assert!(add_source(&root, &sandbox.path().join("nope.txt").to_string_lossy()).is_err());

        let only_binary = sandbox.path().join("bin");
        std::fs::create_dir_all(&only_binary).expect("dir");
        std::fs::write(only_binary.join("model.gguf"), [1u8; 16]).expect("write");
        assert!(add_source(&root, &only_binary.to_string_lossy()).is_err());
        assert!(list_sources(&root).is_empty());
    }
}
