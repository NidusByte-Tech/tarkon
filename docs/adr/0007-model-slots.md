# ADR-0007: Model Slots and One Memory Budget

- **Status:** Proposed — awaiting Project Owner sign-off
- **Decided by the Project Owner (2027-01-02):** a further model that does not fit on the GPU is not started; the interface offers the processor (section 3)
- **Decided by the Project Owner (2027-01-02):** a request to the Local API that names an installed model which is not running gets status 404 (section 5)
- **Date:** 2027-01-02
- **Deciders:** Project Owner

## Context

Tarkon runs one model at a time. `RuntimeSupervisor` (`src-tauri/src/services/runtime/mod.rs`) holds one process, and one state, error and memory warning for it. Starting a model ends the one that is running. `v1.5` needs an embedding model next to the chat model, the comparison page loads two models in turn, and the Local API can offer only one.

### Measured

On Windows 11 with an RTX 5060 (8 GB) and `llama-server` build 13171, on 2027-01-02. Both processes ran the same 4B model file (3.9 GiB) with a context of 4,096 tokens.

| Situation | Result |
|---|---|
| One model on the GPU | 4.4 GB of GPU memory, 78 tokens/s |
| A second one started on the GPU, where it does not fit | It **starts without an error**, at 11 tokens/s. The first model drops to 13 tokens/s |
| Both answering | About 6 tokens/s each |
| After the second one ended | The first model stays at 12 tokens/s |
| The second one on the processor | 5 tokens/s |
| `POST /v1/embeddings` to a chat model, as the Local API sends it today | Always status 501: `llama-server` needs `--embeddings` |

`llama-server` therefore does not report that a model does not fit. Tarkon has to check before it starts one.

### Faults in the code of `v1.3.1` that slots would multiply

1. **A model stopped answering after many requests. Fixed in `v1.3.2`.** Tarkon did not read the log of `llama-server`. A test program that starts it the same way got 123 short answers and then none.
2. **A crash after loading goes unnoticed.** The process is checked only while it loads, so the state stays `running`. Found by reading the code.
3. **A start does not learn that it was stopped or replaced.** It waits for the rest of its 30 seconds, then stops whatever is running, which can be a model started in the meantime. Found by reading the code.
4. **The memory check comes too late and ignores the GPU.** The running model is stopped before the check, and only main memory is compared.
5. **Loading may take 30 seconds at most.** The 4B model took 17 seconds from a cold disk, so larger models can fail on slower disks.

## Decision

### 1. Three slots

| Slot | Purpose | Used by |
|---|---|---|
| `chat` | The main model, as today | Playground, widget, LAN page, Local API |
| `second` | Another chat model | Comparison, Local API |
| `embedding` | Text to vectors, started with `--embeddings` | Local API now, Local Knowledge in `v1.5` |

Each slot has its own process, port, state, error and recent log lines. The same model cannot run in two slots. The list is fixed: three named slots are enough for the roadmap up to `v1.6`, and each one has a clear place in the interface.

### 2. One process layer for the application and the server engine

`services/runtime/process.rs` starts the process, reads its log, tells when it has ended and ties it to the life of Tarkon. The application and `tarkon-cli serve` both use it.

- The application looks once a second whether a slot has changed, and reports it with `runtime:state`. So every window learns that a model loads, or that one has ended by itself. This removes fault 2.
- Every start gets a number. A start that is no longer the current one of its slot ends quietly and touches nothing else. This removes fault 3.
- Loading goes on for up to 5 minutes while the process lives, and can be stopped at any time. This removes fault 5.
- Log lines are kept only while a model loads, because later lines could describe requests.

### 3. One memory budget

Only one start is checked at a time, and the check comes before anything is stopped:

1. **Need:** weights, conversation memory, compute buffer and overhead, as `evaluate_installed_gguf_plan` calculates them, for the settings that will really be used. Image and LoRA files are added. If only some layers go to the GPU, the rest counts as main memory.
2. **Free:** measured at that moment, not taken from the hardware scan, which can be 30 seconds old. The need of models that are still loading is subtracted. If the start replaces a model in the same slot, that model's need is added back, but never more than the total minus what the other slots need.
3. **Reserve:** the values used today: 512 MiB per GPU, and a seventh of main memory but at least 2 GiB.

| Result | `chat` with no other model running | Every other start |
|---|---|---|
| Fits on the GPU | Starts | Starts |
| Fits only in main memory | Starts as today, now with a warning | Does not start; the interface offers to run it on the processor |
| Fits nowhere | As today: refused on the processor, warning on the GPU | Refused, with the need, the free amount and the running models that could be stopped |

Tarkon never moves a model to the processor by itself, since that was about 16 times slower. A refused start leaves the running models untouched.

The rules are in `domain/compatibility/budget.rs`, which only calculates. `RuntimeSupervisor` measures and keeps the slots.

**When free GPU memory is unknown.** Only `nvidia-smi` reports it. On other graphics cards the budget is the total minus what Tarkon's own models need, and the interface says that it is an estimate. If the total is unknown too, a further model can run only on the processor, and the `chat` model alone is compared with main memory, as today. On Apple Silicon there is one budget, main memory.

### 4. Commands between the interface and Rust

- `RuntimeStatusSnapshot` keeps its fields, which describe the `chat` slot, and gains `slots`. Existing pages keep working and can move one at a time.
- `runtime_memory` measures the shared memory and returns what a further model could use, with the same rules as the check before a start. It is a command of its own, because measuring runs `nvidia-smi`, and the status is also read for every request to the Local API. The AI Engine page asks every five seconds while it is open.
- `models_embedding_ids` tells which installed models belong in the `embedding` slot.
- `runtime_start`, `runtime_stop`, `inference_generate` and `benchmark_run` take an optional `slot`; without it they mean `chat`.
- New error code `INSUFFICIENT_MEMORY`. Its details hold `InsufficientMemoryDetails` as JSON: the shortage, and the loaded models that could be stopped. The interface can then show a translated text and the offer to use the processor.
- `QuitBlockers` lists every running model. Quitting stops all slots. A model cannot be deleted while it runs in any slot.

### 5. Local API

`GET /v1/models` lists every running model. For chat and completion requests the `model` field decides. It holds the id from that list, or the name of the repository:

| `model` | Goes to |
|---|---|
| A running chat model | That model |
| A running embedding model | Status 400, because it cannot answer |
| A model that is still loading | Status 503 |
| Missing, or a name Tarkon does not know | The `chat` slot, as today. Tarkon's own samples send `local-model` |
| An installed model that is not running | Status 404 with the running models. Today another model answers without saying so |

`/v1/embeddings` follows the same rules for the `embedding` slot, and gives status 503 with a clear message when it is empty. Every such error has a `code` for programs and names the running models. A request never starts a model. The LAN page and the widget stay on the `chat` slot.

`mlx_lm.server` loads the model that a request names by itself, and downloads it if need be. Tarkon therefore removes the name before it passes a request to that engine.

### 6. Interface

- **AI Engine:** a card per slot with model, state, memory and start/stop, and one bar for the shared budget.
- **Playground and widget:** unchanged; they use `chat`.
- **Local API:** the page lists the names of the running models, to copy them into a request.
- **Comparison:** if both models fit, they stay loaded, so a new question needs no reloading. Questions are still asked in turn, because two models answering at once slow each other down and the times would mean nothing. If they do not fit, they are loaded in turn as today, but a running `chat` model is replaced only after asking.
- **Embedding models** are recognised by the pooling type in the GGUF header: mean, first token or last token. Such a model is offered only for the `embedding` slot, and no other model starts there. Models that rank texts are not embedding models.
- **A start refused for lack of memory** is explained in one place for all pages, with the button that starts the model on the processor.

## Delivery

One pull request per step; each leaves a working application.

| Step | Content | Shown by |
|---|---|---|
| 1 | Shared process layer; faults 2, 3 and 5; cancel button while a model loads | Tests: a crash is reported once; stopping while loading; a start that was replaced |
| 2 | Slots, budget and the new error code in Rust. The application still uses only `chat` | Tests for every row of the table in section 3, two starts at once, a replaced model, unknown GPU memory |
| 3 | Commands, AI Engine page, quit and delete | Contract check, interface tests in both languages |
| 4 | Local API routing and embeddings | Tests for every row of the table in section 5 |
| 5 | Comparison with two loaded models | Interface tests, run in the real application |
| 6 | Check on real hardware | Chat and embedding model together; a second model that does not fit is refused; results in `support-matrix.md` |

Automated tests use the stand-in for `llama-server` from `tests/serve.rs`. Step 6 needs a small chat model and an embedding model, which are downloaded only with the owner's consent.

**Done when:** a chat and an embedding model answer at the same time, a second model that does not fit is refused before it starts while the first keeps its speed, and no `llama-server` is left after Tarkon quits.

## Consequences

- The estimate decides whether a model may start. If it is too high, models are refused that would fit. Step 6 compares it with measured use before the release. On the computer above, the 4B model was estimated at 5.0 GiB and used 4.3 GiB of GPU memory. A second copy was refused in under a second while the first kept its 78 tokens/s, also when the copy then ran on the processor.
- Other programs can take memory after the check. Tarkon cannot prevent that.
- Clients of the Local API that name an installed model which is not running get an error instead of another model's answer. This goes into the changelog.
- `tarkon-cli serve` keeps one model and its behaviour; it only shares the process layer.
- ADR-0002 left embeddings and several runtimes for later. This decision brings them in.

Not included: more than one `second` model, starting models on request, unloading idle models, automatic GPU layers (`v1.7`), and using the embedding model for documents (`v1.5`).

## Alternatives considered

- **The router built into `llama-server`** (`--models-dir`, `--models-max`): less code, but it covers only GGUF, leaves out MLX and ONNX, and by default loads models when a request names them. Tarkon would no longer decide what may start.
- **Any number of models:** more flexible, but the interface, the quit warning and the budget become harder to understand, and nothing on the roadmap needs it.
- **Several `RuntimeSupervisor` objects side by side:** a small change, but none of them would know what the others need, and the shared budget is the point of this work.
