//! Decides which running model answers a request to the Local API. A request never starts a model.

use crate::domain::{InstalledModelManifest, ModelSlot, RuntimeState, SlotStatus};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Task {
    /// Chat and text completion.
    Answer,
    /// Text to vectors.
    Embed,
}

impl Task {
    fn fits(self, slot: &SlotStatus) -> bool {
        (slot.slot == ModelSlot::Embedding) == (self == Self::Embed)
    }

    /// Answers when the request names no model that Tarkon knows.
    fn default_slot(self) -> ModelSlot {
        match self {
            Self::Answer => ModelSlot::Chat,
            Self::Embed => ModelSlot::Embedding,
        }
    }
}

/// Why no model can answer.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Refusal {
    pub status: &'static str,
    /// For programs. The message is for people.
    pub code: &'static str,
    pub message: String,
}

/// Finds the model for a request. `requested` is its `model` field: the id of a model or the name
/// of its repository. An installed model that is not running is an error, so that nobody takes the
/// answer of another model for its own. Any other name means the default slot, because many
/// programs insist on sending one.
pub(super) fn choose<'a>(
    task: Task,
    requested: Option<&str>,
    slots: &'a [SlotStatus],
    installed: &[InstalledModelManifest],
) -> Result<&'a SlotStatus, Refusal> {
    let requested = requested.map(str::trim).filter(|name| !name.is_empty());
    let chosen = match requested {
        Some(name) => {
            let known: Vec<&str> = installed
                .iter()
                .filter(|model| model.id == name || model.repo_id.eq_ignore_ascii_case(name))
                .map(|model| model.id.as_str())
                .collect();
            let loaded = || {
                slots.iter().filter(|slot| {
                    let id = slot.active_model_id.as_deref();
                    id.is_some_and(|id| id == name || known.contains(&id))
                })
            };
            let slot = loaded()
                .find(|slot| task.fits(slot))
                .or_else(|| loaded().next());
            if slot.is_none() && !known.is_empty() {
                return Err(Refusal {
                    status: "404 Not Found",
                    code: "model_not_running",
                    message: format!(
                        "The model '{name}' is installed but not running. Start it on the AI Engine page of Tarkon.{}",
                        running_now(task, slots)
                    ),
                });
            }
            slot
        }
        None => None,
    };

    if let Some(slot) = chosen.filter(|slot| !task.fits(slot)) {
        let id = slot.active_model_id.as_deref().unwrap_or_default();
        return Err(Refusal {
            status: "400 Bad Request",
            code: "wrong_model_type",
            message: match task {
                Task::Answer => {
                    format!("The model '{id}' turns text into vectors and cannot answer messages.")
                }
                Task::Embed => {
                    format!("The model '{id}' answers messages and cannot turn text into vectors.")
                }
            },
        });
    }

    let slot = chosen.or_else(|| slots.iter().find(|slot| slot.slot == task.default_slot()));
    match slot.map(|slot| (slot, slot.state)) {
        Some((slot, RuntimeState::Running)) => Ok(slot),
        Some((_, RuntimeState::Starting | RuntimeState::Loading)) => Err(Refusal {
            status: "503 Service Unavailable",
            code: "model_loading",
            message: "The model is still loading. Try again in a moment.".to_string(),
        }),
        _ => Err(Refusal {
            status: "503 Service Unavailable",
            code: "no_model_running",
            message: format!(
                "{} is not running. Start it on the AI Engine page of Tarkon.{}",
                match task {
                    Task::Answer => "The main model",
                    Task::Embed => "The embedding model",
                },
                running_now(task, slots)
            ),
        }),
    }
}

/// A sentence with the models that a request for this task can name, if there are any.
fn running_now(task: Task, slots: &[SlotStatus]) -> String {
    let ids: Vec<&str> = slots
        .iter()
        .filter(|slot| task.fits(slot) && slot.state == RuntimeState::Running)
        .filter_map(|slot| slot.active_model_id.as_deref())
        .collect();
    if ids.is_empty() {
        String::new()
    } else {
        format!(" Running now: {}.", ids.join(", "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::AccelerationBackend;

    fn slot(slot: ModelSlot, state: RuntimeState, model: Option<&str>) -> SlotStatus {
        SlotStatus {
            slot,
            state,
            active_model_id: model.map(str::to_string),
            active_engine_id: None,
            active_engine_name: None,
            port: None,
            backend: AccelerationBackend::Cpu,
            config: None,
            need: None,
            last_error: None,
            oom_detected: false,
            suggested_fallback: None,
            preflight_memory_warning: None,
        }
    }

    fn installed() -> Vec<InstalledModelManifest> {
        ["main", "other", "vectors", "idle"]
            .map(|name| {
                serde_json::from_value(serde_json::json!({
                    "schemaVersion": 1,
                    "id": format!("hf-{name}"),
                    "repoId": format!("Org/{name}"),
                    "commitSha": "0",
                    "groupId": "test",
                    "quantization": null,
                    "provenance": "local",
                    "installDir": "",
                    "files": [],
                    "totalSizeBytes": 0,
                    "installedAt": "2027-01-02T00:00:00Z",
                    "status": "installed"
                }))
                .unwrap()
            })
            .to_vec()
    }

    fn all_running() -> [SlotStatus; 3] {
        use {ModelSlot::*, RuntimeState::Running};
        [
            slot(Chat, Running, Some("hf-main")),
            slot(Second, Running, Some("hf-other")),
            slot(Embedding, Running, Some("hf-vectors")),
        ]
    }

    fn ask(task: Task, name: Option<&str>, slots: &[SlotStatus]) -> Result<ModelSlot, Refusal> {
        choose(task, name, slots, &installed()).map(|slot| slot.slot)
    }

    #[test]
    fn the_model_field_chooses_a_running_model() {
        let slots = all_running();
        for (name, expected) in [
            (Some("hf-main"), ModelSlot::Chat),
            (Some("hf-other"), ModelSlot::Second),
            (Some(" org/OTHER "), ModelSlot::Second),
            (Some("local-model"), ModelSlot::Chat),
            (Some("gpt-4o"), ModelSlot::Chat),
            (Some(""), ModelSlot::Chat),
            (None, ModelSlot::Chat),
        ] {
            assert_eq!(ask(Task::Answer, name, &slots), Ok(expected), "{name:?}");
        }
        for name in [Some("hf-vectors"), Some("text-embedding-3-small"), None] {
            let slot = ask(Task::Embed, name, &slots);
            assert_eq!(slot, Ok(ModelSlot::Embedding), "{name:?}");
        }
    }

    #[test]
    fn an_installed_model_that_is_not_running_is_an_error() {
        for name in ["hf-idle", "Org/idle"] {
            let refusal = ask(Task::Answer, Some(name), &all_running()).unwrap_err();
            assert_eq!(refusal.status, "404 Not Found");
            assert_eq!(refusal.code, "model_not_running");
            assert!(refusal.message.contains(name), "{}", refusal.message);
            let running = "Running now: hf-main, hf-other.";
            assert!(refusal.message.ends_with(running), "{}", refusal.message);
        }
        let refusal = ask(Task::Embed, Some("hf-idle"), &all_running()).unwrap_err();
        assert_eq!(refusal.code, "model_not_running");
        assert!(refusal.message.ends_with("Running now: hf-vectors."));
    }

    #[test]
    fn a_model_is_not_asked_for_what_it_cannot_do() {
        for (task, name) in [(Task::Answer, "hf-vectors"), (Task::Embed, "hf-other")] {
            let refusal = ask(task, Some(name), &all_running()).unwrap_err();
            assert_eq!(refusal.status, "400 Bad Request");
            assert_eq!(refusal.code, "wrong_model_type");
        }
    }

    #[test]
    fn a_model_that_loads_or_is_missing_is_reported() {
        let mut slots = all_running();
        slots[0] = slot(ModelSlot::Chat, RuntimeState::Stopped, None);
        slots[1].state = RuntimeState::Loading;
        slots[2] = slot(ModelSlot::Embedding, RuntimeState::Error, None);
        for (task, name, code) in [
            (Task::Answer, None, "no_model_running"),
            (Task::Answer, Some("hf-other"), "model_loading"),
            (Task::Embed, None, "no_model_running"),
        ] {
            let refusal = ask(task, name, &slots).unwrap_err();
            assert_eq!(refusal.status, "503 Service Unavailable");
            assert_eq!(refusal.code, code, "{name:?}");
        }
        // A loading model cannot be offered, a running second one can.
        let missing = |slots: &[SlotStatus]| ask(Task::Answer, None, slots).unwrap_err().message;
        assert!(missing(&slots).ends_with("page of Tarkon."));
        slots[1].state = RuntimeState::Running;
        assert!(missing(&slots).ends_with("Running now: hf-other."));
    }
}
