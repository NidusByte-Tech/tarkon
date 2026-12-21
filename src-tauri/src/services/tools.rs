//! Local tools the assistant can ask to use in the Playground.
//!
//! Every tool runs on this machine and none opens a network connection. The UI asks the user
//! to approve each call before `execute_tool` is invoked. Arguments and results are never
//! logged.

use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::tools::{evaluate_expression, format_number};
use crate::domain::{AppError, ErrorCode};
use crate::services::knowledge::{is_supported_text_file, search};

/// Largest file `read_text_file` opens, and how much of it is returned to the model.
const MAX_READ_FILE_BYTES: u64 = 1024 * 1024;
const MAX_READ_CHARS: usize = 12_000;
const MAX_DIRECTORY_ENTRIES: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolParameter {
    pub name: String,
    /// Shown to the model so it knows what to pass.
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSpec {
    pub name: String,
    /// Shown to the model so it knows when to use the tool.
    pub description: String,
    pub parameters: Vec<ToolParameter>,
}

fn spec(name: &str, description: &str, parameters: &[(&str, &str)]) -> ToolSpec {
    ToolSpec {
        name: name.to_string(),
        description: description.to_string(),
        parameters: parameters
            .iter()
            .map(|(name, description)| ToolParameter {
                name: (*name).to_string(),
                description: (*description).to_string(),
            })
            .collect(),
    }
}

/// The tools the assistant may ask for.
pub fn tool_specs() -> Vec<ToolSpec> {
    vec![
        spec(
            "current_time",
            "Returns the current date and time in UTC.",
            &[],
        ),
        spec(
            "calculate",
            "Evaluates an arithmetic expression exactly.",
            &[(
                "expression",
                "Arithmetic with + - * / % ^ and parentheses, e.g. (12.5 * 4) / 3",
            )],
        ),
        spec(
            "search_knowledge",
            "Searches the user's local knowledge sources and returns matching passages.",
            &[("query", "Words to look for")],
        ),
        spec(
            "read_text_file",
            "Reads a text file from the user's computer.",
            &[("path", "Absolute path of the file")],
        ),
        spec(
            "list_directory",
            "Lists the files and folders in a folder on the user's computer.",
            &[("path", "Absolute path of the folder")],
        ),
    ]
}

fn string_argument<'a>(arguments: &'a Value, name: &str) -> Result<&'a str, AppError> {
    arguments
        .get(name)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| AppError::invalid_input(format!("The \"{name}\" argument is required.")))
}

fn not_found(message: &str) -> AppError {
    AppError {
        code: ErrorCode::NotFound,
        message: message.to_string(),
        retryable: false,
        details: None,
    }
}

fn read_text_file(path: &str) -> Result<String, AppError> {
    let path = Path::new(path);
    let metadata = std::fs::metadata(path).map_err(|_| not_found("The file was not found."))?;
    if !metadata.is_file() {
        return Err(AppError::invalid_input("The path is not a file."));
    }
    if !is_supported_text_file(path) {
        return Err(AppError::invalid_input(
            "Only plain text files (text, Markdown, CSV, JSON, source code) can be read.",
        ));
    }
    if metadata.len() > MAX_READ_FILE_BYTES {
        return Err(AppError::invalid_input(
            "The file is larger than 1 MB and was not read.",
        ));
    }
    let bytes = std::fs::read(path).map_err(|_| not_found("The file could not be read."))?;
    let text = String::from_utf8_lossy(&bytes);
    let total = text.chars().count();
    if total <= MAX_READ_CHARS {
        return Ok(text.into_owned());
    }
    let head: String = text.chars().take(MAX_READ_CHARS).collect();
    Ok(format!(
        "{head}\n\n[Truncated: the first {MAX_READ_CHARS} of {total} characters are shown.]"
    ))
}

fn list_directory(path: &str) -> Result<String, AppError> {
    let entries =
        std::fs::read_dir(Path::new(path)).map_err(|_| not_found("The folder was not found."))?;
    let mut names: Vec<String> = entries
        .flatten()
        .map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if entry.path().is_dir() {
                format!("{name}/")
            } else {
                name
            }
        })
        .collect();
    names.sort();
    let total = names.len();
    if total == 0 {
        return Ok("The folder is empty.".to_string());
    }
    names.truncate(MAX_DIRECTORY_ENTRIES);
    let mut listing = names.join("\n");
    if total > MAX_DIRECTORY_ENTRIES {
        listing.push_str(&format!(
            "\n[Truncated: {MAX_DIRECTORY_ENTRIES} of {total} entries are shown.]"
        ));
    }
    Ok(listing)
}

/// Runs one tool and returns its result as text for the model. `root` is the app data folder
/// (for the knowledge index).
pub fn execute_tool(root: &Path, name: &str, arguments: &Value) -> Result<String, AppError> {
    match name {
        "current_time" => Ok(format!("{} (UTC)", utc_now_iso8601())),
        "calculate" => evaluate_expression(string_argument(arguments, "expression")?)
            .map(format_number)
            .map_err(AppError::invalid_input),
        "search_knowledge" => {
            let hits = search(root, string_argument(arguments, "query")?, 4);
            if hits.is_empty() {
                return Ok("No matching passage was found in the knowledge sources.".to_string());
            }
            Ok(hits
                .iter()
                .enumerate()
                .map(|(i, hit)| {
                    format!(
                        "[{}] {} (#{})\n{}",
                        i + 1,
                        hit.source_name,
                        hit.ordinal,
                        hit.text
                    )
                })
                .collect::<Vec<_>>()
                .join("\n\n"))
        }
        "read_text_file" => read_text_file(string_argument(arguments, "path")?),
        "list_directory" => list_directory(string_argument(arguments, "path")?),
        _ => Err(AppError::invalid_input(format!("Unknown tool \"{name}\"."))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn runs_each_tool_and_rejects_bad_calls() {
        let sandbox = tempfile::tempdir().expect("tempdir");
        let root = sandbox.path().join("app-data");
        let docs = sandbox.path().join("docs");
        std::fs::create_dir_all(docs.join("sub")).expect("dirs");
        std::fs::write(docs.join("notes.txt"), "Invoices are due in thirty days.").expect("write");
        std::fs::write(docs.join("image.png"), [0u8, 1]).expect("write");
        let notes = docs.join("notes.txt").to_string_lossy().to_string();
        let docs_path = docs.to_string_lossy().to_string();

        assert!(execute_tool(&root, "current_time", &json!({}))
            .expect("time")
            .ends_with("(UTC)"));
        assert_eq!(
            execute_tool(&root, "calculate", &json!({"expression": "(2 + 3) * 4"})).expect("calc"),
            "20"
        );
        assert!(execute_tool(&root, "calculate", &json!({"expression": "1 / 0"})).is_err());
        assert!(execute_tool(&root, "calculate", &json!({})).is_err());

        assert_eq!(
            execute_tool(&root, "read_text_file", &json!({ "path": notes })).expect("read"),
            "Invoices are due in thirty days."
        );
        let image = docs.join("image.png").to_string_lossy().to_string();
        assert!(execute_tool(&root, "read_text_file", &json!({ "path": image })).is_err());
        assert!(execute_tool(&root, "read_text_file", &json!({ "path": docs_path })).is_err());

        assert_eq!(
            execute_tool(&root, "list_directory", &json!({ "path": docs_path })).expect("list"),
            "image.png\nnotes.txt\nsub/"
        );
        assert!(execute_tool(&root, "list_directory", &json!({ "path": notes })).is_err());

        assert!(
            execute_tool(&root, "search_knowledge", &json!({"query": "invoices"}))
                .expect("search")
                .starts_with("No matching")
        );
        crate::services::knowledge::add_source(&root, &notes).expect("index");
        assert!(
            execute_tool(&root, "search_knowledge", &json!({"query": "invoices"}))
                .expect("search")
                .starts_with("[1] notes.txt (#1)")
        );

        assert!(execute_tool(&root, "delete_everything", &json!({})).is_err());
    }

    #[test]
    fn long_files_are_truncated_and_every_tool_is_described() {
        let sandbox = tempfile::tempdir().expect("tempdir");
        let big = sandbox.path().join("big.txt");
        std::fs::write(&big, "a".repeat(MAX_READ_CHARS + 500)).expect("write");
        let text = read_text_file(&big.to_string_lossy()).expect("read");
        assert!(text.contains("[Truncated: the first 12000 of 12500 characters are shown.]"));

        let root = sandbox.path().join("app-data");
        for tool in tool_specs() {
            assert!(!tool.description.is_empty());
            // Every described tool is implemented: a missing argument is the only failure.
            let result = execute_tool(&root, &tool.name, &json!({}));
            if let Err(err) = result {
                assert!(
                    err.message.contains("argument is required"),
                    "{}",
                    tool.name
                );
            }
        }
    }
}
