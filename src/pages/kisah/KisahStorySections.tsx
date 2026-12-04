import type { RefObject } from 'react';
import { Sourced } from '../../components/Sourced';
import { figures, sources } from '../../content/chronology';
import { formatId } from '../../lib/sky';
import type { Hotspot, HistoryFile } from '../../lib/types';
import { PeatDiagram } from './PeatDiagram';
import { YearStrip } from './YearStrip';

const HISTORY_SOURCE = {
  name: 'NASA FIRMS MODIS 6.1 (history.json)',
  url: 'https://firms.modaps.eosdis.nasa.gov/download/',
  period: '2006–2025',
  status: 'dihitung' as const,
  note: 'Dihitung dari arsip tahunan MODIS Indonesia, kepercayaan ≥ 30, bin 0,25°. Titik panas bukan kebakaran terkonfirmasi dan bukan bukti siapa penyebabnya.',
};

export interface KisahStoryProps {
  setSectionRef: (idx: number) => (el: HTMLElement | null) => void;
  stickyRef: RefObject<HTMLDivElement | null>;
  yearRef: RefObject<HTMLDivElement | null>;
  countWrapRef: RefObject<HTMLSpanElement | null>;
  areaTextRef: RefObject<HTMLSpanElement | null>;
  areaLinkRef: RefObject<HTMLAnchorElement | null>;
  stripRef: RefObject<HTMLDivElement | null>;
  timelineRef: RefObject<HTMLDivElement | null>;
  years: HistoryFile['years'];
  dataFailed: boolean;
  live: { generatedAt: string | null; hotspots: Hotspot[] } | null;
  liveCount: number | null;
  liveStatus: 'loading' | 'ok' | 'unavailable';
  shareAnnouncement: string;
  onShare: () => void;
}

/** Sections 1–7 of the 20-year fire story scrollytelling sequence. */
export function KisahStorySections({
  setSectionRef,
  stickyRef,
  yearRef,
  countWrapRef,
  areaTextRef,
  areaLinkRef,
  stripRef,
  timelineRef,
  years,
  dataFailed,
  live,
  liveCount,
  liveStatus,
  shareAnnouncement,
  onShare,
}: KisahStoryProps) {
  return (
    <>
      <section ref={setSectionRef(0)} className="kisah-section">
        <div className="kisah-block">
          <h1>Dua dekade karhutla</h1>
          <p className="prose">
            Sejak 2006, satelit NASA mencatat titik panas di atas Indonesia hampir setiap tahun. Sebagian tahun langit
            di atas Palangka Raya, Pekanbaru, dan Jambi berubah warna.
          </p>
          <p className="kisah-question">
            Berapa kali ini terjadi dalam 20 tahun? Jawabannya tidak sesederhana satu angka.
          </p>
          <p className="kisah-note">
            Titik panas adalah deteksi panas satelit, bukan kebakaran yang terkonfirmasi, dan bukan bukti siapa
            penyebabnya.
          </p>
        </div>
      </section>

      <section ref={setSectionRef(1)} className="kisah-section">
        <div className="kisah-block">
          <h2>Bukan cuma siapa yang menyulut, tapi kenapa semuanya mudah terbakar.</h2>
          <p className="prose">
            Gambut adalah lapisan bahan organik tebal yang menyerap air seperti spons. Selama muka airnya tinggi, gambut
            sulit terbakar. Begitu dikeringkan — oleh saluran drainase atau musim kering panjang — spons itu kering
            dari atas ke bawah.
          </p>
          <p className="prose">
            Api di gambut tidak hanya menyala di permukaan. Ia merayap di bawah tanah, bersembunyi berhari-hari, lalu
            muncul kembali di tempat lain.
          </p>
          <blockquote>
            <p>
              Bayangkan sebuah pom bensin meledak, dan di sebelahnya ada pabrik korek api. Semua orang sibuk bertanya,
              siapa yang menyalakan apinya? Padahal pertanyaan yang lebih penting, kenapa dua hal itu dibiarkan
              bersebelahan? Gambut yang dikeringkan adalah pom bensinnya, api adalah koreknya. Menghukum penyulut itu
              perlu, tapi kalau gambutnya tetap kering, percikan berikutnya cuma soal waktu.
            </p>
          </blockquote>
          <p className="kisah-note">
            Analogi tentang sebab langsung dan sebab struktural — bukan klaim tentang pelaku tertentu.
          </p>
          <PeatDiagram />
        </div>
      </section>

      <section ref={setSectionRef(2)} className="kisah-section">
        <div ref={timelineRef} className="kisah-timeline">
          <div ref={stickyRef} className="kisah-timeline-sticky sky-1">
            <h2 className="visually-hidden">20 tahun dalam titik panas</h2>
            <p className="kisah-kicker">20 tahun dalam titik panas</p>
            <div ref={yearRef} className="kisah-year">
              2006
            </div>
            <p className="kisah-count">
              <span ref={countWrapRef} className="num">
                <Sourced value="—" unit="titik panas MODIS" source={HISTORY_SOURCE} />
              </span>
            </p>
            <p className="kisah-area">
              <span ref={areaTextRef}>Luas terbakar: belum ada angka terverifikasi</span>{' '}
              <a ref={areaLinkRef} className="kisah-area-link" href="#" target="_blank" rel="noopener noreferrer" hidden>
                sumber
              </a>
            </p>
            <div ref={stripRef}>
              <YearStrip years={years.map((y) => ({ year: y.year, count: y.count }))} />
            </div>
            <p className="kisah-note">
              {dataFailed
                ? 'Data historis gagal dimuat. Muat ulang halaman untuk mencoba lagi.'
                : 'Gulir perlahan untuk menyusuri tahun demi tahun.'}
            </p>
          </div>
        </div>
      </section>

      <section ref={setSectionRef(3)} className="kisah-section">
        <div className="kisah-block kisah-screen sky-4">
          <p className="kisah-kicker">2015: puncak angka terverifikasi (2015–2025)</p>
          <p className="kisah-big num">
            <Sourced value={figures.luas2015.value} unit={figures.luas2015.unit} source={figures.luas2015.source} />
          </p>
          <p className="kisah-sub">
            <Sourced value={`${figures.skala2015.value} ${figures.skala2015.unit}`} source={figures.skala2015.source} />
          </p>
        </div>
        <div className="kisah-block kisah-screen sky-4">
          <p className="kisah-big num">
            <Sourced value={figures.rugi2015.value} source={figures.rugi2015.source} />
          </p>
          <p className="kisah-sub">{figures.rugi2015.label.toLowerCase()}.</p>
        </div>
        <div className="kisah-block kisah-screen sky-4">
          <p className="kisah-big num">
            <Sourced value={figures.ispa2015.value} unit={figures.ispa2015.unit} source={figures.ispa2015.source} />
          </p>
          <p className="kisah-sub">infeksi saluran pernapasan akut akibat asap.</p>
        </div>
        <div className="kisah-block">
          <p className="kisah-question">2015 yang terparah sejak pencatatan SiPongi 2015. Lalu apa yang berubah setelahnya?</p>
        </div>
      </section>

      <section ref={setSectionRef(4)} className="kisah-section">
        <div className="kisah-block">
          <h2>Setelah 2015</h2>
          <p className="prose">
            2016: pemerintah membentuk{' '}
            <Sourced value="Badan Restorasi Gambut" source={{ ...sources.pantauGambut, period: '2016' }} /> untuk
            memulihkan lahan gambut yang rusak.
          </p>
          <p className="prose">
            Tapi kebakaran besar kembali pada 2019:{' '}
            <Sourced value={figures.luas2019.value} unit={figures.luas2019.unit} source={figures.luas2019.source} /> luas
            indikatif terbakar tercatat oleh SiPongi.
          </p>
          <p className="prose">
            Pemantauan lain mencatat{' '}
            <Sourced value={figures.gambut2019Pg.value} unit={figures.gambut2019Pg.unit} source={figures.gambut2019Pg.source} />{' '}
            khusus di lahan gambut. Dua angka ini berbeda karena metodenya berbeda: luas indikatif terbakar
            dibandingkan dengan luas gambut saja — keduanya dipakai, bukan digabung.
          </p>
          <p className="kisah-question">Kalau restorasi berjalan, kenapa 2019 terbakar lagi?</p>
        </div>
      </section>

      <section ref={setSectionRef(5)} className="kisah-section">
        <div className="kisah-block">
          <h2>2026: yang terjadi sekarang</h2>
          <p className="prose">
            Januari–Juli 2026:{' '}
            <Sourced value={figures.luas2026Jul.value} unit={figures.luas2026Jul.unit} source={figures.luas2026Jul.source} />{' '}
            terbakar — naik 47% dari periode yang sama 2019 dan 80% dari 2023.
          </p>
          <p className="prose">
            Sampai Oktober 2026:{' '}
            <Sourced value={figures.luas2026Okt.value} unit={figures.luas2026Okt.unit} source={figures.luas2026Okt.source} />,
            dengan perkiraan kerugian <Sourced value={figures.rugi2026.value} source={figures.rugi2026.source} />.
          </p>
          <p className="prose">
            Akumulasi 2015–Oktober 2026:{' '}
            <Sourced value={figures.akumulasi.value} unit={figures.akumulasi.unit} source={figures.akumulasi.source} />.
          </p>
          <p className="prose">
            Sebagai konteks, pada El Niño 2023 SiPongi mencatat{' '}
            <Sourced value={figures.luas2023.value} unit={figures.luas2023.unit} source={figures.luas2023.source} /> luas
            indikatif terbakar, dengan kejadian antara lain di{' '}
            <Sourced value="kawasan Gunung Arjuno" source={sources.kompas2023} />.
          </p>
          <p className="prose kisah-live">
            {liveStatus === 'ok' && live ? (
              <Sourced
                value={liveCount === null ? null : formatId(liveCount)}
                unit="lokasi titik panas dalam 7 hari terakhir"
                source={{
                  name: 'live.json (NASA FIRMS NRT)',
                  url: 'https://firms.modaps.eosdis.nasa.gov/',
                  period: '7 hari terakhir',
                  fetchedAt: live.generatedAt,
                  status: 'dihitung',
                  note:
                    'Lokasi unik ±1 km dengan sedikitnya satu deteksi bukan-keyakinan-rendah dari satelit NASA FIRMS mana pun. Titik panas bukan kebakaran terkonfirmasi.',
                }}
              />
            ) : liveStatus === 'loading' ? (
              'Data live sedang dimuat…'
            ) : (
              <>
                Data live belum tersedia. Cek <a href={import.meta.env.BASE_URL}>halaman Pantau</a> untuk status terkini.
              </>
            )}
          </p>
        </div>
      </section>

      <section ref={setSectionRef(6)} className="kisah-section">
        <div className="kisah-block">
          <h2>Apa yang bisa dilakukan</h2>
          <p className="prose">
            Pemantauan dini memberi waktu untuk bersiap — untuk relawan desa, Manggala Agni, dan BPBD. Metode dan batas
            data dijelaskan terbuka di halaman metode.
          </p>
          <ul className="kisah-actions">
            <li>
              <a className="kisah-action-primary" href={import.meta.env.BASE_URL}>
                Pantau peta live
              </a>
            </li>
            <li>
              <button type="button" className="kisah-action" onClick={onShare}>
                Bagikan halaman ini
              </button>
              <span className="kisah-share-status" role="status">
                {shareAnnouncement}
              </span>
            </li>
            <li>
              <a className="kisah-action" href="https://pantaugambut.id" target="_blank" rel="noopener noreferrer">
                Ikut mendukung restorasi gambut
              </a>
            </li>
            <li>
              <a className="kisah-action" href={`${import.meta.env.BASE_URL}metode/`}>
                Metode dan sumber
              </a>
            </li>
          </ul>
          <p className="kisah-note">
            Angka luas terbakar tahunan 2015–Juli 2026 diverifikasi langsung dari API resmi SiPongi. Angka tahun
            2006–2014, perkiraan kerugian ekonomi, kasus ISPA, serta angka Oktober 2026 masih berstatus belum
            diverifikasi. Detail sumber ada di halaman Metode dan sumber.
          </p>
        </div>
      </section>
    </>
  );
}
