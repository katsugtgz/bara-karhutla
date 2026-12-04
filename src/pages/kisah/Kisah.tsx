import { useEffect, useRef, useState } from 'react';
import { SiteHeader } from '../../components/SiteHeader';
import { areaFiguresByYear } from '../../content/chronology';
import { KisahStorySections } from './KisahStorySections';
import { KisahScene, type SceneRefs, type SceneSection } from './scene';
import { useKisahData } from './useKisahData';
import './kisah.css';

function areaForYear(year: number): { text: string; url: string } | null {
  const f = areaFiguresByYear[year];
  if (!f) return null;
  const tag = f.source.status === 'belum diverifikasi' ? ' (belum diverifikasi)' : '';
  return { text: `Luas terbakar ${year}: ${f.value}${f.unit ? ` ${f.unit}` : ''}${tag}`, url: f.source.url ?? '' };
}

const SECTION_SPECS: Pick<SceneSection, 'preset' | 'year' | 'sky'>[] = [
  { preset: 'wide', year: 'all', sky: 'sky-1' },
  { preset: 'kalteng', sky: 'sky-2' },
  { preset: 'tilt' },
  { preset: 'west2015', year: 2015 },
  { preset: 'wide', year: 2019 },
  { preset: 'wide', year: 'live', sky: 'sky-2' },
  { preset: 'wide', sky: 'sky-1' },
];

function Kisah() {
  const skyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const yearRef = useRef<HTMLDivElement>(null);
  const countWrapRef = useRef<HTMLSpanElement>(null);
  const areaTextRef = useRef<HTMLSpanElement>(null);
  const areaLinkRef = useRef<HTMLAnchorElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);

  const { bundle, dataFailed } = useKisahData();
  const [webglFailed, setWebglFailed] = useState(false);
  const [shareAnnouncement, setShareAnnouncement] = useState('');
  const lastAnnouncementRef = useRef('');
  const shareTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== undefined) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const announceShare = (msg: string) => {
    window.clearTimeout(shareTimerRef.current);
    const out = msg === lastAnnouncementRef.current ? `${msg}\u00A0` : msg;
    lastAnnouncementRef.current = out;
    setShareAnnouncement('');
    requestAnimationFrame(() => setShareAnnouncement(out));
    shareTimerRef.current = window.setTimeout(() => setShareAnnouncement(''), 2500);
  };

  useEffect(() => {
    if (!bundle || !canvasRef.current || !timelineRef.current) return;
    const refs: SceneRefs = {
      skyEl: skyRef.current!,
      stickyEl: stickyRef.current!,
      yearEl: yearRef.current!,
      countWrap: countWrapRef.current!,
      areaTextEl: areaTextRef.current!,
      areaLinkEl: areaLinkRef.current!,
      stripEl: stripRef.current!,
    };
    const sections = SECTION_SPECS.map((spec, i) => ({ ...spec, el: sectionRefs.current[i]! }));
    const scene = new KisahScene({
      canvas: canvasRef.current,
      land: bundle.land,
      history: bundle.history,
      live: bundle.live,
      refs,
      sections,
      timelineEl: timelineRef.current,
      areaForYear,
      onWebglUnavailable: () => setWebglFailed(true),
    });
    return () => scene.dispose();
  }, [bundle]);

  const handleShare = async () => {
    const url = location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: document.title, url });
        announceShare('Tautan dibagikan');
        return;
      }
      throw new Error('no navigator.share');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(url);
        announceShare('Tautan tersalin');
      } catch {
        announceShare('Gagal menyalin tautan');
      }
    }
  };

  const years = bundle?.history.years ?? [];
  const live = bundle?.live ?? null;
  const liveCount = bundle?.liveCount ?? null;
  const liveStatus: 'loading' | 'ok' | 'unavailable' = bundle
    ? bundle.live
      ? 'ok'
      : 'unavailable'
    : dataFailed
      ? 'unavailable'
      : 'loading';

  const setSectionRef = (idx: number) => (el: HTMLElement | null) => {
    sectionRefs.current[idx] = el;
  };

  return (
    <div className="kisah">
      <div ref={skyRef} className={`kisah-sky sky-1${webglFailed || dataFailed ? ' is-visible' : ''}`} aria-hidden />
      <canvas ref={canvasRef} className={`kisah-canvas${webglFailed || dataFailed ? ' is-off' : ''}`} aria-hidden />

      <SiteHeader current="kisah" />

      <main className="kisah-main" id="konten" tabIndex={-1}>
        <KisahStorySections
          setSectionRef={setSectionRef}
          stickyRef={stickyRef}
          yearRef={yearRef}
          countWrapRef={countWrapRef}
          areaTextRef={areaTextRef}
          areaLinkRef={areaLinkRef}
          stripRef={stripRef}
          timelineRef={timelineRef}
          years={years}
          dataFailed={dataFailed}
          live={live}
          liveCount={liveCount}
          liveStatus={liveStatus}
          shareAnnouncement={shareAnnouncement}
          onShare={() => void handleShare()}
        />
      </main>
    </div>
  );
}

export default Kisah;
