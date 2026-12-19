# Third-Party Notices

Tarkon (by NidusByte) is licensed under the **Apache License, Version 2.0** (see `LICENSE` and `NOTICE`).
This document provides attribution, license notices, and version-pinned source-availability disclosures for all third-party software, fonts, and runtimes bundled with or invoked by Tarkon.

Verbatim copyright headers and full upstream `LICENSE` / `NOTICE` texts for all distributed components are preserved in:

- **Bundled Fonts:** `licenses/fonts/OFL-1.1-*.txt`
- **Frontend Runtime Dependencies (npm):** `licenses/npm/NPM_THIRD_PARTY_LICENSES.txt` (14 packages, 11 with verbatim license texts)
- **Rust Crates (Cargo):** `licenses/cargo/CARGO_THIRD_PARTY_LICENSES.txt` (459 crates, 154 with verbatim license texts)
- **CycloneDX 1.5 SBOM:** `sbom.cdx.json` (regenerated via `pnpm generate:sbom`; audited via `pnpm audit:licenses`)

---

## 1. Locally Bundled Fonts (SIL Open Font License 1.1 — Zero CDN)

| Font Family | Package | License | Verbatim License File | Copyright Notice |
|---|---|---|---|---|
| IBM Plex Mono | `@fontsource/ibm-plex-mono@5.3.2` | SIL OFL-1.1 | `licenses/fonts/OFL-1.1-IBM-Plex-Mono.txt` | Copyright 2017 IBM Corp. All rights reserved. IBMPlexMono-ThinItalic.ttf: Copyright 2017 IBM Corp. All rights reserved. IBMPlexMono-Extra... |
| IBM Plex Sans | `@fontsource/ibm-plex-sans@5.3.1` | SIL OFL-1.1 | `licenses/fonts/OFL-1.1-IBM-Plex-Sans.txt` | Copyright 2019 IBM Corp. All rights reserved. IBMPlexSans-Italic[wdth,wght].ttf: Copyright 2019 IBM Corp. All rights reserved. |
| Inter | `@fontsource/inter@5.3.1` | SIL OFL-1.1 | `licenses/fonts/OFL-1.1-Inter.txt` | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) Inter-Italic[opsz,wght].ttf: Copyright 2016 The Inter Project Au... |
| JetBrains Mono | `@fontsource/jetbrains-mono@5.3.1` | SIL OFL-1.1 | `licenses/fonts/OFL-1.1-JetBrains-Mono.txt` | Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono) JetBrainsMono-Italic[wght].ttf: Copyright ... |
| Plus Jakarta Sans | `@fontsource/plus-jakarta-sans@5.3.1` | SIL OFL-1.1 | `licenses/fonts/OFL-1.1-Plus-Jakarta-Sans.txt` | Copyright 2020 The Plus Jakarta Sans Project Authors (https://github.com/tokotype/PlusJakartaSans) PlusJakartaSans-Italic[wght].ttf: Copy... |
| Space Grotesk | `@fontsource/space-grotesk@5.3.1` | SIL OFL-1.1 | `licenses/fonts/OFL-1.1-Space-Grotesk.txt` | Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) |

### SIL Open Font License 1.1 (Full Text)

```text
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

---

## 2. Local Inference Runtime (External / User-Installed)

| Component | License | Upstream Repository |
|---|---|---|
| `llama.cpp` (`llama-server`) | MIT License | https://github.com/ggml-org/llama.cpp |

`llama.cpp` is licensed under the MIT License (Copyright (c) 2023-2026 The ggml authors).

---

## 3. AI Model Weights (Separate Upstream Licenses)

AI models discovered from **Hugging Face Hub** or imported locally are **not** covered by Tarkon's Apache-2.0 license. Each model remains governed exclusively by its upstream publisher license and gated access terms. See `MODEL_LICENSE_POLICY.md` for full details.

---

## 4. Direct Frontend Runtime Dependencies (npm)

Full verbatim license texts for all direct and transitive frontend runtime dependencies are bundled in `licenses/npm/NPM_THIRD_PARTY_LICENSES.txt`.

| Package | Version | License | Upstream |
|---|---|---|---|
| `@fontsource/ibm-plex-mono` | `5.3.2` | OFL-1.1 | https://github.com/fontsource/font-files |
| `@fontsource/ibm-plex-sans` | `5.3.1` | OFL-1.1 | https://github.com/fontsource/font-files |
| `@fontsource/inter` | `5.3.1` | OFL-1.1 | https://github.com/fontsource/font-files |
| `@fontsource/jetbrains-mono` | `5.3.1` | OFL-1.1 | https://github.com/fontsource/font-files |
| `@fontsource/plus-jakarta-sans` | `5.3.1` | OFL-1.1 | https://github.com/fontsource/font-files |
| `@fontsource/space-grotesk` | `5.3.1` | OFL-1.1 | https://github.com/fontsource/font-files |
| `@tauri-apps/api` | `2.13.0` | Apache-2.0 OR MIT | https://github.com/tauri-apps/tauri |
| `i18next` | `27.2.12` | MIT | https://github.com/i18next/i18next |
| `lucide-react` | `1.90.0` | ISC | https://github.com/lucide-icons/lucide |
| `react` | `19.3.1` | MIT | https://github.com/react/react |
| `react-dom` | `19.3.1` | MIT | https://github.com/react/react |
| `react-i18next` | `18.0.3` | MIT | https://github.com/i18next/react-i18next |

---

## 5. Weak Copyleft (MPL-2.0) & Unicode-3.0 Transitive Rust Crates

The following transitive Rust crates are licensed under the **Mozilla Public License 2.0 (MPL-2.0)**. Tarkon uses these crates unmodified as dependencies. In accordance with MPL-2.0 §3.2, the exact version-pinned source code of each crate is publicly available at the links below:

| Crate | Version | License | Version-Pinned Source (crates.io) | Upstream Repository |
|---|---|---|---|---|
| `cssparser-macros` | `0.7.1` | MPL-2.0 | https://crates.io/crates/cssparser-macros/0.7.1 | https://github.com/servo/rust-cssparser |
| `cssparser` | `0.38.0` | MPL-2.0 | https://crates.io/crates/cssparser/0.38.0 | https://github.com/servo/rust-cssparser |
| `dtoa-short` | `0.3.5` | MPL-2.0 | https://crates.io/crates/dtoa-short/0.3.5 | https://github.com/upsuper/dtoa-short |
| `option-ext` | `0.2.0` | MPL-2.0 | https://crates.io/crates/option-ext/0.2.0 | https://github.com/soc/option-ext.git |
| `selectors` | `0.41.0` | MPL-2.0 | https://crates.io/crates/selectors/0.41.0 | https://github.com/servo/stylo |

Additionally, 19 transitive ICU/Unicode Rust crates are licensed under **Unicode-3.0** (compatible with Apache-2.0; full list in Section 6 below).

---

## 6. Complete Resolved Rust Crate Inventory (459 Crates)

Full verbatim `LICENSE` / `NOTICE` texts for these crates are bundled in `licenses/cargo/CARGO_THIRD_PARTY_LICENSES.txt`.

| Crate | Version | License | Version-Pinned Source |
|---|---|---|---|
| `adler2` | `2.0.1` | 0BSD OR MIT OR Apache-2.0 | https://crates.io/crates/adler2/2.0.1 |
| `aho-corasick` | `1.1.5` | Unlicense OR MIT | https://crates.io/crates/aho-corasick/1.1.5 |
| `alloc-no-stdlib` | `3.0.0` | BSD-3-Clause | https://crates.io/crates/alloc-no-stdlib/3.0.0 |
| `alloc-stdlib` | `0.3.0` | BSD-3-Clause | https://crates.io/crates/alloc-stdlib/0.3.0 |
| `android_system_properties` | `0.1.7` | MIT OR Apache-2.0 | https://crates.io/crates/android_system_properties/0.1.7 |
| `anyhow` | `1.0.105` | MIT OR Apache-2.0 | https://crates.io/crates/anyhow/1.0.105 |
| `async-channel` | `2.5.0` | Apache-2.0 OR MIT | https://crates.io/crates/async-channel/2.5.0 |
| `atk-sys` | `0.19.0` | MIT | https://crates.io/crates/atk-sys/0.19.0 |
| `atk` | `0.19.0` | MIT | https://crates.io/crates/atk/0.19.0 |
| `atomic-waker` | `1.1.2` | Apache-2.0 OR MIT | https://crates.io/crates/atomic-waker/1.1.2 |
| `autocfg` | `1.5.1` | Apache-2.0 OR MIT | https://crates.io/crates/autocfg/1.5.1 |
| `base64` | `0.21.7` | MIT OR Apache-2.0 | https://crates.io/crates/base64/0.21.7 |
| `base64` | `0.22.1` | MIT OR Apache-2.0 | https://crates.io/crates/base64/0.22.1 |
| `base64` | `0.23.1` | MIT OR Apache-2.0 | https://crates.io/crates/base64/0.23.1 |
| `bit-set` | `0.11.1` | Apache-2.0 OR MIT | https://crates.io/crates/bit-set/0.11.1 |
| `bit-vec` | `0.10.2` | Apache-2.0 OR MIT | https://crates.io/crates/bit-vec/0.10.2 |
| `bitflags` | `2.13.2` | MIT OR Apache-2.0 | https://crates.io/crates/bitflags/2.13.2 |
| `block-buffer` | `0.10.4` | MIT OR Apache-2.0 | https://crates.io/crates/block-buffer/0.10.4 |
| `block-buffer` | `0.12.2` | MIT OR Apache-2.0 | https://crates.io/crates/block-buffer/0.12.2 |
| `block2` | `0.6.2` | MIT | https://crates.io/crates/block2/0.6.2 |
| `brotli-decompressor` | `6.4.2` | BSD-3-Clause/MIT | https://crates.io/crates/brotli-decompressor/6.4.2 |
| `brotli` | `9.1.5` | BSD-3-Clause AND MIT | https://crates.io/crates/brotli/9.1.5 |
| `bs58` | `0.5.1` | MIT/Apache-2.0 | https://crates.io/crates/bs58/0.5.1 |
| `bumpalo` | `3.20.4` | MIT OR Apache-2.0 | https://crates.io/crates/bumpalo/3.20.4 |
| `bytemuck` | `1.25.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/bytemuck/1.25.2 |
| `byteorder` | `1.5.1` | Unlicense OR MIT | https://crates.io/crates/byteorder/1.5.1 |
| `bytes` | `1.12.2` | MIT | https://crates.io/crates/bytes/1.12.2 |
| `cairo-rs` | `0.22.11` | MIT | https://crates.io/crates/cairo-rs/0.22.11 |
| `cairo-sys-rs` | `0.22.9` | MIT | https://crates.io/crates/cairo-sys-rs/0.22.9 |
| `camino` | `1.2.6` | MIT OR Apache-2.0 | https://crates.io/crates/camino/1.2.6 |
| `cargo_metadata` | `0.23.1` | MIT | https://crates.io/crates/cargo_metadata/0.23.1 |
| `cargo_toml` | `1.0.1` | Apache-2.0 OR MIT | https://crates.io/crates/cargo_toml/1.0.1 |
| `cargo-platform` | `0.3.3` | MIT OR Apache-2.0 | https://crates.io/crates/cargo-platform/0.3.3 |
| `cc` | `1.14.0` | MIT OR Apache-2.0 | https://crates.io/crates/cc/1.14.0 |
| `cesu8` | `1.1.0` | Apache-2.0/MIT | https://crates.io/crates/cesu8/1.1.0 |
| `cfb` | `0.14.0` | MIT | https://crates.io/crates/cfb/0.14.0 |
| `cfg-expr` | `0.20.11` | MIT OR Apache-2.0 | https://crates.io/crates/cfg-expr/0.20.11 |
| `cfg-if` | `1.0.5` | MIT OR Apache-2.0 | https://crates.io/crates/cfg-if/1.0.5 |
| `chrono` | `0.4.46` | MIT OR Apache-2.0 | https://crates.io/crates/chrono/0.4.46 |
| `combine` | `4.6.10` | MIT | https://crates.io/crates/combine/4.6.10 |
| `concurrent-queue` | `2.5.0` | Apache-2.0 OR MIT | https://crates.io/crates/concurrent-queue/2.5.0 |
| `const-oid` | `0.10.3` | Apache-2.0 OR MIT | https://crates.io/crates/const-oid/0.10.3 |
| `cookie` | `0.18.4` | MIT OR Apache-2.0 | https://crates.io/crates/cookie/0.18.4 |
| `core-foundation-sys` | `0.8.7` | MIT OR Apache-2.0 | https://crates.io/crates/core-foundation-sys/0.8.7 |
| `core-foundation` | `0.10.1` | MIT OR Apache-2.0 | https://crates.io/crates/core-foundation/0.10.1 |
| `core-graphics-types` | `0.2.0` | MIT OR Apache-2.0 | https://crates.io/crates/core-graphics-types/0.2.0 |
| `core-graphics` | `0.25.0` | MIT OR Apache-2.0 | https://crates.io/crates/core-graphics/0.25.0 |
| `cpufeatures` | `0.2.17` | MIT OR Apache-2.0 | https://crates.io/crates/cpufeatures/0.2.17 |
| `cpufeatures` | `0.3.2` | MIT OR Apache-2.0 | https://crates.io/crates/cpufeatures/0.3.2 |
| `crc32fast` | `1.5.6` | MIT OR Apache-2.0 | https://crates.io/crates/crc32fast/1.5.6 |
| `crossbeam-channel` | `0.5.17` | MIT OR Apache-2.0 | https://crates.io/crates/crossbeam-channel/0.5.17 |
| `crossbeam-deque` | `0.8.8` | MIT OR Apache-2.0 | https://crates.io/crates/crossbeam-deque/0.8.8 |
| `crossbeam-epoch` | `0.9.21` | MIT OR Apache-2.0 | https://crates.io/crates/crossbeam-epoch/0.9.21 |
| `crossbeam-utils` | `0.8.23` | MIT OR Apache-2.0 | https://crates.io/crates/crossbeam-utils/0.8.23 |
| `crypto-common` | `0.1.7` | MIT OR Apache-2.0 | https://crates.io/crates/crypto-common/0.1.7 |
| `crypto-common` | `0.2.2` | MIT OR Apache-2.0 | https://crates.io/crates/crypto-common/0.2.2 |
| `cssparser-macros` | `0.7.1` | MPL-2.0 | https://crates.io/crates/cssparser-macros/0.7.1 |
| `cssparser` | `0.38.0` | MPL-2.0 | https://crates.io/crates/cssparser/0.38.0 |
| `ctor` | `1.0.14` | Apache-2.0 OR MIT | https://crates.io/crates/ctor/1.0.14 |
| `darling_core` | `0.24.1` | MIT | https://crates.io/crates/darling_core/0.24.1 |
| `darling_macro` | `0.24.1` | MIT | https://crates.io/crates/darling_macro/0.24.1 |
| `darling` | `0.24.1` | MIT | https://crates.io/crates/darling/0.24.1 |
| `dbus` | `0.9.12` | Apache-2.0/MIT | https://crates.io/crates/dbus/0.9.12 |
| `deranged` | `0.5.9` | MIT OR Apache-2.0 | https://crates.io/crates/deranged/0.5.9 |
| `derive_more-impl` | `2.1.1` | MIT | https://crates.io/crates/derive_more-impl/2.1.1 |
| `derive_more` | `2.1.1` | MIT | https://crates.io/crates/derive_more/2.1.1 |
| `digest` | `0.10.7` | MIT OR Apache-2.0 | https://crates.io/crates/digest/0.10.7 |
| `digest` | `0.11.3` | MIT OR Apache-2.0 | https://crates.io/crates/digest/0.11.3 |
| `dirs-sys` | `0.5.0` | MIT OR Apache-2.0 | https://crates.io/crates/dirs-sys/0.5.0 |
| `dirs` | `6.0.0` | MIT OR Apache-2.0 | https://crates.io/crates/dirs/6.0.0 |
| `dirs` | `7.0.0` | MIT OR Apache-2.0 | https://crates.io/crates/dirs/7.0.0 |
| `dispatch2` | `0.3.1` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/dispatch2/0.3.1 |
| `displaydoc` | `0.2.7` | MIT OR Apache-2.0 | https://crates.io/crates/displaydoc/0.2.7 |
| `dlopen2_derive` | `0.4.3` | MIT | https://crates.io/crates/dlopen2_derive/0.4.3 |
| `dlopen2` | `0.8.2` | MIT | https://crates.io/crates/dlopen2/0.8.2 |
| `dom_query` | `0.30.0` | MIT | https://crates.io/crates/dom_query/0.30.0 |
| `dpi` | `0.1.2` | Apache-2.0 AND MIT | https://crates.io/crates/dpi/0.1.2 |
| `dtoa-short` | `0.3.5` | MPL-2.0 | https://crates.io/crates/dtoa-short/0.3.5 |
| `dtoa` | `1.0.11` | MIT OR Apache-2.0 | https://crates.io/crates/dtoa/1.0.11 |
| `dunce` | `1.0.5` | CC0-1.0 OR MIT-0 OR Apache-2.0 | https://crates.io/crates/dunce/1.0.5 |
| `dyn-clone` | `1.0.20` | MIT OR Apache-2.0 | https://crates.io/crates/dyn-clone/1.0.20 |
| `either` | `1.19.0` | MIT OR Apache-2.0 | https://crates.io/crates/either/1.19.0 |
| `embed_plist` | `1.2.2` | MIT OR Apache-2.0 | https://crates.io/crates/embed_plist/1.2.2 |
| `embed-resource` | `3.0.12` | MIT | https://crates.io/crates/embed-resource/3.0.12 |
| `equivalent` | `1.0.3` | Apache-2.0 OR MIT | https://crates.io/crates/equivalent/1.0.3 |
| `erased-serde` | `0.4.11` | MIT OR Apache-2.0 | https://crates.io/crates/erased-serde/0.4.11 |
| `errno` | `0.3.15` | MIT OR Apache-2.0 | https://crates.io/crates/errno/0.3.15 |
| `event-listener-strategy` | `0.5.4` | Apache-2.0 OR MIT | https://crates.io/crates/event-listener-strategy/0.5.4 |
| `event-listener` | `5.4.2` | Apache-2.0 OR MIT | https://crates.io/crates/event-listener/5.4.2 |
| `fastrand` | `2.5.0` | Apache-2.0 OR MIT | https://crates.io/crates/fastrand/2.5.0 |
| `fdeflate` | `0.3.7` | MIT OR Apache-2.0 | https://crates.io/crates/fdeflate/0.3.7 |
| `field-offset` | `0.3.6` | MIT OR Apache-2.0 | https://crates.io/crates/field-offset/0.3.6 |
| `find-msvc-tools` | `0.1.18` | MIT OR Apache-2.0 | https://crates.io/crates/find-msvc-tools/0.1.18 |
| `flate2` | `1.1.11` | MIT OR Apache-2.0 | https://crates.io/crates/flate2/1.1.11 |
| `fnv` | `1.0.7` | Apache-2.0 / MIT | https://crates.io/crates/fnv/1.0.7 |
| `foldhash` | `0.2.0` | Zlib | https://crates.io/crates/foldhash/0.2.0 |
| `foreign-types-macros` | `0.2.4` | MIT/Apache-2.0 | https://crates.io/crates/foreign-types-macros/0.2.4 |
| `foreign-types-shared` | `0.1.1` | MIT/Apache-2.0 | https://crates.io/crates/foreign-types-shared/0.1.1 |
| `foreign-types-shared` | `0.3.1` | MIT/Apache-2.0 | https://crates.io/crates/foreign-types-shared/0.3.1 |
| `foreign-types` | `0.3.2` | MIT/Apache-2.0 | https://crates.io/crates/foreign-types/0.3.2 |
| `foreign-types` | `0.5.0` | MIT/Apache-2.0 | https://crates.io/crates/foreign-types/0.5.0 |
| `form_urlencoded` | `1.2.3` | MIT OR Apache-2.0 | https://crates.io/crates/form_urlencoded/1.2.3 |
| `futures-channel` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-channel/0.3.34 |
| `futures-core` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-core/0.3.34 |
| `futures-executor` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-executor/0.3.34 |
| `futures-io` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-io/0.3.34 |
| `futures-macro` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-macro/0.3.34 |
| `futures-sink` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-sink/0.3.34 |
| `futures-task` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-task/0.3.34 |
| `futures-util` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/futures-util/0.3.34 |
| `gdk-pixbuf-sys` | `0.22.9` | MIT | https://crates.io/crates/gdk-pixbuf-sys/0.22.9 |
| `gdk-pixbuf` | `0.22.11` | MIT | https://crates.io/crates/gdk-pixbuf/0.22.11 |
| `gdk-sys` | `0.19.0` | MIT | https://crates.io/crates/gdk-sys/0.19.0 |
| `gdk` | `0.19.0` | MIT | https://crates.io/crates/gdk/0.19.0 |
| `gdkwayland-sys` | `0.19.0` | MIT | https://crates.io/crates/gdkwayland-sys/0.19.0 |
| `gdkx11-sys` | `0.19.0` | MIT | https://crates.io/crates/gdkx11-sys/0.19.0 |
| `gdkx11` | `0.19.0` | MIT | https://crates.io/crates/gdkx11/0.19.0 |
| `generic-array` | `0.14.7` | MIT | https://crates.io/crates/generic-array/0.14.7 |
| `getrandom` | `0.3.4` | MIT OR Apache-2.0 | https://crates.io/crates/getrandom/0.3.4 |
| `getrandom` | `0.4.4` | MIT OR Apache-2.0 | https://crates.io/crates/getrandom/0.4.4 |
| `gio-sys` | `0.22.11` | MIT | https://crates.io/crates/gio-sys/0.22.11 |
| `gio` | `0.22.11` | MIT | https://crates.io/crates/gio/0.22.11 |
| `glib-macros` | `0.22.11` | MIT | https://crates.io/crates/glib-macros/0.22.11 |
| `glib-sys` | `0.22.11` | MIT | https://crates.io/crates/glib-sys/0.22.11 |
| `glib` | `0.22.11` | MIT | https://crates.io/crates/glib/0.22.11 |
| `glob` | `0.3.4` | MIT OR Apache-2.0 | https://crates.io/crates/glob/0.3.4 |
| `gobject-sys` | `0.22.9` | MIT | https://crates.io/crates/gobject-sys/0.22.9 |
| `gtk-sys` | `0.19.0` | MIT | https://crates.io/crates/gtk-sys/0.19.0 |
| `gtk` | `0.19.0` | MIT | https://crates.io/crates/gtk/0.19.0 |
| `gtk3-macros` | `0.19.0` | MIT | https://crates.io/crates/gtk3-macros/0.19.0 |
| `hashbrown` | `0.12.3` | MIT OR Apache-2.0 | https://crates.io/crates/hashbrown/0.12.3 |
| `hashbrown` | `0.17.2` | MIT OR Apache-2.0 | https://crates.io/crates/hashbrown/0.17.2 |
| `heck` | `0.5.0` | MIT OR Apache-2.0 | https://crates.io/crates/heck/0.5.0 |
| `hex` | `0.4.3` | MIT OR Apache-2.0 | https://crates.io/crates/hex/0.4.3 |
| `html5ever` | `0.40.1` | MIT OR Apache-2.0 | https://crates.io/crates/html5ever/0.40.1 |
| `http-body-util` | `0.1.5` | MIT | https://crates.io/crates/http-body-util/0.1.5 |
| `http-body` | `1.1.0` | MIT | https://crates.io/crates/http-body/1.1.0 |
| `http` | `1.6.0` | MIT OR Apache-2.0 | https://crates.io/crates/http/1.6.0 |
| `httparse` | `1.10.1` | MIT OR Apache-2.0 | https://crates.io/crates/httparse/1.10.1 |
| `hybrid-array` | `0.4.16` | MIT OR Apache-2.0 | https://crates.io/crates/hybrid-array/0.4.16 |
| `hyper-tls` | `0.6.0` | MIT/Apache-2.0 | https://crates.io/crates/hyper-tls/0.6.0 |
| `hyper-util` | `0.1.22` | MIT | https://crates.io/crates/hyper-util/0.1.22 |
| `hyper` | `1.13.1` | MIT | https://crates.io/crates/hyper/1.13.1 |
| `iana-time-zone-haiku` | `0.1.2` | MIT OR Apache-2.0 | https://crates.io/crates/iana-time-zone-haiku/0.1.2 |
| `iana-time-zone` | `0.1.65` | MIT OR Apache-2.0 | https://crates.io/crates/iana-time-zone/0.1.65 |
| `ico` | `0.6.0` | MIT | https://crates.io/crates/ico/0.6.0 |
| `icu_collections` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_collections/2.4.0 |
| `icu_locale_core` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_locale_core/2.4.0 |
| `icu_normalizer_data` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_normalizer_data/2.4.0 |
| `icu_normalizer` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_normalizer/2.4.0 |
| `icu_properties_data` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_properties_data/2.4.0 |
| `icu_properties` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_properties/2.4.0 |
| `icu_provider` | `2.4.0` | Unicode-3.0 | https://crates.io/crates/icu_provider/2.4.0 |
| `ident_case` | `1.0.1` | MIT/Apache-2.0 | https://crates.io/crates/ident_case/1.0.1 |
| `idna_adapter` | `1.2.2` | Apache-2.0 OR MIT | https://crates.io/crates/idna_adapter/1.2.2 |
| `idna` | `1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/idna/1.1.0 |
| `indexmap` | `1.9.3` | Apache-2.0 OR MIT | https://crates.io/crates/indexmap/1.9.3 |
| `indexmap` | `2.15.0` | Apache-2.0 OR MIT | https://crates.io/crates/indexmap/2.15.0 |
| `infer` | `0.22.0` | MIT | https://crates.io/crates/infer/0.22.0 |
| `ipnet` | `2.12.3` | MIT OR Apache-2.0 | https://crates.io/crates/ipnet/2.12.3 |
| `itoa` | `1.0.19` | MIT OR Apache-2.0 | https://crates.io/crates/itoa/1.0.19 |
| `javascriptcore-rs-sys` | `2.1.0` | MIT | https://crates.io/crates/javascriptcore-rs-sys/2.1.0 |
| `javascriptcore-rs` | `2.1.0` | MIT | https://crates.io/crates/javascriptcore-rs/2.1.0 |
| `jiff-core` | `0.1.8` | Unlicense OR MIT | https://crates.io/crates/jiff-core/0.1.8 |
| `jiff-core` | `1.1.1` | Unlicense OR MIT | https://crates.io/crates/jiff-core/1.1.1 |
| `jiff-static` | `0.2.46` | Unlicense OR MIT | https://crates.io/crates/jiff-static/0.2.46 |
| `jiff-static` | `1.1.1` | Unlicense OR MIT | https://crates.io/crates/jiff-static/1.1.1 |
| `jiff-tzdb-platform` | `0.1.3` | Unlicense OR MIT | https://crates.io/crates/jiff-tzdb-platform/0.1.3 |
| `jiff-tzdb-platform` | `1.0.0` | Unlicense OR MIT | https://crates.io/crates/jiff-tzdb-platform/1.0.0 |
| `jiff-tzdb` | `0.1.10` | Unlicense OR MIT | https://crates.io/crates/jiff-tzdb/0.1.10 |
| `jiff-tzdb` | `1.0.0` | Unlicense OR MIT | https://crates.io/crates/jiff-tzdb/1.0.0 |
| `jiff` | `0.2.46` | Unlicense OR MIT | https://crates.io/crates/jiff/0.2.46 |
| `jiff` | `1.1.1` | Unlicense OR MIT | https://crates.io/crates/jiff/1.1.1 |
| `jni-sys-macros` | `0.4.1` | MIT OR Apache-2.0 | https://crates.io/crates/jni-sys-macros/0.4.1 |
| `jni-sys` | `0.3.1` | MIT OR Apache-2.0 | https://crates.io/crates/jni-sys/0.3.1 |
| `jni-sys` | `0.4.1` | MIT OR Apache-2.0 | https://crates.io/crates/jni-sys/0.4.1 |
| `jni` | `0.21.1` | MIT/Apache-2.0 | https://crates.io/crates/jni/0.21.1 |
| `js-sys` | `0.3.107` | MIT OR Apache-2.0 | https://crates.io/crates/js-sys/0.3.107 |
| `json-patch` | `5.0.0` | MIT/Apache-2.0 | https://crates.io/crates/json-patch/5.0.0 |
| `jsonptr` | `0.8.2` | MIT OR Apache-2.0 | https://crates.io/crates/jsonptr/0.8.2 |
| `keyboard-types` | `0.8.3` | MIT OR Apache-2.0 | https://crates.io/crates/keyboard-types/0.8.3 |
| `keyring` | `3.6.3` | MIT OR Apache-2.0 | https://crates.io/crates/keyring/3.6.3 |
| `libappindicator-sys` | `0.10.0` | Apache-2.0 OR MIT | https://crates.io/crates/libappindicator-sys/0.10.0 |
| `libappindicator` | `0.10.0` | Apache-2.0 OR MIT | https://crates.io/crates/libappindicator/0.10.0 |
| `libc` | `0.2.191` | MIT OR Apache-2.0 | https://crates.io/crates/libc/0.2.191 |
| `libdbus-sys` | `0.2.7` | Apache-2.0/MIT | https://crates.io/crates/libdbus-sys/0.2.7 |
| `libloading` | `0.9.1` | ISC | https://crates.io/crates/libloading/0.9.1 |
| `libredox` | `0.1.25` | MIT | https://crates.io/crates/libredox/0.1.25 |
| `link-section` | `0.19.4` | Apache-2.0 OR MIT | https://crates.io/crates/link-section/0.19.4 |
| `linux-raw-sys` | `0.12.1` | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | https://crates.io/crates/linux-raw-sys/0.12.1 |
| `litemap` | `0.8.3` | Unicode-3.0 | https://crates.io/crates/litemap/0.8.3 |
| `lock_api` | `0.4.14` | MIT OR Apache-2.0 | https://crates.io/crates/lock_api/0.4.14 |
| `log` | `0.4.35` | MIT OR Apache-2.0 | https://crates.io/crates/log/0.4.35 |
| `markup5ever` | `0.40.0` | MIT OR Apache-2.0 | https://crates.io/crates/markup5ever/0.40.0 |
| `memchr` | `2.8.4` | Unlicense OR MIT | https://crates.io/crates/memchr/2.8.4 |
| `memoffset` | `0.9.1` | MIT | https://crates.io/crates/memoffset/0.9.1 |
| `mime` | `0.3.18` | MIT OR Apache-2.0 | https://crates.io/crates/mime/0.3.18 |
| `miniz_oxide` | `0.8.9` | MIT OR Zlib OR Apache-2.0 | https://crates.io/crates/miniz_oxide/0.8.9 |
| `miniz_oxide` | `0.9.1` | MIT OR Zlib OR Apache-2.0 | https://crates.io/crates/miniz_oxide/0.9.1 |
| `mio` | `1.2.6` | MIT | https://crates.io/crates/mio/1.2.6 |
| `muda` | `0.22.2` | Apache-2.0 OR MIT | https://crates.io/crates/muda/0.22.2 |
| `native-tls` | `0.2.18` | MIT OR Apache-2.0 | https://crates.io/crates/native-tls/0.2.18 |
| `ndk-context` | `0.1.1` | MIT OR Apache-2.0 | https://crates.io/crates/ndk-context/0.1.1 |
| `ndk-sys` | `0.6.0+11769913` | MIT OR Apache-2.0 | https://crates.io/crates/ndk-sys/0.6.0+11769913 |
| `ndk` | `0.9.0` | MIT OR Apache-2.0 | https://crates.io/crates/ndk/0.9.0 |
| `new_debug_unreachable` | `1.0.6` | MIT | https://crates.io/crates/new_debug_unreachable/1.0.6 |
| `ntapi` | `0.4.3` | Apache-2.0 OR MIT | https://crates.io/crates/ntapi/0.4.3 |
| `num_enum_derive` | `0.7.6` | BSD-3-Clause OR MIT OR Apache-2.0 | https://crates.io/crates/num_enum_derive/0.7.6 |
| `num_enum` | `0.7.6` | BSD-3-Clause OR MIT OR Apache-2.0 | https://crates.io/crates/num_enum/0.7.6 |
| `num-conv` | `0.2.2` | MIT OR Apache-2.0 | https://crates.io/crates/num-conv/0.2.2 |
| `num-traits` | `0.2.19` | MIT OR Apache-2.0 | https://crates.io/crates/num-traits/0.2.19 |
| `objc2-app-kit` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-app-kit/0.3.2 |
| `objc2-cloud-kit` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-cloud-kit/0.3.2 |
| `objc2-core-data` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-core-data/0.3.2 |
| `objc2-core-foundation` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-core-foundation/0.3.2 |
| `objc2-core-graphics` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-core-graphics/0.3.2 |
| `objc2-core-image` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-core-image/0.3.2 |
| `objc2-core-location` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-core-location/0.3.2 |
| `objc2-core-text` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-core-text/0.3.2 |
| `objc2-encode` | `4.1.0` | MIT | https://crates.io/crates/objc2-encode/4.1.0 |
| `objc2-exception-helper` | `0.1.1` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-exception-helper/0.1.1 |
| `objc2-foundation` | `0.3.2` | MIT | https://crates.io/crates/objc2-foundation/0.3.2 |
| `objc2-io-surface` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-io-surface/0.3.2 |
| `objc2-quartz-core` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-quartz-core/0.3.2 |
| `objc2-ui-kit` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-ui-kit/0.3.2 |
| `objc2-user-notifications` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-user-notifications/0.3.2 |
| `objc2-web-kit` | `0.3.2` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/objc2-web-kit/0.3.2 |
| `objc2` | `0.6.5` | MIT | https://crates.io/crates/objc2/0.6.5 |
| `once_cell` | `1.21.4` | MIT OR Apache-2.0 | https://crates.io/crates/once_cell/1.21.4 |
| `openssl-macros` | `0.1.2` | MIT OR Apache-2.0 | https://crates.io/crates/openssl-macros/0.1.2 |
| `openssl-probe` | `0.2.2` | MIT OR Apache-2.0 | https://crates.io/crates/openssl-probe/0.2.2 |
| `openssl-sys` | `0.9.118` | MIT | https://crates.io/crates/openssl-sys/0.9.118 |
| `openssl` | `0.10.82` | Apache-2.0 | https://crates.io/crates/openssl/0.10.82 |
| `option-ext` | `0.2.0` | MPL-2.0 | https://crates.io/crates/option-ext/0.2.0 |
| `pango-sys` | `0.22.11` | MIT | https://crates.io/crates/pango-sys/0.22.11 |
| `pango` | `0.22.9` | MIT | https://crates.io/crates/pango/0.22.9 |
| `parking_lot_core` | `0.9.12` | MIT OR Apache-2.0 | https://crates.io/crates/parking_lot_core/0.9.12 |
| `parking_lot` | `0.12.5` | MIT OR Apache-2.0 | https://crates.io/crates/parking_lot/0.12.5 |
| `parking` | `2.2.1` | Apache-2.0 OR MIT | https://crates.io/crates/parking/2.2.1 |
| `percent-encoding` | `2.3.2` | MIT OR Apache-2.0 | https://crates.io/crates/percent-encoding/2.3.2 |
| `phf_codegen` | `0.14.0` | MIT | https://crates.io/crates/phf_codegen/0.14.0 |
| `phf_generator` | `0.14.0` | MIT | https://crates.io/crates/phf_generator/0.14.0 |
| `phf_macros` | `0.14.0` | MIT | https://crates.io/crates/phf_macros/0.14.0 |
| `phf_shared` | `0.14.0` | MIT | https://crates.io/crates/phf_shared/0.14.0 |
| `phf` | `0.14.0` | MIT | https://crates.io/crates/phf/0.14.0 |
| `pin-project-lite` | `0.2.19` | Apache-2.0 OR MIT | https://crates.io/crates/pin-project-lite/0.2.19 |
| `pkg-config` | `0.3.34` | MIT OR Apache-2.0 | https://crates.io/crates/pkg-config/0.3.34 |
| `plist` | `1.10.5` | MIT | https://crates.io/crates/plist/1.10.5 |
| `png` | `0.18.1` | MIT OR Apache-2.0 | https://crates.io/crates/png/0.18.1 |
| `portable-atomic-util` | `0.2.8` | Apache-2.0 OR MIT | https://crates.io/crates/portable-atomic-util/0.2.8 |
| `portable-atomic` | `1.15.0` | Apache-2.0 OR MIT | https://crates.io/crates/portable-atomic/1.15.0 |
| `potential_utf` | `0.1.6` | Unicode-3.0 | https://crates.io/crates/potential_utf/0.1.6 |
| `powerfmt` | `0.2.1` | MIT OR Apache-2.0 | https://crates.io/crates/powerfmt/0.2.1 |
| `precomputed-hash` | `0.1.1` | MIT | https://crates.io/crates/precomputed-hash/0.1.1 |
| `proc-macro-crate` | `3.5.0` | MIT OR Apache-2.0 | https://crates.io/crates/proc-macro-crate/3.5.0 |
| `proc-macro2` | `1.0.107` | MIT OR Apache-2.0 | https://crates.io/crates/proc-macro2/1.0.107 |
| `quick-xml` | `0.42.0` | MIT | https://crates.io/crates/quick-xml/0.42.0 |
| `quote` | `1.0.47` | MIT OR Apache-2.0 | https://crates.io/crates/quote/1.0.47 |
| `r-efi` | `5.3.0` | MIT OR Apache-2.0 OR LGPL-2.1-or-later | https://crates.io/crates/r-efi/5.3.0 |
| `r-efi` | `7.2.0` | MIT OR Apache-2.0 OR LGPL-2.1-or-later | https://crates.io/crates/r-efi/7.2.0 |
| `raw-window-handle` | `0.6.2` | MIT OR Apache-2.0 OR Zlib | https://crates.io/crates/raw-window-handle/0.6.2 |
| `rayon-core` | `1.13.0` | MIT OR Apache-2.0 | https://crates.io/crates/rayon-core/1.13.0 |
| `rayon` | `1.12.0` | MIT OR Apache-2.0 | https://crates.io/crates/rayon/1.12.0 |
| `redox_syscall` | `0.5.18` | MIT | https://crates.io/crates/redox_syscall/0.5.18 |
| `redox_users` | `0.5.3` | MIT | https://crates.io/crates/redox_users/0.5.3 |
| `ref-cast-impl` | `1.0.27` | MIT OR Apache-2.0 | https://crates.io/crates/ref-cast-impl/1.0.27 |
| `ref-cast` | `1.0.27` | MIT OR Apache-2.0 | https://crates.io/crates/ref-cast/1.0.27 |
| `regex-automata` | `0.4.19` | MIT OR Apache-2.0 | https://crates.io/crates/regex-automata/0.4.19 |
| `regex-syntax` | `0.8.12` | MIT OR Apache-2.0 | https://crates.io/crates/regex-syntax/0.8.12 |
| `regex` | `1.13.2` | MIT OR Apache-2.0 | https://crates.io/crates/regex/1.13.2 |
| `reqwest` | `0.12.28` | MIT OR Apache-2.0 | https://crates.io/crates/reqwest/0.12.28 |
| `reqwest` | `0.13.5` | MIT OR Apache-2.0 | https://crates.io/crates/reqwest/0.13.5 |
| `rustc_version` | `0.4.1` | MIT OR Apache-2.0 | https://crates.io/crates/rustc_version/0.4.1 |
| `rustc-hash` | `2.1.4` | Apache-2.0 OR MIT | https://crates.io/crates/rustc-hash/2.1.4 |
| `rustix` | `1.1.6` | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | https://crates.io/crates/rustix/1.1.6 |
| `rustls-pki-types` | `1.16.0` | MIT OR Apache-2.0 | https://crates.io/crates/rustls-pki-types/1.16.0 |
| `rustversion` | `1.0.23` | MIT OR Apache-2.0 | https://crates.io/crates/rustversion/1.0.23 |
| `ryu` | `1.0.23` | Apache-2.0 OR BSL-1.0 | https://crates.io/crates/ryu/1.0.23 |
| `same-file` | `1.0.6` | Unlicense/MIT | https://crates.io/crates/same-file/1.0.6 |
| `schannel` | `0.1.31` | MIT | https://crates.io/crates/schannel/0.1.31 |
| `schemars_derive` | `0.8.22` | MIT | https://crates.io/crates/schemars_derive/0.8.22 |
| `schemars` | `0.8.22` | MIT | https://crates.io/crates/schemars/0.8.22 |
| `schemars` | `0.9.0` | MIT | https://crates.io/crates/schemars/0.9.0 |
| `schemars` | `1.2.3` | MIT | https://crates.io/crates/schemars/1.2.3 |
| `scopeguard` | `1.2.0` | MIT OR Apache-2.0 | https://crates.io/crates/scopeguard/1.2.0 |
| `security-framework-sys` | `2.17.0` | MIT OR Apache-2.0 | https://crates.io/crates/security-framework-sys/2.17.0 |
| `security-framework` | `3.7.0` | MIT OR Apache-2.0 | https://crates.io/crates/security-framework/3.7.0 |
| `selectors` | `0.41.0` | MPL-2.0 | https://crates.io/crates/selectors/0.41.0 |
| `semver` | `1.0.28` | MIT OR Apache-2.0 | https://crates.io/crates/semver/1.0.28 |
| `serde_core` | `1.0.230` | MIT OR Apache-2.0 | https://crates.io/crates/serde_core/1.0.230 |
| `serde_derive_internals` | `0.29.1` | MIT OR Apache-2.0 | https://crates.io/crates/serde_derive_internals/0.29.1 |
| `serde_derive` | `1.0.230` | MIT OR Apache-2.0 | https://crates.io/crates/serde_derive/1.0.230 |
| `serde_json` | `1.0.157` | MIT OR Apache-2.0 | https://crates.io/crates/serde_json/1.0.157 |
| `serde_repr` | `0.1.21` | MIT OR Apache-2.0 | https://crates.io/crates/serde_repr/0.1.21 |
| `serde_spanned` | `1.1.3` | MIT OR Apache-2.0 | https://crates.io/crates/serde_spanned/1.1.3 |
| `serde_urlencoded` | `0.7.1` | MIT/Apache-2.0 | https://crates.io/crates/serde_urlencoded/0.7.1 |
| `serde_with_macros` | `3.25.0` | MIT OR Apache-2.0 | https://crates.io/crates/serde_with_macros/3.25.0 |
| `serde_with` | `3.25.0` | MIT OR Apache-2.0 | https://crates.io/crates/serde_with/3.25.0 |
| `serde-untagged` | `0.1.9` | MIT OR Apache-2.0 | https://crates.io/crates/serde-untagged/0.1.9 |
| `serde` | `1.0.230` | MIT OR Apache-2.0 | https://crates.io/crates/serde/1.0.230 |
| `serialize-to-javascript-impl` | `0.1.2` | MIT OR Apache-2.0 | https://crates.io/crates/serialize-to-javascript-impl/0.1.2 |
| `serialize-to-javascript` | `0.1.2` | MIT OR Apache-2.0 | https://crates.io/crates/serialize-to-javascript/0.1.2 |
| `servo_arc` | `0.5.0` | MIT OR Apache-2.0 | https://crates.io/crates/servo_arc/0.5.0 |
| `sha2` | `0.10.9` | MIT OR Apache-2.0 | https://crates.io/crates/sha2/0.10.9 |
| `sha2` | `0.11.3` | MIT OR Apache-2.0 | https://crates.io/crates/sha2/0.11.3 |
| `shlex` | `2.0.1` | MIT OR Apache-2.0 | https://crates.io/crates/shlex/2.0.1 |
| `simd-adler32` | `0.3.10` | MIT | https://crates.io/crates/simd-adler32/0.3.10 |
| `siphasher` | `1.0.5` | MIT OR Apache-2.0 | https://crates.io/crates/siphasher/1.0.5 |
| `slab` | `0.4.12` | MIT | https://crates.io/crates/slab/0.4.12 |
| `smallvec` | `1.16.6` | MIT OR Apache-2.0 | https://crates.io/crates/smallvec/1.16.6 |
| `socket2` | `0.6.7` | MIT OR Apache-2.0 | https://crates.io/crates/socket2/0.6.7 |
| `softbuffer` | `0.4.8` | MIT OR Apache-2.0 | https://crates.io/crates/softbuffer/0.4.8 |
| `soup3-sys` | `0.9.0` | MIT | https://crates.io/crates/soup3-sys/0.9.0 |
| `soup3` | `0.9.0` | MIT | https://crates.io/crates/soup3/0.9.0 |
| `stable_deref_trait` | `1.2.1` | MIT OR Apache-2.0 | https://crates.io/crates/stable_deref_trait/1.2.1 |
| `static_vcruntime` | `3.0.0` | MIT OR Apache-2.0 OR Zlib | https://crates.io/crates/static_vcruntime/3.0.0 |
| `string_cache_codegen` | `0.11.2` | MIT OR Apache-2.0 | https://crates.io/crates/string_cache_codegen/0.11.2 |
| `string_cache` | `0.11.0` | MIT OR Apache-2.0 | https://crates.io/crates/string_cache/0.11.0 |
| `strsim` | `0.11.1` | MIT | https://crates.io/crates/strsim/0.11.1 |
| `swift-rs` | `1.0.9` | MIT OR Apache-2.0 | https://crates.io/crates/swift-rs/1.0.9 |
| `syn` | `2.0.119` | MIT OR Apache-2.0 | https://crates.io/crates/syn/2.0.119 |
| `syn` | `3.0.10` | MIT OR Apache-2.0 | https://crates.io/crates/syn/3.0.10 |
| `sync_wrapper` | `1.0.3` | Apache-2.0 | https://crates.io/crates/sync_wrapper/1.0.3 |
| `synstructure` | `0.14.0` | MIT | https://crates.io/crates/synstructure/0.14.0 |
| `sysinfo` | `0.33.1` | MIT | https://crates.io/crates/sysinfo/0.33.1 |
| `system-deps` | `7.0.8` | MIT OR Apache-2.0 | https://crates.io/crates/system-deps/7.0.8 |
| `system-deps` | `9.0.1` | MIT OR Apache-2.0 | https://crates.io/crates/system-deps/9.0.1 |
| `tao-macros` | `0.1.4` | MIT OR Apache-2.0 | https://crates.io/crates/tao-macros/0.1.4 |
| `tao` | `0.38.0` | Apache-2.0 | https://crates.io/crates/tao/0.38.0 |
| `target-lexicon` | `0.13.5` | Apache-2.0 WITH LLVM-exception | https://crates.io/crates/target-lexicon/0.13.5 |
| `tauri-build` | `2.8.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri-build/2.8.0 |
| `tauri-codegen` | `2.8.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri-codegen/2.8.0 |
| `tauri-macros` | `2.8.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri-macros/2.8.0 |
| `tauri-runtime-wry` | `2.13.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri-runtime-wry/2.13.0 |
| `tauri-runtime` | `2.13.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri-runtime/2.13.0 |
| `tauri-utils` | `2.11.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri-utils/2.11.0 |
| `tauri-winres` | `0.3.7` | MIT | https://crates.io/crates/tauri-winres/0.3.7 |
| `tauri` | `2.13.0` | Apache-2.0 OR MIT | https://crates.io/crates/tauri/2.13.0 |
| `tempfile` | `3.27.0` | MIT OR Apache-2.0 | https://crates.io/crates/tempfile/3.27.0 |
| `tendril` | `0.5.1` | MIT OR Apache-2.0 | https://crates.io/crates/tendril/0.5.1 |
| `thiserror-impl` | `1.0.69` | MIT OR Apache-2.0 | https://crates.io/crates/thiserror-impl/1.0.69 |
| `thiserror-impl` | `2.0.21` | MIT OR Apache-2.0 | https://crates.io/crates/thiserror-impl/2.0.21 |
| `thiserror` | `1.0.69` | MIT OR Apache-2.0 | https://crates.io/crates/thiserror/1.0.69 |
| `thiserror` | `2.0.21` | MIT OR Apache-2.0 | https://crates.io/crates/thiserror/2.0.21 |
| `time-core` | `0.1.9` | MIT OR Apache-2.0 | https://crates.io/crates/time-core/0.1.9 |
| `time-macros` | `0.2.32` | MIT OR Apache-2.0 | https://crates.io/crates/time-macros/0.2.32 |
| `time` | `0.3.55` | MIT OR Apache-2.0 | https://crates.io/crates/time/0.3.55 |
| `tinystr` | `0.8.5` | Unicode-3.0 | https://crates.io/crates/tinystr/0.8.5 |
| `tinyvec` | `1.13.3` | Zlib OR Apache-2.0 OR MIT | https://crates.io/crates/tinyvec/1.13.3 |
| `tokio-macros` | `2.7.2` | MIT | https://crates.io/crates/tokio-macros/2.7.2 |
| `tokio-native-tls` | `0.3.1` | MIT | https://crates.io/crates/tokio-native-tls/0.3.1 |
| `tokio-util` | `0.7.20` | MIT | https://crates.io/crates/tokio-util/0.7.20 |
| `tokio` | `1.54.2` | MIT | https://crates.io/crates/tokio/1.54.2 |
| `toml_datetime` | `1.1.3+spec-1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/toml_datetime/1.1.3+spec-1.1.0 |
| `toml_edit` | `0.25.21+spec-1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/toml_edit/0.25.21+spec-1.1.0 |
| `toml_parser` | `1.1.7+spec-1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/toml_parser/1.1.7+spec-1.1.0 |
| `toml_writer` | `1.2.0+spec-1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/toml_writer/1.2.0+spec-1.1.0 |
| `toml` | `1.2.3+spec-1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/toml/1.2.3+spec-1.1.0 |
| `tower-http` | `0.6.11` | MIT | https://crates.io/crates/tower-http/0.6.11 |
| `tower-layer` | `0.3.3` | MIT | https://crates.io/crates/tower-layer/0.3.3 |
| `tower-service` | `0.3.3` | MIT | https://crates.io/crates/tower-service/0.3.3 |
| `tower` | `0.5.3` | MIT | https://crates.io/crates/tower/0.5.3 |
| `tracing-core` | `0.1.37` | MIT | https://crates.io/crates/tracing-core/0.1.37 |
| `tracing` | `0.1.44` | MIT | https://crates.io/crates/tracing/0.1.44 |
| `tray-icon` | `0.27.0` | MIT OR Apache-2.0 | https://crates.io/crates/tray-icon/0.27.0 |
| `try-lock` | `0.2.5` | MIT | https://crates.io/crates/try-lock/0.2.5 |
| `typeid` | `1.0.3` | MIT OR Apache-2.0 | https://crates.io/crates/typeid/1.0.3 |
| `typenum` | `1.20.1` | MIT OR Apache-2.0 | https://crates.io/crates/typenum/1.20.1 |
| `unicode-ident` | `1.0.27` | (MIT OR Apache-2.0) AND Unicode-3.0 | https://crates.io/crates/unicode-ident/1.0.27 |
| `unicode-segmentation` | `1.14.0` | MIT OR Apache-2.0 | https://crates.io/crates/unicode-segmentation/1.14.0 |
| `url` | `2.5.9` | MIT OR Apache-2.0 | https://crates.io/crates/url/2.5.9 |
| `urlpattern` | `0.6.0` | MIT | https://crates.io/crates/urlpattern/0.6.0 |
| `utf_types` | `1.0.0` | Apache-2.0 OR MIT | https://crates.io/crates/utf_types/1.0.0 |
| `utf8_iter` | `1.1.0` | Apache-2.0 OR MIT | https://crates.io/crates/utf8_iter/1.1.0 |
| `uuid` | `1.29.3` | Apache-2.0 OR MIT | https://crates.io/crates/uuid/1.29.3 |
| `vcpkg` | `0.2.15` | MIT/Apache-2.0 | https://crates.io/crates/vcpkg/0.2.15 |
| `version_check` | `0.9.5` | MIT/Apache-2.0 | https://crates.io/crates/version_check/0.9.5 |
| `version-compare` | `0.2.1` | MIT | https://crates.io/crates/version-compare/0.2.1 |
| `vswhom-sys` | `0.1.3` | MIT | https://crates.io/crates/vswhom-sys/0.1.3 |
| `vswhom` | `0.1.0` | MIT | https://crates.io/crates/vswhom/0.1.0 |
| `walkdir` | `2.5.1` | Unlicense/MIT | https://crates.io/crates/walkdir/2.5.1 |
| `want` | `0.3.2` | MIT | https://crates.io/crates/want/0.3.2 |
| `wasi` | `0.11.1+wasi-snapshot-preview1` | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | https://crates.io/crates/wasi/0.11.1+wasi-snapshot-preview1 |
| `wasip2` | `1.0.4+wasi-0.2.12` | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | https://crates.io/crates/wasip2/1.0.4+wasi-0.2.12 |
| `wasm-bindgen-futures` | `0.4.80` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-bindgen-futures/0.4.80 |
| `wasm-bindgen-macro-support` | `0.2.130` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-bindgen-macro-support/0.2.130 |
| `wasm-bindgen-macro` | `0.2.130` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-bindgen-macro/0.2.130 |
| `wasm-bindgen-shared` | `0.2.130` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-bindgen-shared/0.2.130 |
| `wasm-bindgen` | `0.2.130` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-bindgen/0.2.130 |
| `wasm-streams` | `0.4.2` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-streams/0.4.2 |
| `wasm-streams` | `0.5.0` | MIT OR Apache-2.0 | https://crates.io/crates/wasm-streams/0.5.0 |
| `web_atoms` | `0.3.0` | MIT OR Apache-2.0 | https://crates.io/crates/web_atoms/0.3.0 |
| `web-sys` | `0.3.107` | MIT OR Apache-2.0 | https://crates.io/crates/web-sys/0.3.107 |
| `web-time` | `1.1.0` | MIT OR Apache-2.0 | https://crates.io/crates/web-time/1.1.0 |
| `webkit2gtk-sys` | `3.1.0` | MIT | https://crates.io/crates/webkit2gtk-sys/3.1.0 |
| `webkit2gtk` | `3.1.0` | MIT | https://crates.io/crates/webkit2gtk/3.1.0 |
| `webview2-com-macros` | `0.8.1` | MIT | https://crates.io/crates/webview2-com-macros/0.8.1 |
| `webview2-com-sys` | `0.39.1` | MIT | https://crates.io/crates/webview2-com-sys/0.39.1 |
| `webview2-com` | `0.39.1` | MIT | https://crates.io/crates/webview2-com/0.39.1 |
| `winapi-i686-pc-windows-gnu` | `0.4.0` | MIT/Apache-2.0 | https://crates.io/crates/winapi-i686-pc-windows-gnu/0.4.0 |
| `winapi-util` | `0.1.11` | Unlicense OR MIT | https://crates.io/crates/winapi-util/0.1.11 |
| `winapi-x86_64-pc-windows-gnu` | `0.4.0` | MIT/Apache-2.0 | https://crates.io/crates/winapi-x86_64-pc-windows-gnu/0.4.0 |
| `winapi` | `0.3.9` | MIT/Apache-2.0 | https://crates.io/crates/winapi/0.3.9 |
| `window-vibrancy` | `0.8.1` | Apache-2.0 OR MIT | https://crates.io/crates/window-vibrancy/0.8.1 |
| `windows_aarch64_gnullvm` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_aarch64_gnullvm/0.42.2 |
| `windows_aarch64_gnullvm` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_aarch64_gnullvm/0.52.6 |
| `windows_aarch64_msvc` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_aarch64_msvc/0.42.2 |
| `windows_aarch64_msvc` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_aarch64_msvc/0.52.6 |
| `windows_i686_gnu` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_i686_gnu/0.42.2 |
| `windows_i686_gnu` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_i686_gnu/0.52.6 |
| `windows_i686_gnullvm` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_i686_gnullvm/0.52.6 |
| `windows_i686_msvc` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_i686_msvc/0.42.2 |
| `windows_i686_msvc` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_i686_msvc/0.52.6 |
| `windows_x86_64_gnu` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_x86_64_gnu/0.42.2 |
| `windows_x86_64_gnu` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_x86_64_gnu/0.52.6 |
| `windows_x86_64_gnullvm` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_x86_64_gnullvm/0.42.2 |
| `windows_x86_64_gnullvm` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_x86_64_gnullvm/0.52.6 |
| `windows_x86_64_msvc` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows_x86_64_msvc/0.42.2 |
| `windows_x86_64_msvc` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows_x86_64_msvc/0.52.6 |
| `windows-collections` | `0.3.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-collections/0.3.2 |
| `windows-core` | `0.57.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows-core/0.57.0 |
| `windows-core` | `0.62.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-core/0.62.2 |
| `windows-future` | `0.3.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-future/0.3.2 |
| `windows-implement` | `0.57.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows-implement/0.57.0 |
| `windows-implement` | `0.60.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-implement/0.60.2 |
| `windows-interface` | `0.57.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows-interface/0.57.0 |
| `windows-interface` | `0.59.3` | MIT OR Apache-2.0 | https://crates.io/crates/windows-interface/0.59.3 |
| `windows-link` | `0.101.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows-link/0.101.0 |
| `windows-link` | `0.2.1` | MIT OR Apache-2.0 | https://crates.io/crates/windows-link/0.2.1 |
| `windows-numerics` | `0.3.1` | MIT OR Apache-2.0 | https://crates.io/crates/windows-numerics/0.3.1 |
| `windows-result` | `0.1.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-result/0.1.2 |
| `windows-result` | `0.4.1` | MIT OR Apache-2.0 | https://crates.io/crates/windows-result/0.4.1 |
| `windows-strings` | `0.5.1` | MIT OR Apache-2.0 | https://crates.io/crates/windows-strings/0.5.1 |
| `windows-sys` | `0.101.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows-sys/0.101.0 |
| `windows-sys` | `0.45.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows-sys/0.45.0 |
| `windows-sys` | `0.61.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-sys/0.61.2 |
| `windows-targets` | `0.42.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows-targets/0.42.2 |
| `windows-targets` | `0.52.6` | MIT OR Apache-2.0 | https://crates.io/crates/windows-targets/0.52.6 |
| `windows-threading` | `0.2.1` | MIT OR Apache-2.0 | https://crates.io/crates/windows-threading/0.2.1 |
| `windows-version` | `0.1.7` | MIT OR Apache-2.0 | https://crates.io/crates/windows-version/0.1.7 |
| `windows` | `0.57.0` | MIT OR Apache-2.0 | https://crates.io/crates/windows/0.57.0 |
| `windows` | `0.62.2` | MIT OR Apache-2.0 | https://crates.io/crates/windows/0.62.2 |
| `winnow` | `1.0.5` | MIT | https://crates.io/crates/winnow/1.0.5 |
| `winreg` | `0.56.0` | MIT | https://crates.io/crates/winreg/0.56.0 |
| `wit-bindgen` | `0.57.1` | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | https://crates.io/crates/wit-bindgen/0.57.1 |
| `writeable` | `0.6.4` | Unicode-3.0 | https://crates.io/crates/writeable/0.6.4 |
| `wry` | `0.58.2` | Apache-2.0 OR MIT | https://crates.io/crates/wry/0.58.2 |
| `x11-dl` | `2.21.0` | MIT | https://crates.io/crates/x11-dl/2.21.0 |
| `x11` | `2.21.0` | MIT | https://crates.io/crates/x11/2.21.0 |
| `yoke-derive` | `0.8.4` | Unicode-3.0 | https://crates.io/crates/yoke-derive/0.8.4 |
| `yoke` | `0.8.4` | Unicode-3.0 | https://crates.io/crates/yoke/0.8.4 |
| `zerofrom-derive` | `0.1.8` | Unicode-3.0 | https://crates.io/crates/zerofrom-derive/0.1.8 |
| `zerofrom` | `0.1.8` | Unicode-3.0 | https://crates.io/crates/zerofrom/0.1.8 |
| `zeroize` | `1.9.2` | Apache-2.0 OR MIT | https://crates.io/crates/zeroize/1.9.2 |
| `zerotrie` | `0.2.5` | Unicode-3.0 | https://crates.io/crates/zerotrie/0.2.5 |
| `zerovec-derive` | `0.11.7` | Unicode-3.0 | https://crates.io/crates/zerovec-derive/0.11.7 |
| `zerovec` | `0.11.9` | Unicode-3.0 | https://crates.io/crates/zerovec/0.11.9 |
| `zlib-rs` | `0.6.9` | Zlib | https://crates.io/crates/zlib-rs/0.6.9 |
| `zmij` | `1.0.23` | MIT | https://crates.io/crates/zmij/1.0.23 |
