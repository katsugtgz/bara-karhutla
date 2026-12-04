# Bara MCP Server

Server Model Context Protocol (MCP) berbasis stdio yang membungkus data pantauan live Bara, kalkulator risiko deterministik `src/lib/risk.ts`, indeks PFVI `peatfr` (`src/lib/peatfr.ts`, lisensi MIT oleh Dr. Adilan Widyawan Mahdiyasa, ITB dkk.), dan konteks historis/backtest secara terstruktur. Respons data live/historis menyertakan sumber dan timestamp, respons komputasi menyertakan `provenance` (`source`, `computedAt`, `status: "dihitung"`), nilai `null` dipertahankan apa adanya (tidak pernah nol palsu), dan setiap respons menyertakan peringatan bahwa titik panas satelit bukan kebakaran terkonfirmasi.

## Cara Menjalankan

Membutuhkan Node 24+ (atau Node 22.18+ dengan type stripping aktif) dan `npm ci`:

```sh
npm run mcp
# atau langsung:
node mcp/server.ts
```

## Konfigurasi Klien MCP (contoh Claude Desktop / T3 Code)

```json
{
  "mcpServers": {
    "bara-karhutla": {
      "command": "node",
      "args": ["C:/path/ke/bara-karhutla/mcp/server.ts"],
      "env": {
        "BARA_DATA_DIR": "C:/path/ke/bara-karhutla/public/data",
        "BARA_LIVE_URL": "https://katsugtgz.github.io/bara-karhutla/data/live.json",
        "BARA_MCP_AUDIT_LOG": "C:/path/ke/bara-karhutla/.cache/mcp-audit.jsonl"
      }
    }
  }
}
```

## Alat yang Disediakan

| Tool | Fungsi |
| --- | --- |
| `bara_get_region_risk` | Ringkasan risiko, sinyal cuaca-gambut, pembanding SiPongi/BMKG/PetaBencana, dan 5 sel teratas. |
| `bara_get_cell_risk` | Skor dan detail sel 0,5° berdasar `cellId` atau `(lat, lon)` (error jika di luar 7 provinsi). |
| `bara_get_live_hotspots` | Hitung lokasi unik ±1 km & daftar titik panas FRP tertinggi (24 jam / 7 hari). |
| `bara_get_data_health` | Status kesehatan & kesegaran seluruh sumber plus log pengambilan terakhir. |
| `bara_compute_risk_score` | Menjalankan `scoreCell()` v1 secara deterministik untuk input sinyal apa pun. |
| `bara_get_historical_context` | Kronologi berstatus verifikasi (2006–2026), arsip MODIS, dan metrik backtest 2015/2019/2023. |
| `bara_compute_peatfr_pfvi` | Hitung PFVI `peatfr` (0–300): mode cuaca (`WTF = 0`) atau kalibrasi stasiun penuh (`WT` + `SM`) via Nelder-Mead, lengkap dengan atribusi MIT. |
| `bara_calibrate_station_csv` | Terima CSV stasiun lapangan / ekspor SIPALAGA, deteksi satuan `cm`/`m` otomatis, lalu kalibrasi `WTF` + `PFVI` via `fitStationPfvi`. |

Semua panggilan tool dicatat ke JSONL audit log (`BARA_MCP_AUDIT_LOG`, default `.cache/mcp-audit.jsonl`) tanpa menulis apa pun ke `stdout`.
