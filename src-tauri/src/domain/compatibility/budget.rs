//! Whether a model may start next to the ones that already run (ADR-0007, section 3).
//! Calculates only: the caller measures, and stops or starts models.

use super::*;

/// Memory for one model, or for several together.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryNeed {
    pub gpu_bytes: u64,
    pub ram_bytes: u64,
}

impl MemoryNeed {
    /// What the model needs when it runs on the processor alone.
    pub fn total(self) -> u64 {
        self.gpu_bytes.saturating_add(self.ram_bytes)
    }

    pub fn plus(self, other: Self) -> Self {
        Self {
            gpu_bytes: self.gpu_bytes.saturating_add(other.gpu_bytes),
            ram_bytes: self.ram_bytes.saturating_add(other.ram_bytes),
        }
    }

    /// The same need when GPU and processor share main memory.
    pub fn in_ram(self) -> Self {
        Self {
            gpu_bytes: 0,
            ram_bytes: self.total(),
        }
    }
}

/// A model file and the settings it will really be started with.
#[derive(Debug, Clone, Copy)]
pub struct ModelLoad<'a> {
    pub weight_bytes: u64,
    /// Image and LoRA files.
    pub extra_bytes: u64,
    pub quantization: Option<&'a str>,
    /// `None` when the file has no readable GGUF header. The estimate is then rougher.
    pub dims: Option<&'a GgufArchitectureDims>,
    pub context_tokens: u32,
    pub gpu_layers: u32,
}

/// The same estimate as [`evaluate_installed_gguf_plan`], divided between GPU and main memory.
pub fn estimate_memory_need(load: &ModelLoad) -> MemoryNeed {
    let (kv, compute) = kv_and_compute_bytes(
        load.weight_bytes,
        load.quantization,
        load.dims,
        load.context_tokens,
        2,
    );
    let in_layers = load.weight_bytes.saturating_add(kv);
    let around_layers = compute
        .saturating_add(load.extra_bytes)
        .saturating_add(RUNTIME_OVERHEAD_BYTES);
    if load.gpu_layers == 0 {
        return MemoryNeed {
            gpu_bytes: 0,
            ram_bytes: in_layers.saturating_add(around_layers),
        };
    }
    let layers = load.dims.map_or(0, |dims| dims.block_count);
    let layers_on_gpu = if layers > u64::from(load.gpu_layers) {
        (u128::from(in_layers) * u128::from(load.gpu_layers) / u128::from(layers)) as u64
    } else {
        in_layers
    };
    MemoryNeed {
        gpu_bytes: layers_on_gpu.saturating_add(around_layers),
        ram_bytes: in_layers - layers_on_gpu,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GpuMemory {
    pub total_bytes: Option<u64>,
    pub free_bytes: Option<u64>,
}

/// Memory of this computer at one moment.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MemoryReading {
    pub ram_total_bytes: Option<u64>,
    pub ram_free_bytes: Option<u64>,
    /// GPU and processor share main memory, as on Apple Silicon. `gpus` is then empty.
    pub unified: bool,
    pub gpus: Vec<GpuMemory>,
    /// Set when the system itself is short of memory: what it reports about that.
    pub pressure: Option<String>,
}

/// A model that is about to start, and what is there already.
#[derive(Debug, Clone, Copy)]
pub struct PlannedStart<'a> {
    pub need: MemoryNeed,
    pub reading: &'a MemoryReading,
    /// The model in the same slot, which ends when this one starts.
    pub replaced: MemoryNeed,
    /// Models in other slots that are still loading, so the reading does not show them in full.
    pub loading: MemoryNeed,
    /// Models in other slots that have loaded.
    pub running: MemoryNeed,
    /// The main model with no other one next to it. It may start even when memory is tight,
    /// because it slows nothing else down.
    pub only_model: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MemoryPlace {
    Gpu,
    Ram,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryShortage {
    pub place: MemoryPlace,
    pub need_bytes: u64,
    /// What a model could use there. `None` when it cannot be found out.
    pub usable_bytes: Option<u64>,
    /// The usable amount was calculated, because the system does not report what is free.
    pub estimated: bool,
    pub fits_on_processor: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartCheck {
    Fits,
    /// It may start, but will probably be slow.
    Tight(MemoryShortage),
    Refused(MemoryShortage),
}

/// With no other model around, one on the processor is refused only when it lacks more than this.
const TOLERATED_RAM_SHORTAGE_BYTES: u64 = 2 * GIB;

pub fn check_start(start: &PlannedStart) -> StartCheck {
    let on_gpu = start.need.gpu_bytes > 0;
    if !start.reading.unified {
        return check_memory(start, on_gpu);
    }
    let in_one_memory = PlannedStart {
        need: start.need.in_ram(),
        replaced: start.replaced.in_ram(),
        loading: start.loading.in_ram(),
        running: start.running.in_ram(),
        ..*start
    };
    check_memory(&in_one_memory, on_gpu)
}

fn check_memory(start: &PlannedStart, asked_for_gpu: bool) -> StartCheck {
    let need = start.need;
    let free_ram = start.free_ram();
    let usable_ram =
        free_ram.map(|free| free.saturating_sub(ram_reserve_bytes(start.reading.ram_total_bytes)));
    let fits = |need: u64, memory: Option<u64>| memory.map_or(true, |memory| need <= memory);
    let fits_on_processor = fits(need.total(), usable_ram);
    let in_ram = |need_bytes, usable_bytes| MemoryShortage {
        place: MemoryPlace::Ram,
        need_bytes,
        usable_bytes,
        estimated: false,
        fits_on_processor: false,
    };

    if need.gpu_bytes > 0 {
        let usable_gpu = start.usable_gpu();
        let shortage = match usable_gpu {
            // Nothing is known about the GPU. Main memory is the only hint.
            None if start.only_model => {
                return if fits(need.total(), free_ram) {
                    StartCheck::Fits
                } else {
                    StartCheck::Tight(in_ram(need.total(), free_ram))
                };
            }
            Some((usable, _)) if need.gpu_bytes <= usable => {
                if fits(need.ram_bytes, usable_ram) {
                    return StartCheck::Fits;
                }
                in_ram(need.ram_bytes, usable_ram)
            }
            _ => MemoryShortage {
                place: MemoryPlace::Gpu,
                need_bytes: need.gpu_bytes,
                usable_bytes: usable_gpu.map(|(usable, _)| usable),
                estimated: usable_gpu.is_some_and(|(_, estimated)| estimated),
                fits_on_processor,
            },
        };
        return if start.only_model {
            StartCheck::Tight(shortage)
        } else {
            StartCheck::Refused(shortage)
        };
    }

    if !start.only_model {
        return if fits_on_processor {
            StartCheck::Fits
        } else {
            StartCheck::Refused(in_ram(need.total(), usable_ram))
        };
    }
    let tolerated = free_ram.map(|free| free.saturating_add(TOLERATED_RAM_SHORTAGE_BYTES));
    if fits(need.total(), free_ram) {
        StartCheck::Fits
    } else if asked_for_gpu || fits(need.total(), tolerated) {
        StartCheck::Tight(in_ram(need.total(), free_ram))
    } else {
        StartCheck::Refused(in_ram(need.total(), free_ram))
    }
}

/// A memory that all models share, and what is left of it for a further one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryPool {
    pub place: MemoryPlace,
    pub total_bytes: u64,
    pub usable_bytes: u64,
    /// See [`MemoryShortage::estimated`].
    pub estimated: bool,
}

/// The same numbers that [`check_start`] would use now. A memory of unknown size is left out.
pub fn memory_pools(
    reading: &MemoryReading,
    running: MemoryNeed,
    loading: MemoryNeed,
) -> Vec<MemoryPool> {
    let now = PlannedStart {
        need: MemoryNeed::default(),
        reading,
        replaced: MemoryNeed::default(),
        loading,
        running,
        only_model: false,
    };
    let gpu_total = reading
        .gpus
        .iter()
        .try_fold(0u64, |sum, gpu| Some(sum.saturating_add(gpu.total_bytes?)))
        .filter(|total| *total > 0);
    let gpu = gpu_total
        .zip(now.usable_gpu())
        .map(|(total_bytes, (usable_bytes, estimated))| MemoryPool {
            place: MemoryPlace::Gpu,
            total_bytes,
            usable_bytes,
            estimated,
        });
    let ram = reading
        .ram_total_bytes
        .zip(now.free_ram())
        .map(|(total_bytes, free)| MemoryPool {
            place: MemoryPlace::Ram,
            total_bytes,
            usable_bytes: free.saturating_sub(ram_reserve_bytes(reading.ram_total_bytes)),
            estimated: reading.ram_free_bytes.is_none(),
        });
    gpu.into_iter().chain(ram).collect()
}

impl PlannedStart<'_> {
    /// GPU memory the new model can use, and whether that is an estimate.
    fn usable_gpu(&self) -> Option<(u64, bool)> {
        let gpus: Vec<&GpuMemory> = self
            .reading
            .gpus
            .iter()
            .filter(|gpu| gpu.total_bytes.or(gpu.free_bytes).is_some())
            .collect();
        if gpus.is_empty() {
            return None;
        }
        let sum = |bytes: fn(&GpuMemory) -> Option<u64>| {
            gpus.iter()
                .try_fold(0u64, |sum, gpu| Some(sum.saturating_add(bytes(gpu)?)))
        };
        let others = self
            .running
            .gpu_bytes
            .saturating_add(self.loading.gpu_bytes);
        let left_by_others = sum(|gpu| gpu.total_bytes).map(|total| total.saturating_sub(others));
        let (free, estimated) = match sum(|gpu| gpu.free_bytes) {
            Some(free) => {
                let free = self.after_changes(free, left_by_others, |need| need.gpu_bytes);
                (free, false)
            }
            None => (left_by_others?, true),
        };
        let reserve = GPU_RESERVE_BYTES.saturating_mul(gpus.len() as u64);
        Some((free.saturating_sub(reserve), estimated))
    }

    fn free_ram(&self) -> Option<u64> {
        let others = self
            .running
            .ram_bytes
            .saturating_add(self.loading.ram_bytes);
        let left_by_others = self
            .reading
            .ram_total_bytes
            .map(|total| total.saturating_sub(others));
        match self.reading.ram_free_bytes {
            Some(free) => Some(self.after_changes(free, left_by_others, |need| need.ram_bytes)),
            None => left_by_others,
        }
    }

    /// Free memory once the replaced model is gone and the others have finished loading.
    fn after_changes(
        &self,
        free: u64,
        left_by_others: Option<u64>,
        part: fn(MemoryNeed) -> u64,
    ) -> u64 {
        let after = free
            .saturating_add(part(self.replaced))
            .saturating_sub(part(self.loading));
        // The replaced model may use less than its estimate. More than this cannot become free.
        match left_by_others {
            Some(left) if part(self.replaced) > 0 => after.min(left.max(free)),
            _ => after,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MODEL: u64 = 4 * GIB;

    fn gpu(bytes: u64) -> MemoryNeed {
        MemoryNeed {
            gpu_bytes: bytes,
            ram_bytes: 0,
        }
    }

    fn ram(bytes: u64) -> MemoryNeed {
        gpu(bytes).in_ram()
    }

    /// 32 GiB of main memory and an 8 GiB graphics card.
    fn reading(ram_free: u64, gpu_free: Option<u64>) -> MemoryReading {
        MemoryReading {
            ram_total_bytes: Some(32 * GIB),
            ram_free_bytes: Some(ram_free),
            gpus: vec![GpuMemory {
                total_bytes: Some(8 * GIB),
                free_bytes: gpu_free,
            }],
            ..MemoryReading::default()
        }
    }

    fn start(need: MemoryNeed, reading: &MemoryReading) -> PlannedStart<'_> {
        PlannedStart {
            need,
            reading,
            replaced: MemoryNeed::default(),
            loading: MemoryNeed::default(),
            running: MemoryNeed::default(),
            only_model: false,
        }
    }

    fn shortage(check: StartCheck) -> MemoryShortage {
        match check {
            StartCheck::Refused(shortage) => shortage,
            other => panic!("expected a refusal, got {other:?}"),
        }
    }

    #[test]
    fn a_further_model_starts_only_where_it_fits() {
        // Fits on the GPU.
        let free = reading(24 * GIB, Some(5 * GIB));
        assert_eq!(check_start(&start(gpu(MODEL), &free)), StartCheck::Fits);

        // Fits only in main memory: not started, but the processor can be offered.
        let full_gpu = reading(24 * GIB, Some(2 * GIB));
        assert_eq!(
            shortage(check_start(&start(gpu(MODEL), &full_gpu))),
            MemoryShortage {
                place: MemoryPlace::Gpu,
                need_bytes: MODEL,
                usable_bytes: Some(2 * GIB - GPU_RESERVE_BYTES),
                estimated: false,
                fits_on_processor: true,
            }
        );
        assert_eq!(check_start(&start(ram(MODEL), &full_gpu)), StartCheck::Fits);

        // Fits nowhere.
        let full = reading(6 * GIB, Some(2 * GIB));
        assert!(!shortage(check_start(&start(gpu(MODEL), &full))).fits_on_processor);
        let refused = shortage(check_start(&start(ram(MODEL), &full)));
        assert_eq!(refused.place, MemoryPlace::Ram);
        assert_eq!(refused.usable_bytes, Some(6 * GIB - 32 * GIB / 7));
    }

    #[test]
    fn the_only_model_starts_as_before_with_a_warning() {
        fn alone(need: MemoryNeed, reading: &MemoryReading) -> StartCheck {
            check_start(&PlannedStart {
                only_model: true,
                ..start(need, reading)
            })
        }
        let free = reading(24 * GIB, Some(5 * GIB));
        assert_eq!(alone(gpu(MODEL), &free), StartCheck::Fits);
        assert_eq!(alone(ram(MODEL), &free), StartCheck::Fits);

        // Fits only in main memory, or nowhere: a warning on the GPU.
        for ram_free in [24 * GIB, GIB] {
            let full_gpu = reading(ram_free, Some(2 * GIB));
            assert!(matches!(alone(gpu(MODEL), &full_gpu), StartCheck::Tight(s)
                if s.place == MemoryPlace::Gpu));
        }
        // On the processor a small shortage is tolerated, a large one is refused.
        let tight = reading(3 * GIB, None);
        assert!(matches!(alone(ram(MODEL), &tight), StartCheck::Tight(_)));
        let full = reading(GIB, None);
        assert!(matches!(alone(ram(MODEL), &full), StartCheck::Refused(_)));
    }

    #[test]
    fn models_that_are_still_loading_count_in_full() {
        let reading = reading(24 * GIB, Some(7 * GIB));
        let second = PlannedStart {
            loading: gpu(MODEL),
            ..start(gpu(MODEL), &reading)
        };
        assert_eq!(
            shortage(check_start(&second)).usable_bytes,
            Some(3 * GIB - GPU_RESERVE_BYTES)
        );
        // Once it has loaded, the reading already shows it.
        let after = PlannedStart {
            running: gpu(2 * GIB),
            ..start(gpu(MODEL), &reading)
        };
        assert_eq!(check_start(&after), StartCheck::Fits);
    }

    #[test]
    fn pools_show_what_a_further_model_could_use() {
        let pool = |place, total, usable_bytes, estimated| MemoryPool {
            place,
            total_bytes: total,
            usable_bytes,
            estimated,
        };
        let main = pool(MemoryPlace::Ram, 32 * GIB, 24 * GIB - 32 * GIB / 7, false);
        let none = MemoryNeed::default();
        // A loaded model is already part of the reading, one that loads is not.
        assert_eq!(
            memory_pools(&reading(24 * GIB, Some(6 * GIB)), gpu(GIB), gpu(2 * GIB)),
            [
                pool(
                    MemoryPlace::Gpu,
                    8 * GIB,
                    4 * GIB - GPU_RESERVE_BYTES,
                    false
                ),
                main
            ]
        );
        // Free GPU memory is not reported: what Tarkon's own models leave over.
        assert_eq!(
            memory_pools(&reading(24 * GIB, None), gpu(3 * GIB), none),
            [
                pool(MemoryPlace::Gpu, 8 * GIB, 5 * GIB - GPU_RESERVE_BYTES, true),
                main
            ]
        );
        let unknown_gpu = MemoryReading {
            gpus: Vec::new(),
            ..reading(24 * GIB, None)
        };
        assert_eq!(memory_pools(&unknown_gpu, none, none), [main]);
        assert_eq!(memory_pools(&MemoryReading::default(), none, none), []);
    }

    #[test]
    fn a_replaced_model_makes_room_but_not_more_than_there_is() {
        let reading = reading(24 * GIB, Some(GIB));
        let replacing = |replaced, running| {
            check_start(&PlannedStart {
                replaced: gpu(replaced),
                running: gpu(running),
                ..start(gpu(MODEL), &reading)
            })
        };
        assert_eq!(replacing(4 * GIB, 2 * GIB), StartCheck::Fits);
        assert_eq!(
            shortage(replacing(7 * GIB, 5 * GIB)).usable_bytes,
            Some(3 * GIB - GPU_RESERVE_BYTES)
        );
    }

    #[test]
    fn without_a_reading_the_gpu_is_estimated_or_left_out() {
        let unmeasured = reading(24 * GIB, None);
        let next_to = |running| {
            check_start(&PlannedStart {
                running: gpu(running),
                ..start(gpu(MODEL), &unmeasured)
            })
        };
        assert_eq!(next_to(3 * GIB), StartCheck::Fits);
        let refused = shortage(next_to(4 * GIB));
        assert!(refused.estimated && refused.fits_on_processor);

        let unknown = MemoryReading {
            gpus: vec![GpuMemory {
                total_bytes: None,
                free_bytes: None,
            }],
            ..reading(24 * GIB, None)
        };
        let refused = shortage(check_start(&start(gpu(MODEL), &unknown)));
        assert_eq!(
            (refused.usable_bytes, refused.fits_on_processor),
            (None, true)
        );
        assert_eq!(check_start(&start(ram(MODEL), &unknown)), StartCheck::Fits);
        let alone = PlannedStart {
            only_model: true,
            ..start(gpu(MODEL), &unknown)
        };
        assert_eq!(check_start(&alone), StartCheck::Fits);
    }

    #[test]
    fn unified_memory_is_one_budget() {
        let unified = MemoryReading {
            ram_total_bytes: Some(16 * GIB),
            ram_free_bytes: Some(10 * GIB),
            unified: true,
            ..MemoryReading::default()
        };
        assert_eq!(check_start(&start(gpu(MODEL), &unified)), StartCheck::Fits);
        let second = PlannedStart {
            loading: gpu(MODEL),
            ..start(gpu(MODEL), &unified)
        };
        let refused = shortage(check_start(&second));
        assert_eq!(refused.place, MemoryPlace::Ram);
        assert!(!refused.fits_on_processor, "it is the same memory");
        // The only model is never refused on the GPU, as before.
        let large = PlannedStart {
            only_model: true,
            ..start(gpu(14 * GIB), &unified)
        };
        assert!(matches!(check_start(&large), StartCheck::Tight(_)));
    }

    #[test]
    fn the_need_follows_the_layers_on_the_gpu() {
        let dims = GgufArchitectureDims {
            block_count: 32,
            head_count: Some(32),
            head_count_kv: Some(8),
            key_length: Some(128),
            value_length: Some(128),
            embedding_length: Some(4096),
            native_context_length: Some(32768),
        };
        let need = |gpu_layers, extra_bytes| {
            estimate_memory_need(&ModelLoad {
                weight_bytes: MODEL,
                extra_bytes,
                quantization: Some("Q4_K_M"),
                dims: Some(&dims),
                context_tokens: 4096,
                gpu_layers,
            })
        };
        // Weights, 512 MiB of conversation memory, compute buffer and overhead.
        let total = MODEL + 512 * MIB + 320 * MIB + RUNTIME_OVERHEAD_BYTES;
        assert_eq!(need(99, 0), gpu(total));
        assert_eq!(need(0, 0), ram(total));
        assert_eq!(need(99, GIB), gpu(total + GIB));
        let partly = need(24, 0);
        assert_eq!(partly.ram_bytes, (MODEL + 512 * MIB) / 4);
        assert_eq!(partly.total(), total);
    }
}
