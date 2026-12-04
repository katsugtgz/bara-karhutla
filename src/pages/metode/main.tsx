import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '../../styles/tokens.css';
import '../../styles/base.css';
import './metode.css';
import { SiteHeader } from '../../components/SiteHeader';
import { BacktestSection } from './BacktestSection';
import { FormulaSection } from './FormulaSection';
import { LogTable } from './LogTable';
import { SourcesSection } from './SourcesSection';

function Metode() {
  return (
    <>
      <SiteHeader current="metode" />
      <main className="page-main prose metode" id="konten" tabIndex={-1}>
        <h1>Metode &amp; sumber</h1>
        <p>
          Skor risiko v1 dihitung oleh kode murni yang bisa diuji (src/lib/risk.ts, src/lib/fireweather.ts, dan
          src/lib/peatfr.ts), bukan oleh penilaian AI. Halaman ini menjelaskan rumus, adaptasi PFVI peatfr, hasil uji
          historis, sumber data, kredit, dan batasannya.
        </p>

        <FormulaSection />
        <BacktestSection />
        <SourcesSection />

        <section>
          <h2 id="kesehatan">Kesehatan pengambilan data</h2>
          <p>
            Setiap kali pipeline live berjalan (terjadwal tiap 3 jam), status tiap sumber dicatat ke berkas log. Gagal
            tidak pernah dicatat sebagai nol: sumber gagal memakai snapshot terakhir dan ditandai <em>basi</em>. Jika
            Open-Meteo gagal total, pipeline mencoba cadangan NASA POWER sebelum jatuh ke snapshot.
          </p>
          <LogTable />
        </section>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Metode />
  </StrictMode>,
);
