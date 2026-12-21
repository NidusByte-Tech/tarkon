# Tarkon (by NidusByte) — Proje Spesifikasyonu ve AI Geliştirme Talimatları

> **Awaken Intelligence.**  
> Üst Marka: NidusByte | Ürün: TARKON | Belge: v1.1 | 19 Aralık 2026  
> Hedef okuyucu: Codex, diğer kodlama ajanları ve insan geliştiriciler.

Bu belge ürün gereksinimlerini, önerilen teknik mimariyi, uygulama tariflerini, geliştirme sırasını ve kabul kriterlerini bir araya getirir. Buradaki özellikler mevcut bir çalışan ürünün iddiası değil, geliştirme hedefidir. **MUST** zorunlu, **SHOULD** önerilen, **LATER** sonraki sürümlere ayrılan gereksinimdir.

## 1. Ürün tanımı

Tarkon, kullanıcıların kendi bilgisayarlarında yerel yapay zekâ modellerini teknik bilgiye ihtiyaç duymadan keşfetmesini, kurmasını, optimize etmesini, çalıştırmasını ve yönetmesini sağlayan ücretsiz, açık kaynaklı, platformlar arası masaüstü uygulamasıdır. Model ekosistemi tamamen Hugging Face'e dayanır. Donanım analizi ve model uygunluk değerlendirmesi cihaz üzerinde yapılır.

- Hardware First: Önce donanımı analiz et, sonra uygun model öner.
- Local First & Flexible Connectivity: İndirilen modeller internet olmadan yerel olarak çalışabilir; kurulum (Hugging Face çevrimiçi indirme veya yerel GGUF/offline paket içe aktarma) ve kullanım sırasında ağ erişiminin açık veya kapalı olması kullanıcının tercihine bırakılır.
- Privacy by Design: Zorunlu hesap, telemetri, uzak inference veya kullanıcı verisi aktarımı yok.
- Simplicity First: Normal kullanıcı için birkaç tıklama; uzman kullanıcı için ayrıntılı kontrol.
- Open Source: Kaynak kodu, dokümantasyon, lisanslar ve sürüm geçmişi erişilebilir olmalı.

### 1.1 Kesinleşmiş kararlar

| Konu | Karar |
|---|---|
| Marka | TARKON (`tarkon`) — Üst Marka: NidusByte (`io.nidusbyte.tarkon`) |
| Motto | Awaken Intelligence. (Ancient Power. Modern Intelligence.) |
| Konsept / Figür | Anatolian Core — Sekizgen Mührü (Tarkon Seal) |
| Hedef | Windows, macOS, Linux masaüstü |
| Çevrimiçi model kaynağı | Yalnızca Hugging Face |
| Katalog | Dinamik; sabit model listesi yok |
| Öneri motoru | Yerel, donanım ve kullanım amacı odaklı |
| Model çalıştırma | Yerel; ağ erişimi (çevrimiçi/çevrimdışı) kullanıcı seçimine bağlı |
| Dağıtım | Ücretsiz ve açık kaynak |
| Hesap / telemetri | Zorunlu hesap yok; telemetri yok |

### 1.2 Henüz onaylanmamış teknik kararlar

Aşağıdaki varsayımlar uygulanabilir bir başlangıç mimarisi sunar; kullanıcı tarafından kesinleştirilmiş teknoloji seçimleri değildir. Ajan ilk aşamada ADR (Architecture Decision Record) hazırlamalı; mevcut repo varsa önce onu incelemeli ve uyumsuz seçimleri dayatmamalıdır.

- Tauri 2 + React + TypeScript + Rust, Vite ve pnpm; SQLite ve OS credential store.
- İlk runtime: llama.cpp, GGUF, yerel `llama-server` alt süreci.
- İlk üretim kapsamı: metin tabanlı instruct/chat modelleri. Vision, embedding, diğer formatlar ve runtime'lar daha sonra.
- Önerilen lisans Apache-2.0; proje sahibi onayı gerekir. Model lisansları bağımsızdır.
- Önerilen başlangıç dağıtım matrisi Windows x64, Linux x64, macOS arm64; diğer mimariler test kapasitesine göre. Desteklenmeyen kombinasyonları destekleniyor diye gösterme.
- Türkçe ve İngilizce arayüz, sistem diline göre varsayılan; diğer diller sonraki aşama.

## 2. Kapsam ve ürün davranışı

| Modül | İşlev | Öncelik |
|---|---|---|
| Onboarding | Donanım tarama, kullanım amacı, öneri, ilk kurulum | MVP |
| Hardware Scanner | CPU, GPU, RAM, VRAM, disk, OS ve hızlandırıcılar | MVP |
| Discover | Hugging Face arama, filtre, repository ve dosya detayları | MVP |
| Compatibility Engine | Dosya/runtime uygunluğu, bellek tahmini ve sıralama | MVP |
| Download Manager | Kuyruk, ilerleme, duraklatma, devam, iptal, doğrulama | MVP |
| Runtime Manager | Güvenilir runtime edinme, doğrulama ve yaşam döngüsü | MVP |
| My Models | Kurulum, silme, yerel GGUF içe aktarma, sürümler | MVP |
| Auto Configuration | CPU/GPU offload, context ve profiller | MVP |
| Playground | Yerel metin sohbeti, streaming, durdurma, test | MVP |
| Settings | Dil, tema, dizin, kaynak sınırları, token, offline | MVP |
| Benchmark | TTFT, prompt/decode hızları, kaynak ölçümleri | v1 |
| Local API | Kullanıcı tarafından etkinleştirilen API erişimi | v1 |
| Offline Manager | Doğrulanmış dışa/içe aktarma paketi | v1 |
| Model update | Revision kontrolü, ayrı kurulum ve rollback | v1 |
| Vision/embedding/çoklu runtime | Uyumlu adapter ve doğrulanmış özellikler | LATER |

Kapsam dışı: bulut inference, model eğitimi/fine-tuning, RAG platformu, kullanıcı hesap sunucusu, mobil uygulama, otomatik sürücü yükleme, kendiliğinden LAN'a yayın, model lisansı veya erişim kısıtlaması aşma. Playground bir kurulum doğrulama aracı ve temel yerel sohbet ekranıdır; kapsamlı bir ChatGPT klonu değildir.

## 3. Kullanıcı akışı

1. İlk açılış: dil/tema seçimi, gizlilik ve internet kullanım açıklaması.
2. Hardware Scanner çalıştırılır; donanım verileri, algılanamayan alanlar ve mevcut boş alan gösterilir.
3. Kullanım amacı seçilir: genel sohbet, kodlama, muhakeme, Türkçe, belge metni, kaynak tasarrufu, kalite. MVP'de vision veya belge dosyası işleme hazır değilse açıkça sonraki sürüm etiketiyle gösterilir.
4. Hugging Face'ten adaylar getirilir. Kullanıcı donanım bilgisi Hugging Face'e gönderilmez; yalnızca model arama filtreleri/terimleri ve gerekli kimlik doğrulama kullanılır.
5. Model kartında quantization, dosya boyutu, tahmini RAM/VRAM, lisans, yayıncı, uygunluk ve gerekçe gösterilir.
6. Önerilen dosya/runtime/ayarlar bir kurulum planında sunulur; disk alanı, ağ indirme miktarı ve izinler belirtilir.
7. Kullanıcı onayıyla runtime ve model indirilir, doğrulanır, yerel kütüphaneye kaydedilir.
8. Runtime başlatılır, sağlık kontrolü ve kısa yerel test çalıştırılır. Test başarısızsa model kurulu fakat çalıştırma başarısız olarak işaretlenir.
9. Playground açılır; kullanıcı sohbet edebilir veya modeli durdurabilir. Kurulu model offline çalışmalıdır.

Alternatif akışlar: Hugging Face repo ID girme, yerel GGUF seçme, ağ yokken kurulu modeller, indirme yarıda kesilmesi, disk yetersizliği, gated model için izin isteme, runtime hata/CPU fallback.

## 4. Mimari

```mermaid
flowchart TD
  UI[React UI / Tauri WebView] --> IPC[Typed Tauri commands and events]
  IPC --> CORE[Rust application services]
  CORE --> HW[Hardware Scanner]
  CORE --> HF[Hugging Face Provider]
  CORE --> CE[Compatibility Engine]
  CORE --> DL[Download Manager]
  CORE --> RT[Runtime Supervisor]
  CORE --> DB[(SQLite + local manifests)]
  CORE --> KEY[OS credential store]
  HF --> HUB[Hugging Face Hub]
  DL --> HUB
  DL --> FS[Local model store]
  RT --> FS
  RT --> LLAMA[llama-server on loopback]
```

UI yalnızca tipli IPC üzerinden işlemleri başlatır; doğrudan shell, arbitrary file access veya uzak HTML çalıştırmaz. Ağ çağrıları, dosya işlemleri, süreç yönetimi ve secret kullanımı Rust katmanında kalır. Inference çıktısı backend tarafından UI'ya streaming event olarak aktarılır. Runtime adapter'ı sağlayıcıdan bağımsız olmalıdır. Model sağlayıcısı arayüzü olsa da üretimde sadece Hugging Face adapter'ı etkin olacaktır.

### 4.1 Önerilen depo düzeni

```text
tarkon/
  AGENTS.md                 # Bu dokümanın kısa ajan kuralları / referansı
  README.md
  LICENSE                   # Onay sonrası
  docs/
    PROJECT_SPEC.md          # Bu dosya
    adr/
    support-matrix.md
    security.md
    testing.md
  src/
    app/                    # route, layout, providers
    features/               # onboarding, discover, models, downloads, hardware,
                            # playground, settings, benchmark, api-server
    components/             # ortak erişilebilir UI
    lib/ipc/                # tipli invoke ve event client
    locales/{tr,en}/
    styles/
  src-tauri/
    src/
      commands/
      domain/
      services/{hardware,catalog,compatibility,downloads,models,runtime,benchmark,offline}/
      adapters/{huggingface,llama_cpp,platform,credentials}/
      storage/
      security/
    migrations/
    capabilities/
    tauri.conf.json
  assets/brand/              # TARKON Brand Kit'ten onaylı dosyalar
  tests/{fixtures,integration,e2e}/
  scripts/
  .github/workflows/
```

Mevcut depo farklıysa gereksiz büyük yeniden yapılandırma yapma. Domain katmanını OS, HTTP ve DB implementasyonlarından bağımsız tut. UI tipleri Rust sözleşmelerinden üretilebilir; sözleşme drift'ini CI ile kontrol et.

### 4.2 Önerilen bağımlılıklar

Tauri 2, React/TypeScript, Vite, pnpm; Rust serde, async runtime (Tokio), reqwest, rusqlite veya sqlx (birini seç), UUID, SHA-256, platform dizinleri, OS keychain adapter'ı, güvenilir GPU/CPU algılama kütüphaneleri. UI için hafif erişilebilir bileşenler ve i18n; ağır grafik/animasyon kütüphanesi ekleme. Gerçek sürümleri başlangıçta resmî dokümandan doğrula, lockfile'a sabitle; sürüm numarası uydurma. Tauri ve işletim sistemi build önkoşullarını README'de platform bazında belirt. Son kullanıcıya Node, Rust, Python, Docker ya da compiler kurdurma.

## 5. Donanım analizi

HardwareSnapshot şu alanları taşır: OS/version, arch, CPU adı, fiziksel/mantıksal çekirdek, komut setleri, total/available RAM, her GPU için vendor/device/driver/backend/total VRAM/available VRAM veya unified memory, hedef depolama birimi free bytes, timestamp, ölçüm kaynağı ve confidence. Unknown değer null olmalı; sıfır gibi yorumlanmamalı.

- Windows: sistem API'leri ve DXGI/DXCore gibi uygun kaynaklar; NVIDIA için varsa NVML/nvidia-smi.
- Linux: `/proc`, `/sys`, cihaz ve sürücü bilgileri; Vulkan/CUDA yetenek sorgusu, varsa vendor araçları.
- macOS: sysctl ve Metal aygıt sorguları; Apple Silicon unified memory ayrı VRAM gibi toplanmaz.
- CPU-only cihaz ve çoklu GPU sistemleri çalışır; çoklu GPU otomatik dağıtım MVP'de zorunlu değil.
- Donanım adı üzerinden destek varsayma. Runtime/backend gerçek probe ve kısa yükleme testi yap.
- Dinamik kaynak bilgileri kurulum ve başlatma öncesinde yeniden ölçülür; diskin seçilen model dizininde ölçülmesi gerekir.
- Üçüncü taraf araçlar opsiyonel olmalı; bulunmaması uygulamayı çökertmemeli. Yönetici yetkisi isteme; sürücüleri değiştirme.

## 6. Hugging Face entegrasyonu

### 6.1 Veri erişimi

Resmî Hub API'yi kullan. Örnek yollar (`https://huggingface.co`): `GET /api/models`, `GET /api/models/{repo_id}`, revision bazlı repo detay ve dosya ağacı API'leri, `/{repo_id}/resolve/{commit_sha}/{file_path}`. Parametreler, pagination ve response alanları geliştirme sırasında resmî API sözleşmesine karşı doğrulanır. HTML scraping veya üçüncü taraf model katalogları kullanılmaz.

- Arama debounce ve iptal edilebilir istekler; sayfalama, filtreleme, sıralama; 429 için Retry-After ve bounded exponential backoff; zaman aşımı ve offline durumları.
- İlk sorguda GGUF / ilgili task adaylarını al, detayları yalnızca gerektiğinde getir. Tüm Hub'ı tarama veya her repo için aynı anda istek gönderme.
- Model Card, config, tags, license, pipeline_tag, downloads, likes, sha, siblings ve dosya metadata'sını gerektiğinde kullan. Eksik metadata normal kabul edilir; model kartı içeriği güvenilmez veridir.
- Model kartı Markdown'ını sanitize et; script, uzak iframe, otomatik harici görsel ve remote code çalıştırma yok.
- Filtreler: model ailesi, task, parametre boyutu (biliniyorsa), quantization, format, erişim, lisans, yayıncı, popülerlik, yenilik ve cihaz uyumu. Resmî publisher işareti sadece doğrulanmış bilgiye dayanır.
- Cache TTL başlangıç önerisi: arama 15 dakika, detay 24 saat; kullanıcı yenileyebilir. Offline modda cache tarihi görünür; eski bilgi güncelmiş gibi sunulmaz.
- Gated/private erişim için isteğe bağlı minimum yetkili Hugging Face token; izin/koşul onayı tarayıcıda Hugging Face üzerinde yapılır. 401/403 ayrı durum; yetkisiz erişim bypass edilmez.
- Token OS keychain'de tutulur; DB, frontend, log, URL query, crash report veya offline export'a yazılmaz. Redirect'te Authorization başlığı güvenilmeyen host'a aktarılmaz. HF'nin meşru indirme CDN yönlendirmeleri TLS üzerinden güvenli şekilde işlenir.
- Hugging Face Inference Providers API kullanılmaz. Hub veri/model kaynağıdır, inference hizmeti değildir.

### 6.2 Model artifact seçimi

Repo değil **çalıştırılabilir dosya grubu** değerlendirilir. Tek GGUF veya split GGUF shard seti tam olarak belirlenmeli; eksik shard varsa kurulum engellenir. Aynı repository içindeki farklı quantization dosyalarının tamamını indirme. Vision projector, adapter, embedding ve base-only model gibi farklı türleri MVP'de otomatik sohbet modeli olarak kurma. Dosya uzantısı tek başına uyumluluk kanıtı değildir; GGUF header, mimari, tensor bilgisi ve runtime desteği kontrol edilir. İndirilen model kartı ve lisansın snapshot'ı ilgili revision ile saklanır. Safetensors keşifte gösterilebilir ancak destek eklenmedikçe kurulabilir değildir.

## 7. Uyumluluk ve öneri motoru

### 7.1 Hard gates ve tahmin

1. Task ve artifact formatı destekleniyor mu?
2. Model mimarisi seçilen runtime sürümünde destekleniyor mu? Bilinmiyorsa Unverified.
3. Dosyalar tamam mı, erişim izni var mı, disk bütçesi yeterli mi?
4. RAM/VRAM ve runtime özellikleri uygun mu? CPU fallback mümkün mü?
5. Context hedefi, KV cache, scratch buffer ve OS rezerviyle kaynak planı üret.

```text
weight_bytes ≈ GGUF tensor bytes (yoksa gerçek dosya toplamı ile muhafazakâr tahmin)
KV_bytes ≈ 2 × layers × context_tokens × kv_heads × head_dim × bytes_per_element
estimated_working_set = resident_weights + KV_cache + compute_buffers + runtime_overhead
available_budget = measured_available_memory - safety_reserve
```

KV formülü yalnızca standart attention mimarileri için kaba yaklaşım; MLA, recurrent/hybrid, sliding-window, farklı cache quantization ve multimodal mimarilere koşulsuz uygulanmaz. Mimariye özel hesap veya Unverified kullan. CPU/GPU weight dağılımı tensor/layer bazında tahmin edilir; VRAM ve RAM ayrı bütçelerle ele alınır, unified memory çift sayılmaz. mmap, OS page cache ve peak allocations dikkate alınır. Disk planına `.part`, shard, geçici extraction ve varsa eski revision da eklenir. Tahminler garanti değildir; gerçek ölçümle iyileştirilir.

### 7.2 Başlangıç sınıflandırması (önerilen, ayarlanabilir)

| Durum | Anlamı |
|---|---|
| Optimal | Destek doğrulandı; önerilen context ile rahat bellek payı, beklenen iyi performans |
| Compatible | Destek doğrulandı; kaynak planı yeterli, CPU/hybrid gerekebilir |
| Limited | Daha küçük context/CPU offload ile çalışması mümkün, hız veya kaynak kısıtı var |
| Incompatible | Hard gate başarısız veya güvenli çalışma planı yok |
| Unverified | Yeterli bilgi veya backend doğrulaması yok; otomatik öneride üst sıraya çıkarma |

Erişim izni ve indirme durumu uyumluluktan ayrı alanlardır. Başlangıç planında kullanılabilir bütçenin örneğin %80'inden az kullanım rahat, %80–95 arası sınırlı pay olarak değerlendirilebilir; eşikler cihaz/probe sonuçlarına göre ayarlanır, %100'e zorlanmaz. OS rezervi minimum 1–2 GiB gibi sabit bir başlangıç önerisinin yanı sıra dinamik kaynak ölçümüne dayanmalıdır; düşük RAM cihazlarında güvenli plan mümkün değilse kurulum zorlanmaz.

### 7.3 Sıralama

Hard gate başarısız adaylar varsayılan önerilerden çıkar. Uygun adaylara açıklanabilir 0–100 skor: kaynak uygunluğu %35, görev uyumu %25, tahmini kalite %20, performans %15, metadata güveni %5 (başlangıç ağırlıkları). Bilinmeyen kalite/hız için kesin skor uydurma; belirsizliği ayrıca göster, ilgili bileşeni nötr/eksik veri olarak işaretle. Popülerlik kalite garantisi değildir. Kullanıcı kalite/hız odaklı profille ağırlıkları değiştirebilir. Quantization önerisi otomatik yapılır fakat Q4_K_M her zaman en iyi kabul edilmez; model ailesine göre uyum ve bellek bütçesi değerlendirilir. Her önerinin yanında 2–4 gerekçe, sınırlama, tahmin confidence ve seçilen dosya gösterilir.

Örnek çıktı (temsili, gerçek model ölçümü değildir): 32 GiB RAM / 6 GiB VRAM cihazda bir küçük GGUF modeli GPU ağırlıklı, daha büyük model hybrid çalışabilir; uygunluk ancak gerçek artifact ve runtime ile belirlenir. Üretim kataloğunda model isimleri hardcode edilmez.

## 8. İndirme ve kurulum yönetimi

Durum makinesi: `queued → resolving → downloading → verifying → installing → completed`; ara durumlar `paused`, `failed`, `cancelled`, `waiting_for_space`, `waiting_for_auth`. Geçişleri backend doğrular.

- Revision commit SHA'ya sabitlenir. Dosya path, size, hash (güvenilir kaynakta varsa), ETag ve progress persist edilir.
- `.part` ile atomik kurulum; resume için Range/If-Range kullanımı sunucu yanıtına göre doğrulanır. 206/Content-Range uyuşmazsa güvenli yeniden başlat; 200 yanıtını mevcut parçaya ekleme.
- Kaynak güvenilir SHA-256 sağlamıyorsa boyut/format kontrolü ve yerel SHA-256 hesapla; bunun kaynak doğrulaması olmadığını açıkça kaydet. ETag her zaman SHA-256 değildir.
- İndirme sürerken hız, ilerleme, tahmini süre (biliniyorsa), boyut, iptal ve duraklatma. Retry sınırlı; kesinti sonrası güvenli resume. Aynı dosyayı eşzamanlı iki kez indirme.
- Path traversal, symlink escape, ZIP bomb, DLL hijacking, dosya isimleri, izinler ve disk kotasına karşı önlem. Arşivdeki executable'ları kullanıcı model repo'sundan çalıştırma.
- Dosyaları doğrulamadan `installed` yapma; transaction/atomic rename kullan. Çökme sonrası orphan `.part` ve DB uyuşmazlığını uzlaştır.
- Kullanıcı dosya silme niyetini doğrular; aktif model durdurulmadan dosyası silinmez. Harici kaynak dosyayı otomatik silme. Shared blob refcount varsa son referans kalkana dek koru.
- Model update eski revision'ı sessizce değiştirmez. Yeni revision ayrı kurulur, kullanıcı onayıyla geçilir; rollback mümkün.

## 9. Runtime yönetimi ve optimizasyon

### 9.1 llama.cpp adapter (önerilen)

İlk runtime, güvenilir upstream release veya CI'da üretilmiş imzalı/manifest ile doğrulanmış paket. Model kaynağı yalnız Hugging Face olsa da runtime ikilileri kendi doğrulanmış dağıtım kanalından gelebilir. Runtime sürümü manifest'te sabitlenir; her release kombinasyonu test edilir. CPU paketi mümkünse temel fallback olarak dağıtılır. GPU backend seçimi: macOS Metal; NVIDIA CUDA veya test edilmiş Vulkan; AMD/Intel Vulkan, ROCm/HIP yalnız doğrulanmış kombinasyonlarda. Genel CPU fallback. Gerekli sürücüyü ve resmi dokümanı göster, sürücüyü otomatik kurma.

Örnek (flags seçilen runtime sürümüyle test edilmelidir):

```sh
llama-server -m /absolute/local/model.gguf --host 127.0.0.1 --port 18473 -c 4096 -t 4 -ngl 0
```

Bu komut uygulama içi örnektir; gerçek port dinamik seçilir, dosya path'i ve her argüman ayrı OS argument olarak iletilir. Shell string interpolation yok. Kullanıcıdan arbitrary CLI komutu alınmaz. Runtime flag'leri pinned sürümün `--help` ve resmî docs ile doğrulanır. Gerekli API auth seçilen sürümde destekleniyorsa ephemeral secret ile etkinleştirilir; argüman/log üzerinden secret sızıntısına dikkat edilir.

Supervisor durumları: `not_installed`, `ready`, `starting`, `loading`, `running`, `stopping`, `stopped`, `error`. PID sahipliği, process handle, timeout, exit code ve bounded log; rastgele PID öldürme yok. Uygulama kapanırken alt süreçleri güvenli şekilde sonlandır; kullanıcı ayrıca background çalışma açmadıkça açık bırakma. Health check (`/health` veya adapter'ın doğruladığı eşdeğer endpoint), streaming test, model load timeout, port collision recovery. Process crash'te sonsuz restart yok.

### 9.2 Profiller

| Profil | Davranış |
|---|---|
| Eco | Düşük context/batch, muhafazakâr kaynak sınırı, enerji tüketimini azaltma hedefi |
| Balanced | Kullanılabilir belleğe göre dengeli context, thread ve offload |
| Performance | Test edilmiş üst kaynak sınırlarında yüksek throughput; OS rezervi korunur |
| Custom | Kullanıcı context, threads, GPU layers, batch, KV cache, mmap ve desteklenen diğer parametreleri düzenler |

Flash attention, cache tipi, GPU layer ve diğer parametreler yalnız runtime/backend destekliyorsa açılır. Başlangıç context 2048/4096 gibi muhafazakâr değer; model maksimumu otomatik kullanılmaz. Başlatma başarısızlığında OOM sınıflandır, context/batch azalt veya CPU fallback öner; değişiklikleri kullanıcıya göster. Profil performans iddiası ancak benchmark ile ölçülür.

## 10. Playground, benchmark ve yerel API

Playground: model seç, başlat/durdur, prompt gönder, token streaming, generation cancel, temperature/top-p/max tokens gibi doğrulanmış seçenekler, token/context durumu, hata mesajı. Chat template runtime'ın doğrulanmış model metadata'sından veya kullanıcı seçimiyle gelir; tahmini template ile bozuk sohbet üretme. Markdown/code sanitize edilir. Sohbet kaydetme varsayılanı kullanıcı tercihine bağlı; geçici sohbet ve geçmiş silme sun. Prompt içeriği loglara yazılmaz. MVP'de tek aktif model; eşzamanlı model yönetimi LATER.

Benchmark: standart sabit prompt ve generation limitiyle cold/warm ayrımı, TTFT, prompt tokens/s, generation tokens/s, peak RAM/VRAM (ölçülebiliyorsa), süre, runtime revision, hardware snapshot, model artifact hash, context/batch/backend. En az bir warmup ve üç ölçüm önerilir; median ve koşullar gösterilir. Token sayısı ölçülemiyorsa tahmin olarak işaretle. Benchmark sonuçları yerel kalır.

Local API: iç inference server loopback'te çalışır; dış uygulamalara API sunumu varsayılan kapalı. v1'de kullanıcı etkinleştirdiğinde kontrollü loopback gateway, API anahtarı, request size/concurrency/time limits, açıkça izin verilen CORS, `/v1/models` ve `/v1/chat/completions` gibi doğrulanmış alt küme. OpenAI uyumluluğu tam kapsam iddiası değildir. LAN erişimi MVP/v1 kapsamı dışı; `0.0.0.0` bind yasak. İç backend erişimi için ayrı secret ve dış API erişimi kapalı olsa da iç süreç güvenliği korunur.

## 11. Veri modeli ve depolama

Platformun standart app data/cache/config dizinlerini kullan (Windows LocalAppData, macOS Application Support, Linux XDG). Model dizini kullanıcı tarafından değiştirilebilir. Dosya taşıma sırasında boş alan, izin, atomik geçiş ve rollback kontrol edilir.

```text
app-data/
  db/nidusbyte.sqlite
  models/{internal-id}/{commit-sha}/manifest.json + artifact files
  runtimes/{runtime}/{version}/{platform-backend}/
  downloads/*.part
  cache/hf/
  logs/
  exports/
```

| Entity | Minimum alanlar |
|---|---|
| HardwareSnapshot | id, capturedAt, os, cpu, gpus, ram, disks, capabilities, confidence |
| CatalogModel | repoId, revision, metadata, task, license, gated, cachedAt |
| Artifact | id, repoId, commitSha, paths[], sizes[], hashes[], format, quantization, architecture |
| InstalledModel | id, artifactId, localPath, installedAt, status, provenance, runtimeConfigId |
| DownloadJob | id, artifactId, state, bytesDone, bytesTotal, validators, errorCode, updatedAt |
| RuntimeInstall | id, version, backend, platform, manifestHash, status |
| RuntimeConfig | id, modelId, runtimeId, profile, context, threads, gpuLayers, batch, options |
| BenchmarkResult | id, modelId, runtimeId, snapshotId, config, metrics, timestamp |
| Settings | schemaVersion, language, theme, paths, offline, resource limits |
| ChatSession (opsiyonel) | id, modelId, messages, createdAt, updatedAt |

> **Güncel durum (ADR-0006):** `v1.2.x` SQLite kullanmaz; kalıcı durum app-data kökünde sürümlü JSON dosyalarında tutulur (`settings.json`, `downloads_history.json`, `benchmarks.json`, `model_prefs.json`, `chats/*.json`). Yukarıdaki `db/nidusbyte.sqlite` yolu hedef tasarımdır ve SQLite, `v1.4.0` Local Knowledge ile birlikte değerlendirilecektir. Ayrıntı: [`docs/adr/0006-json-file-persistence.md`](adr/0006-json-file-persistence.md).

DB migration sürümlü ve transaction'lı. JSON manifest schemaVersion taşır. Kullanıcı secret'ları keychain'de, veritabanında yalnız referans ID. Yerel import provenance `local` olarak kaydedilir, Hugging Face doğrulanmış yayıncı gibi gösterilmez. Public/private model cache erişimini ayır; logout sonrası private metadata'yı temizleme seçeneği sun.

### 11.1 Offline paket

v1: seçilen model dosyaları, pinned runtime (hedef platform için), lisans/model card, SHA-256 manifest, ayarlar ve schema version içeren export. Token, chat, private user data, log eklenmez. Model yeniden dağıtım lisansı ve gated koşulları export öncesi kontrol edilir; izin belirsizse paket paylaşılabilir olarak sunulmaz. Import path/size/hash doğrular, hedef platformu kontrol eder, executable runtime'ı yalnız güvenilir imzalı/pinned manifest ile kabul eder. Kullanıcı kurulum ve kullanım sırasında çevrimiçi veya çevrimdışı modu esnek biçimde seçebilir: offline mod açıldığında katalog, indirme, updater, remote asset ve diğer uygulama ağ istekleri engellenir ve kurulu modeller tamamen çevrimdışı çalışır; online modda ise kullanıcı talebiyle Hugging Face araması, indirme ve revision kontrolü yapılabilir (inference yine cihaz üzerinde yerel kalır).

## 12. IPC sözleşmeleri

Aşağıdaki adlar önerilen API sözleşmesidir; Tauri command/event implementasyonu tipli ve testli olmalıdır. Her command hata halinde `{code,message,retryable,details?}` döndürür; details secret içermez.

| Command | Input → Output |
|---|---|
| hardware_scan | `{force}` → HardwareSnapshot |
| catalog_search | `{query,filters,cursor}` → `{items,nextCursor,cachedAt}` |
| catalog_details | `{repoId,revision}` → CatalogModel + Artifact[] |
| compatibility_evaluate | `{artifactId,profile,task,snapshotId}` → CompatibilityReport |
| installation_plan | `{artifactId,profile,targetPath}` → plan + disk/runtime estimates |
| installation_start | `{planId}` → jobId |
| download_pause/resume/cancel | `{jobId}` → job status |
| models_list/import/delete | typed model IDs/path + confirm token → result |
| runtime_start/stop/status | `{modelId,configId?}` → state |
| inference_generate/cancel | `{modelId,messages,options}` / `{requestId}` → requestId/result |
| benchmark_run | `{modelId,configId}` → benchmarkId |
| settings_get/update | typed patch → settings |
| hf_token_set/remove | token yalnız güvenli IPC → success |
| offline_export/import | typed selection/path → jobId |

Events: `download.progress`, `download.state`, `runtime.state`, `inference.delta`, `inference.done`, `benchmark.progress`, `hardware.updated`. Her event ilgili job/request ID ve monoton sequence taşımalı; UI sayfa değişince subscription'ı temizler. Yüksek frekanslı ilerleme olaylarını throttle et. Uzun işlem UI thread'i bloklamaz. Bir command'ın çıktısını yetkili kullanıcı işlemi olmadan başka destructive command'a dönüştürme.

## 13. UI/UX ve marka

Navigasyon: Overview, Discover, My Models, Downloads, Playground, Hardware, Benchmark, API Server, Settings. MVP'de hazır olmayan ekranlar sahte işlev göstermemeli; gizle veya açıkça planlandı etiketi koy.

- Overview: donanım özeti, kurulu/çalışan model, önerilen sonraki eylem, indirme durumu.
- Discover: arama, filtre paneli, model kartları, uygunluk gerekçeleri, detay ve kurulum planı.
- My Models: revision, quantization, boyut, local path, runtime, start/stop/delete.
- Downloads: kuyruk, hız, ilerleme, pause/resume/cancel, hata kurtarma.
- Hardware: kaynak değerleri ve backend desteği, unknown alanlar ve yeniden tarama.
- Playground: erişilebilir sohbet, streaming, model profili, hata ve durdurma.
- Settings: dil, tema, cache, model dizini, HF token, offline, resource limits, log temizleme.

Her ekran loading/empty/error/offline/success durumlarına sahip olmalı. Klavye navigasyonu, focus ring, screen reader labels, reduced motion, ölçeklenebilir metin, responsive masaüstü layout. Hata mesajları çözüm yolu içermeli. WCAG 2.2 AA hedefle; kontrastı otomatik test et, yalnız renkle durum aktarma.

### 13.1 Görsel standart

| Token | HEX | Rol |
|---|---|---|
| Tarkon Green | #133930 | Birincil marka rengi; açık temada birincil aksiyon |
| Pale Jade | #EEF9F7 | Açık tema zemini / koyu tema metni |
| Dark Forest | #1F2423 | Koyu tema zemini / açık tema metni |
| Jade Accent | #3DD6B5 | Koyu temada birincil aksiyon ve odak halkası |

Tek doğruluk kaynağı [`src/styles/tokens.css`](../src/styles/tokens.css) dosyasıdır; bu tablo oradaki değerlerin özetidir. Uygulamadaki Pale Jade ve Dark Forest tonları, kontrast için `v1.2.2`'de Brand Kit'teki `#EBFAF7` / `#1E2927` değerlerinden hafifçe ayarlanmıştır. Açık temada kontrastı yetersiz açık yeşil metin yerine Tarkon Green veya erişilebilir neutral kullan. Başlık Space Grotesk, UI IBM Plex Sans, teknik veri IBM Plex Mono (lisans ve font dosyaları doğrulanarak yerel bundle; CDN yok). Marka figürü Anatolian Core — sekizgen Tarkon Mührü (Tarkon Seal). Motto tam olarak `Awaken Intelligence.`. Sağlanan logo ve ikonları koru, yeni marka/renk üretme. Onaylı SVG/PNG, favicon, app icon ve CSS/JSON token dosyaları `assets/brand/` altındadır (kaynak: `TARKON_Brand_Kit`); küçük ikon görünümü manuel test gerektirir. Arayüzde gereksiz neon, glow ve gradient kullanma. Kurumsal tanıtım ve marka kılavuzu referans materyallerdir; teknik kabul kriteri bu spesifikasyondur.

## 14. Güvenlik, gizlilik ve dağıtım

- Telemetri, üçüncü taraf analitik, remote font ve crash upload yok. Kullanıcı tarafından istenen dışa aktarım dışında prompt, sohbet ve donanım verisi cihaz dışına gitmez.
- Ağ erişimi kullanıcı seçimine bağlıdır (esnek Online / Offline modu): kullanıcı kurulumu çevrimiçi (Hugging Face Hub) veya çevrimdışı (yerel GGUF / offline paket) olarak yapabilir, kullanım sırasında internet erişimini dilediği zaman açıp kapatabilir. Offline modu etkinleştirildiğinde tüm uygulama ağ istemcilerinde uygulanır; işletim sistemi veya bağımsız üçüncü taraf süreçler için ağ firewall garantisi verilmez. Çevrimiçi modda dahi telemetri, uzak inference veya izinsiz veri aktarımı yapılmaz.
- En az yetkiyle Tauri capabilities, sıkı CSP, uzak navigasyon/HTML/JS kapalı, shell allowlist yerine dar backend komutları. Dosya path'leri canonicalize ve güvenli root kontrolü.
- Model repo'sundan Python/JS/binary çalıştırma ve `trust_remote_code` yok. Model parsing de attack surface olduğundan runtime güncel güvenlik yamaları ve process isolation mümkün oldukça uygulanır. Arbitrary GGUF güvenli diye garanti verme.
- TLS doğrulaması devre dışı bırakılmaz; güvenilir runtime manifest ve checksum/imza; SBOM, dependency audit ve üçüncü taraf lisans bildirimleri.
- Local API loopback; auth, rate limit, CORS ve log redaction; model server'ın internet erişimine ihtiyaç duymaması.
- Uygulama sürümleri GitHub Releases üzerinden veya proje sahibinin onaylı kanalıyla; model indirme HF'den. Update kontrolü kullanıcı tarafından yönetilir, offline modda yok. İmzasız updater kabul etme.
- Windows installer (MSI/NSIS seçimi ADR), macOS DMG + imza/notarization, Linux AppImage/deb başlangıç önerisi. OS imzalama hesapları/sertifikaları yoksa release'i imzalı diye sunma; engeli açıkça kaydet.
- Kurulum/kaldırma sırasında model verisi için açık koruma/silme seçimi; kullanıcı dosyaları varsayılan olarak korunur.
- Marka/alan adı/motto tescil kontrolü ve açık kaynak lisans seçimi yayın öncesi proje sahibine bağlıdır.

## 15. Aşamalı geliştirme planı ve kabul kriterleri

Her aşama ayrı, çalışır ve test edilebilir değişiklik olmalı. Sonraki aşamaya geçiş önceki kabul testleri veya açıkça kaydedilmiş blokajlarla yapılır. Aşamaları sahte ekranlarla tamamlanmış sayma.

| Aşama | İşler | Kabul kriteri |
|---|---|---|
| 0 — Foundation | Repo inceleme, ADR, scaffold, CI, i18n, brand assets, IPC iskeleti | Clean checkout build/lint/test; TR/EN ve tema; mock olmayan boş durumlar |
| 1 — Hardware | Platform adapter, snapshot, capability probe, disk kontrol | CPU-only ve GPU fixture testleri; gerçek cihaz taraması; unknown doğru |
| 2 — Catalog | HF search/details/cache/pagination, auth, sanitize | Gerçek HF araması; offline cache; 401/403/429 ve eksik metadata testleri |
| 3 — Compatibility | Artifact grouping, hard gates, estimates, score, plan | RAM/VRAM/unified memory/split GGUF fixture testleri; gerekçeli öneri |
| 4 — Install | Runtime manifest, downloader, resume, verify, model store | Kesinti sonrası resume; bozuk dosya reddi; disk yetersizliği; atomic kurulum |
| 5 — Execute | Supervisor, auto config, health check, playground | Küçük test GGUF ile yerel token üretimi; stop/cancel; OOM/fallback handling |
| 6 — MVP polish | Model yönetimi, settings, hata recovery, erişilebilirlik | Fresh install → discover → install → offline inference → uninstall senaryosu |
| 7 — Benchmark/API | Ölçüm ve isteğe bağlı loopback gateway | Tekrarlanabilir ölçüm; kapalı API; auth/rate limit/cancel testi |
| 8 — Offline/updates | Export/import, revision update ve rollback | Ağ engelliyken import/run; hash/path saldırısı reddi; eski revision rollback |
| 9 — Release | OS build matrix, imza, SBOM, docs, gerçek cihaz QA | Hedef OS paketleri doğrulanmış; bilinen eksikler ve destek matrisi yayınlanmış |

### 15.1 MVP tanımı

Aşama 0–6. Kullanıcı temiz kurulumu açıp donanımını görebilmeli, Hugging Face'ten uyumlu bir GGUF seçip indirmeli, runtime'ı çalıştırmalı, ağ bağlantısı kapalıyken prompt gönderebilmeli ve modeli yönetebilmelidir. v1.0 ancak aşama 7–9 ve doğrulanmış release koşulları tamamlandığında kullanılmalıdır.

## 16. Test stratejisi

- Unit: bellek hesapları, hard gates, scoring, quantization/shard parsing, URL/path doğrulama, state machine, redaction, DB migrations.
- Integration: yerel mock HTTP server ile pagination, 429, gated/private, redirect auth leak, expired signed URL, 206 resume, 200 reset, hash mismatch, cancellation, disk failure.
- Runtime: fake process ile timeout/crash/port collision; pinned gerçek küçük GGUF ile opt-in smoke test. Fixture lisansı doğrulanır; devasa model CI'da otomatik indirilmez.
- E2E: onboarding, model keşfi/kurulum, restart recovery, import/delete, offline inference, TR/EN ve dark/light.
- Security: path traversal, archive bombs, malicious Markdown, invalid IPC, arbitrary command args, tampered runtime, token leakage, API auth/CORS.
- Platform QA: Windows x64 CPU + doğrulanmış GPU, Linux x64 CPU/Vulkan veya CUDA, macOS arm64 Metal. Donanım kombinasyonu gerçek cihazda test edilmediyse `unverified` yaz. CI başarıları GPU performans doğrulaması değildir.
- Performans: uygulama startup, bellek kullanımı, 100+ katalog kaydı UI responsiveness, büyük dosya streaming (RAM'e tamamı yüklenmez).
- Offline kabul testi: ağ engelliyken uygulamayı yeniden başlat, kurulu model ile inference üret, DNS/HTTP girişimlerini izle. Ağ yoksa katalog yenileme açık hata ile sonuçlanmalı.

## 17. Codex ve diğer AI kodlama ajanları için çalışma kuralları

1. Önce bu dosyayı ve varsa `AGENTS.md`, README, lockfile, mevcut mimari ve git durumunu oku. Kullanıcının mevcut değişikliklerini silme, revert etme veya izinsiz overwrite yapma.
2. Kesinleşen gereksinimleri koru. Önerilen stack, lisans, minimum OS ve dağıtım kararlarını ADR'de açıkla. Gerçek paket/API/flag sürümlerini resmi upstream dokümantasyonundan doğrula.
3. İlk görev aşama 0'dır; tüm ürünü tek seferde üretme. Her aşamada küçük, review edilebilir commit'ler; bir sonraki aşamaya geçmeden kabul kriteri ve test durumunu raporla.
4. Kod gerçek işlev sağlamalı. Mock ve fixture yalnız test/dev modunda; üretimde sahte donanım, sahte öneri, sahte benchmark, sahte download veya success durumu yok.
5. TypeScript strict, Rust fmt/clippy, hata yönetimi, migration ve typed IPC. Büyük bağımlılık eklemeden önce gerekçesini yaz. Secrets veya model dosyalarını git'e ekleme.
6. Testleri gerçekten çalıştır. Çalıştırılmayan testleri geçti diye belirtme. Donanım/OS eksikliği nedeniyle doğrulanamayan kombinasyonları açıkça listele.
7. Ağ, model, runtime ve OS işlemlerinde least privilege; kullanıcı adına izinsiz sürücü kurma, destructive komut, sistem ayarı, dışa paylaşım veya GitHub push/release yapma.
8. Ürün metinleri Türkçe/İngilizce locale üzerinden; hardcoded UI string yok. Marka varlıklarını mevcut paket üzerinden kullan, görsel kimliği değiştirme.
9. Her görev sonunda: değişen dosyalar, kararlar, çalıştırılan komut/test ve gerçek sonuç, bilinen eksikler, bir sonraki mantıklı görev. `docs/support-matrix.md` ve README güncel kalmalı.
10. Belirsizlikte güvenli, geri alınabilir çözüm seç; ürün kapsamını veya onaylı gereksinimleri sessizce değiştirme. Kritik kararlar için alternatif ve etkilerini ADR'ye yaz.

### 17.1 İlk uygulama talimatı (ajana doğrudan verilebilir)

> Tarkon deposunu incele ve bu spesifikasyonu ürünün tek teknik referansı olarak kullan. Henüz tüm modülleri kodlama. Aşama 0 için mevcut yapıyı değerlendir, teknik varsayımları ADR olarak yaz, uygun bir Tauri 2 + React + TypeScript + Rust scaffold (veya mevcut onaylı mimari) kur, tipli IPC ve domain iskeletini oluştur, marka tokenları ve TR/EN i18n ekle, temel navigasyonu gerçek boş durumlarla hazırla, lint/test/build komutlarını CI'a ekle. Uygulama verisi ve secret'ları depoya yazma. Sonuçta değişiklikleri, test çıktısını, bloke olan maddeleri ve Aşama 1 planını raporla. Onaylanmamış teknoloji kararlarını kesinleşmiş gibi gösterme.

## 18. Resmî teknik referanslar

Aşağıdaki bağlantılar başlangıç referanslarıdır; sürüm sabitlemeden önce tekrar doğrulanmalıdır.

- Hugging Face Hub API: https://huggingface.co/docs/hub/api
- HF model info ve list API: https://huggingface.co/docs/huggingface_hub/package_reference/hf_api
- HF indirme: https://huggingface.co/docs/huggingface_hub/en/guides/download
- HF gated modeller: https://huggingface.co/docs/hub/models-gated
- HF access tokens: https://huggingface.co/docs/hub/security-tokens
- llama.cpp: https://github.com/ggml-org/llama.cpp
- Runtime server: https://github.com/ggml-org/llama.cpp/tree/master/tools/server
- Build/backend: https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md
- Runtime releases: https://github.com/ggml-org/llama.cpp/releases
- GGUF: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md
- Tauri sidecar: https://v2.tauri.app/develop/sidecar/
- Tauri capabilities: https://v2.tauri.app/security/capabilities/
- Tauri updater: https://v2.tauri.app/plugin/updater/
- WCAG 2.2: https://www.w3.org/TR/WCAG22/

## 19. Açık kararlar / yayın blokajları

Stack ve lisans sahibi onayı; gerçek runtime/backend matrisi; minimum OS sürümleri; OS imzalama ve dağıtım altyapısı; gerçek cihaz benchmarkları; desteklenen GGUF mimari listesi; erişilebilirlik ve ikon testi; marka tescili, motto ve alan adı kontrolü. Bu belge uygulamayı kurmaz, GitHub deposu oluşturmaz ve herhangi bir kodun çalıştığını iddia etmez.
