Folder data menu **Analisis keluhan & gangguan**.

- `ringkasan.enc` — rekap terenkripsi (dibaca keluhan.js setelah kata sandi dimasukkan).
- Buat ulang: `python3 tools/olah_keluhan.py EIS_2025.xlsx EIS_2026.xlsx FOLDER_KONTRAK` → `data/keluhan/ringkasan.json`,
  lalu enkripsi lewat `atur-sandi.html` bagian 5 (atau `tools/kunci_dashboard.py enkrip`). File `.json` tidak diunggah.
