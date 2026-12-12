<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/primary-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/primary-light.png" />
    <img src="assets/brand/primary-dark.png" alt="NidusByte — Native by Nature. Intelligent by Design." width="420" />
  </picture>
</p>

<h3 align="center">Yerel yapay zekâ kurulum, optimizasyon ve yönetim platformu</h3>

<p align="center">
  <strong>Native by Nature. Intelligent by Design.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-0D9488?style=flat-square" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Stage-0%20Foundation-626D43?style=flat-square" alt="Stage 0 Foundation" />
  <img src="https://img.shields.io/badge/Platforms-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS%20Apple%20Silicon-1C242E?style=flat-square" alt="Target Platforms" />
  <img src="https://img.shields.io/badge/Models-Hugging%20Face%20Hub-30D5C8?style=flat-square&logoColor=0D1117" alt="Hugging Face Hub" />
</p>

<p align="center">
  <img src="assets/brand/github-social-preview.png" alt="NidusByte Sosyal Önizleme" width="100%" />
</p>

---

## Anadolu Kökenli. Yerel Zekâ Odaklı.

**NidusByte**, kişisel bilgisayarlarda yerel yapay zekâ modellerini teknik bilgiye ihtiyaç duymadan keşfetmeyi, kurmayı, optimize etmeyi, çalıştırmayı ve yönetmeyi sağlayan ücretsiz ve açık kaynaklı, platformlar arası bir masaüstü uygulamasıdır.

- **Nidus** *(Latince)*: *Yuva* — **Byte**: *Dijital bilginin birimi*. Birlikte, zekânın kullanıcının kendi cihazında kendine ait bir yer bulmasını simgeler.
- **Anadolu Yaban Koyunu** figürü; çevreye uyum, dayanıklılık ve doğal yaşam alanıyla bağ kurma düşüncesini temsil eder.

> **Durum Notu:** Proje aktif ve aşamalı geliştirme sürecindedir (**Aşama 0 — Foundation** tamamlandı). Aşağıdaki modüllerin tamamı [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) yol haritasına göre aşama aşama geliştirilmektedir.

---

## Temel İlkeler

| İlke | Yaklaşım |
|---|---|
| **Hardware First** | Önce CPU, GPU, RAM, VRAM/birleşik bellek ve disk kapasitesi gerçek olarak ölçülür; öneriler cihazın gerçek kapasitesine göre yapılır. |
| **Local First** | İndirilen modeller internet bağlantısı olmadan, tamamen cihaz üzerinde çalışır. |
| **Privacy by Design** | Zorunlu hesap, telemetri, uzak inference, uzak font veya kullanıcı verisi aktarımı yoktur. |
| **Open Source** | [Apache-2.0](LICENSE) lisansı ile ücretsiz ve açık kaynaklıdır. Model ağırlıkları kendi yayıncı lisanslarına tabidir. |

---

## Nasıl Çalışır?

**Keşfet. Kur. Optimize et. Çalıştır.**

1. **Donanımı Tara** — Sistem kapasitesini (CPU, GPU, RAM, VRAM/birleşik bellek, hedef disk) ölç.
2. **Model Keşfet** — Yalnızca resmî **Hugging Face Hub API** üzerinden dinamik katalog sorgula (sabit/hardcoded liste yok).
3. **Uyumu Değerlendir** — GGUF formatı, bellek/KV bütçesi ve runtime desteğini şeffaf gerekçelerle puanla.
4. **Kur ve Yapılandır** — Devam ettirilebilir, doğrulamalı indirme ve cihazına uygun context/offload profilleri (Eco, Balanced, Performance, Custom).
5. **Test Et ve Çalıştır** — Yerel `llama.cpp` runtime ile çevrimdışı Playground sohbeti ve performans ölçümü.

---

## Planlanan Modüller ve Yol Haritası

| Modül | İşlev | Kapsam |
|---|---|---|
| **Hardware Scanner** | Gerçek CPU, GPU, RAM/VRAM, birleşik bellek ve disk ölçümü | MVP (Aşama 1) |
| **Model Explorer (Discover)** | Hugging Face arama, filtreleme, model kartı ve artifact detayları | MVP (Aşama 2) |
| **Compatibility Engine** | Hard gate kontrolleri, bellek/KV tahmini ve açıklanabilir öneri skoru | MVP (Aşama 3) |
| **Download & Model Manager** | Kuyruk, pause/resume, SHA-256 doğrulama, atomik kurulum ve yerel GGUF içe aktarma | MVP (Aşama 4) |
| **Runtime Manager & Auto Config** | Doğrulanmış `llama.cpp` (`llama-server`) yaşam döngüsü ve otomatik kaynak profilleri | MVP (Aşama 5) |
| **Playground** | Yerel, çevrimdışı, akışlı (streaming) sohbet doğrulama ekranı | MVP (Aşama 5–6) |
| **Benchmark & Local API** | Tekrarlanabilir TTFT / tokens/s ölçümleri ve isteğe bağlı `127.0.0.1` API geçidi | v1.0 (Aşama 7) |
| **Offline Manager & Updates** | Çevrimdışı dışa/içe aktarma paketleri, revision güncelleme ve rollback | v1.0 (Aşama 8) |

---

## Marka Kimliği ve Görsel Standart

Türk kültürüyle ilişkilendirilen **turkuaz**, doğal Anadolu **zeytin yeşili** tonlarıyla dengelenir. Arayüzde gereksiz neon, glow veya abartılı gradient kullanılmaz; WCAG 2.2 AA kontrast standartları hedeflenir.

<p align="center">
  <img src="assets/brand/palette.png" alt="NidusByte Renk Paleti" width="760" />
</p>

| Token | HEX | Kullanım |
|---|---|---|
| **Nidus Turquoise** | `#30D5C8` | Birincil marka ve koyu tema aksiyon vurgusu |
| **Nidus Olive** | `#A4AD80` | İkincil vurgu ve rozet tonları |
| **Deep Turquoise** | `#0D9488` | Açık temada erişilebilir birincil vurgu |
| **Deep Olive** | `#626D43` | Açık temada erişilebilir ikincil vurgu |
| **Carbon Black** | `#0D1117` | Koyu tema ana zemin / açık tema ana metin |
| **Graphite** | `#1C242E` | Koyu tema kart ve panel yüzeyi |
| **Soft Ivory** | `#F3F5EF` | Açık tema ana zemin / koyu tema ana metin |
| **Titanium Gray** | `#94A3B8` | İkincil ve yardımcı metin tonları |

**Tipografi (Yerel Paketli — CDN Yok):**
- **Başlıklar:** Space Grotesk
- **Arayüz:** Inter
- **Teknik Veri / Kod:** JetBrains Mono

Logo ve görsel kullanım detayları için [`docs/NidusByte_Marka_Kilavuzu.pdf`](docs/NidusByte_Marka_Kilavuzu.pdf) ve [`docs/NidusByte_Kurumsal_Tanitim.pdf`](docs/NidusByte_Kurumsal_Tanitim.pdf) belgelerine göz atabilirsiniz.

---

## Teknik Mimari ve Hedef Platformlar

- **Masaüstü Kabuk ve Çekirdek:** Tauri 2 + Rust (`src-tauri/`)
- **Arayüz:** React + TypeScript (strict) + Vite + Tailwind CSS (`src/`)
- **Paket Yöneticisi:** `pnpm` (Corepack üzerinden)
- **IPC:** Tipli Tauri komutları ve event'leri (`src/lib/ipc/` ↔ `src-tauri/src/commands/`)
- **Dil Desteği:** Türkçe (`tr`) ve İngilizce (`en`)
- **İlk Hedef Platformlar:** **Windows x64**, **Linux x64**, **macOS Apple Silicon** (`aarch64-apple-darwin`)

Doğrulama durumu için [`docs/support-matrix.md`](docs/support-matrix.md) dosyasına bakın.

---

## Geliştirme Ortamı Kurulumu

> Son kullanıcılar kurulu yerel yükleyicilerle uygulamayı kullanacaktır; Node.js, Rust, Python, Docker veya derleyici kurmaları **gerekmez**.

### Ortak Gereksinimler
- Node.js 22+ (`corepack` ile `pnpm`)
- Rust stable toolchain (`rustup`, `rustc`, `cargo`)

### Platform Bazlı Build Önkoşulları
- **Windows x64:** Visual Studio C++ Build Tools (veya uyumlu Rust Windows toolchain) ve WebView2 Runtime
- **Linux x64 (Debian/Ubuntu):** `build-essential`, `curl`, `wget`, `file`, `libxdo-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libwebkit2gtk-4.1-dev`
- **macOS Apple Silicon:** Xcode Command Line Tools (`xcode-select --install`)

### Komutlar

```bash
# Bağımlılıkları yükle
corepack pnpm install

# Frontend kontrolleri
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build

# Rust kontrolleri ve testleri
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Masaüstü uygulamasını geliştirme modunda başlat
corepack pnpm tauri dev
```

---

## Dokümantasyon

- [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) — Teknik spesifikasyon ve aşamalı yol haritası
- [`docs/NidusByte_Kurumsal_Tanitim.pdf`](docs/NidusByte_Kurumsal_Tanitim.pdf) — Kurumsal tanıtım sunumu
- [`docs/NidusByte_Marka_Kilavuzu.pdf`](docs/NidusByte_Marka_Kilavuzu.pdf) — Görsel kimlik ve marka kılavuzu
- [`docs/adr/`](docs/adr/) — Mimari Karar Kayıtları (ADR)
- [`docs/support-matrix.md`](docs/support-matrix.md) — Platform ve hızlandırıcı doğrulama matrisi
- [`docs/security.md`](docs/security.md) — Güvenlik mimarisi ve tehdit modeli
- [`docs/testing.md`](docs/testing.md) — Test stratejisi

## Lisans

Copyright 2026 NidusByte Contributors. [Apache License, Version 2.0](LICENSE) altında lisanslanmıştır.
