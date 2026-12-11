# FutureCrop local font provenance

FutureCrop serves three variable normal WOFF2 files unchanged from the listed [Fontsource](https://fontsource.org/) distributions. Each family is distributed under the SIL Open Font License 1.1. The package archives were obtained from the official npm registry and checked against their registry SHA-512 integrity records. These assets do not add npm dependencies or runtime CDN requests. The exact copyright notices and licenses ship under `font-licenses/` in the production output.

| Family | Distribution and Google Fonts catalog version | File and size | Included subset | Notice |
|---|---|---|---|---|
| Manrope | [Fontsource 5.3.2](https://registry.npmjs.org/@fontsource-variable/manrope/-/manrope-5.3.2.tgz), catalog `v23` | `manrope-latin-wght-normal.woff2`, 24,532 bytes | Latin, normal, weight 200–800 | [Manrope OFL](../../../public/font-licenses/manrope-OFL.txt) |
| Inter | [Fontsource 5.3.1](https://registry.npmjs.org/@fontsource-variable/inter/-/inter-5.3.1.tgz), catalog `v20` | `inter-latin-wght-normal.woff2`, 48,256 bytes | Latin, normal, weight 100–900 | [Inter OFL](../../../public/font-licenses/inter-OFL.txt) |
| Noto Sans Devanagari | [Fontsource 5.3.2](https://registry.npmjs.org/@fontsource-variable/noto-sans-devanagari/-/noto-sans-devanagari-5.3.2.tgz), catalog `v33` | `noto-sans-devanagari-devanagari-wght-normal.woff2`, 120,056 bytes | Devanagari including the Indian rupee, normal, weight 100–900 | [Noto Sans Devanagari OFL](../../../public/font-licenses/noto-sans-devanagari-OFL.txt) |

The package metadata identifies Google Fonts as its upstream. The families maintain their own source and license records. [Manrope](https://github.com/google/fonts/blob/main/ofl/manrope/OFL.txt) · [Inter](https://github.com/rsms/inter/blob/master/LICENSE.txt) · [Noto Devanagari](https://github.com/notofonts/devanagari/blob/main/OFL.txt)

No additional subsetting, optimization, or font modification was performed here. [The local font-face declarations](../../styles/typography.css) restrict loading by the upstream subset ranges. The Latin faces total 72,788 bytes. Devanagari or the rupee glyph can additionally load the 120,056-byte Noto face. CSS supplies native and system fallbacks with `font-display: swap`.

## SHA-256

```text
8c2def024c1bf31aacf3624ae3c4d701269b4ec3dc765c04830839f0d36b2d9e  manrope-latin-wght-normal.woff2
3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62  inter-latin-wght-normal.woff2
6c354352c14e6c5507f8c0fc8985134407d09f12c1577f5706ca58e62fb4cd2f  noto-sans-devanagari-devanagari-wght-normal.woff2
```
