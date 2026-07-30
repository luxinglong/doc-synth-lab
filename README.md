# DocSynthLab

DocSynthLab is a browser-based synthetic document image generator for handwritten and mixed-layout Chinese document samples.

It supports single-document preview/export and batch generation of fixed A4 PNG samples.

## Features

- Simplified Chinese, Traditional Chinese, and English handwritten notes, diaries, essays, letters, exams, and approval documents
- Printed exam questions with handwritten answers
- Approval forms with handwritten opinions, signatures, and realistic red stamps
- Language-aware font pools: simplified Chinese uses `PinruHand` and `Yozai`, traditional Chinese uses `PinruHandTrad` and `Yozai`, and English uses `SophisticaSlant`, `TrustWisely`, and mixed `Yozai` variants
- The bundled `Aa...` font files are retained as raw assets, but excluded from the active generation pools because their rendered style is not suitable for handwriting samples
- Configurable paper tone, paper style, ink color, font size, line height, slant, noise, and handwriting variation
- Batch synthesis from a JSON layout library
- Fixed A4 output size: `794 x 1123`

## Quick Start

Open the local UI:

```bat
python -m http.server 8000
```

Then visit:

```text
http://127.0.0.1:8000/index.html
```

Generate a batch of samples:

```bat
generate_samples.bat 100
```

Generate to a custom directory:

```bat
generate_samples.bat 100 output\my_samples
```

## Batch Output

Each batch writes:

- PNG images
- `metadata.jsonl`
- `configs/*.json`

The layout library lives at:

```text
layouts/layout-library.json
```

## Requirements

- Windows
- Node.js
- Chrome or Edge
- Python, only for serving the interactive page manually

No npm install is required for batch generation.
