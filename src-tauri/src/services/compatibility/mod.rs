use crate::domain::compatibility::{build_installation_plan, evaluate_compatibility};
use crate::domain::{
    AppError, CatalogArtifactFile, CompatibilityReport, HardwareSnapshot, InstallationPlan,
    RuntimeProfile,
};

pub fn evaluate_repo_compatibility(
    repo_id: &str,
    files: &[CatalogArtifactFile],
    snapshot: &HardwareSnapshot,
    profile: RuntimeProfile,
    task: &str,
) -> CompatibilityReport {
    evaluate_compatibility(repo_id, files, snapshot, profile, task)
}

pub fn create_installation_plan(
    repo_id: &str,
    commit_sha: Option<String>,
    group_id: &str,
    files: &[CatalogArtifactFile],
    snapshot: &HardwareSnapshot,
    profile: RuntimeProfile,
) -> Result<InstallationPlan, AppError> {
    let report = evaluate_compatibility(repo_id, files, snapshot, profile, "general-chat");
    let artifact = report
        .artifacts
        .iter()
        .find(|item| item.group.group_id == group_id)
        .ok_or_else(|| {
            AppError::invalid_input("Selected artifact group was not found in repository files.")
        })?;

    Ok(build_installation_plan(
        repo_id, commit_sha, artifact, snapshot,
    ))
}
