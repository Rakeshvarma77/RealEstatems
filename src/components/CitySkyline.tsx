import { useMemo } from 'react';
import { Building2, Calculator, GraduationCap, ShieldCheck } from 'lucide-react';

interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
  warm: boolean;
}

interface Tower {
  x: number;
  w: number;
  h: number;
  cols: number;
  rows: number;
  cap?: 'flat' | 'stepped' | 'slant' | 'spire';
  winStyle?: 'grid' | 'stripes' | 'slits';
}

const BACK_BUILDINGS = [
  { x: -40, w: 96, h: 128 },
  { x: 52, w: 68, h: 102 },
  { x: 112, w: 92, h: 158 },
  { x: 196, w: 72, h: 118 },
  { x: 260, w: 102, h: 176 },
  { x: 352, w: 68, h: 134 },
  { x: 412, w: 86, h: 156 },
  { x: 488, w: 108, h: 196 },
  { x: 586, w: 74, h: 142 },
  { x: 650, w: 92, h: 174 },
  { x: 732, w: 70, h: 124 },
  { x: 794, w: 102, h: 186 },
  { x: 886, w: 78, h: 152 },
  { x: 954, w: 96, h: 198 },
  { x: 1040, w: 72, h: 134 },
  { x: 1104, w: 104, h: 178 },
  { x: 1198, w: 84, h: 146 },
  { x: 1272, w: 98, h: 184 },
  { x: 1360, w: 120, h: 156 },
];

const FRONT_TOWERS: Tower[] = [
  { x: 0, w: 72, h: 156, cols: 3, rows: 10, cap: 'stepped', winStyle: 'grid' },
  { x: 70, w: 50, h: 108, cols: 2, rows: 6, cap: 'flat', winStyle: 'grid' },
  { x: 118, w: 82, h: 176, cols: 4, rows: 11, cap: 'stepped', winStyle: 'grid' },
  { x: 198, w: 58, h: 132, cols: 3, rows: 8, cap: 'slant', winStyle: 'stripes' },
  { x: 254, w: 66, h: 152, cols: 3, rows: 9, cap: 'flat', winStyle: 'slits' },
  { x: 318, w: 48, h: 102, cols: 2, rows: 6, cap: 'flat', winStyle: 'grid' },
  { x: 364, w: 88, h: 196, cols: 4, rows: 12, cap: 'stepped', winStyle: 'grid' },
  { x: 450, w: 56, h: 126, cols: 3, rows: 8, cap: 'flat', winStyle: 'grid' },
  { x: 504, w: 68, h: 162, cols: 3, rows: 10, cap: 'spire', winStyle: 'stripes' },
  { x: 570, w: 46, h: 98, cols: 2, rows: 6, cap: 'flat', winStyle: 'slits' },
  { x: 614, w: 84, h: 184, cols: 4, rows: 11, cap: 'stepped', winStyle: 'grid' },
  { x: 696, w: 60, h: 136, cols: 3, rows: 8, cap: 'slant', winStyle: 'grid' },
  { x: 754, w: 76, h: 170, cols: 4, rows: 10, cap: 'flat', winStyle: 'stripes' },
  { x: 828, w: 54, h: 118, cols: 2, rows: 7, cap: 'flat', winStyle: 'grid' },
  { x: 880, w: 92, h: 208, cols: 4, rows: 13, cap: 'stepped', winStyle: 'grid' },
  { x: 970, w: 62, h: 142, cols: 3, rows: 8, cap: 'flat', winStyle: 'slits' },
  { x: 1030, w: 76, h: 172, cols: 3, rows: 10, cap: 'spire', winStyle: 'grid' },
  { x: 1104, w: 56, h: 122, cols: 3, rows: 7, cap: 'flat', winStyle: 'grid' },
  { x: 1158, w: 84, h: 188, cols: 4, rows: 12, cap: 'stepped', winStyle: 'stripes' },
  { x: 1240, w: 68, h: 146, cols: 3, rows: 9, cap: 'slant', winStyle: 'grid' },
  { x: 1306, w: 58, h: 116, cols: 2, rows: 7, cap: 'flat', winStyle: 'grid' },
  { x: 1362, w: 82, h: 180, cols: 4, rows: 11, cap: 'stepped', winStyle: 'grid' },
];

const USAGE_PILLARS = [
  {
    icon: Building2,
    title: 'Owner-Direct Sales',
    desc: 'Homes, villas, plots & land — checked with owner documents before going live.',
  },
  {
    icon: GraduationCap,
    title: 'Verified Budget Rentals',
    desc: 'Rooms, PGs & shared flats for students and bachelors with zero fake listings.',
  },
  {
    icon: Calculator,
    title: 'Smart Rate & Cost Tools',
    desc: 'Compare market vs. govt circle rates, estimate EMI, stamp duty & sharing splits.',
  },
];

const BASE_Y = 238;

export function CitySkyline({ visible }: { visible: boolean }) {
  // Batch windows into just 3 GPU-composited groups (eliminates 250+ individual repaint animations!)
  const windowGroups = useMemo<[WindowRect[], WindowRect[], WindowRect[]]>(() => {
    const groups: [WindowRect[], WindowRect[], WindowRect[]] = [[], [], []];
    FRONT_TOWERS.forEach((t, tIdx) => {
      const topY = BASE_Y - t.h;
      const padX = Math.max(8, t.w * 0.14);
      const innerW = t.w - padX * 2;
      const rowStep = (t.h - 24) / t.rows;

      if (t.winStyle === 'stripes') {
        for (let r = 0; r < t.rows; r++) {
          const seed = (tIdx * 17 + r * 7) % 10;
          if (seed === 0) continue;
          groups[(tIdx + r) % 3].push({
            x: t.x + padX,
            y: topY + 14 + r * rowStep,
            w: innerW,
            h: Math.max(3, rowStep * 0.38),
            warm: seed > 4,
          });
        }
      } else if (t.winStyle === 'slits') {
        const colStep = innerW / t.cols;
        for (let c = 0; c < t.cols; c++) {
          groups[(tIdx + c) % 3].push({
            x: t.x + padX + c * colStep + colStep * 0.25,
            y: topY + 16,
            w: Math.max(3, colStep * 0.35),
            h: Math.max(20, t.h - 32),
            warm: (tIdx + c) % 2 === 0,
          });
        }
      } else {
        const colStep = innerW / t.cols;
        for (let r = 0; r < t.rows; r++) {
          for (let c = 0; c < t.cols; c++) {
            const seed = (tIdx * 13 + r * 11 + c * 5) % 9;
            if (seed === 1 || seed === 5) continue;
            groups[(tIdx * 2 + r + c) % 3].push({
              x: t.x + padX + c * colStep + colStep * 0.2,
              y: topY + 14 + r * rowStep,
              w: Math.max(4, colStep * 0.56),
              h: Math.max(4, rowStep * 0.46),
              warm: seed > 4,
            });
          }
        }
      }
    });
    return groups;
  }, []);

  return (
    <div className="relative mt-6 sm:mt-10 overflow-hidden bg-gradient-to-b from-[#FFF0DC] via-[#F7E2C6] to-[#EAD0B0] pt-10 sm:pt-14">
      {/* Integrated editorial quote + DirectEstate platform usage strip */}
      <div className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 space-y-6 pb-4 sm:pb-6">
        <div
          className={`de-reveal ${
            visible ? 'is-visible' : ''
          } max-w-3xl mx-auto text-center space-y-2.5`}
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#790B13]/10 text-[#790B13] border border-[#790B13]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em]">
            <ShieldCheck size={12} /> Built for Real Owners &amp; Honest Deals
          </span>
          <blockquote className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#261314] leading-tight tracking-[-0.02em]">
            &ldquo;Every roof belongs to a real owner — verified before you ever step inside.&rdquo;
          </blockquote>
          <p className="text-xs sm:text-sm text-[#5C4542] max-w-xl mx-auto leading-relaxed">
            One platform connecting property owners directly with buyers, families, bachelors, and
            students — zero brokers, zero fake listings.
          </p>
        </div>

        {/* 3 crisp usage cards floating seamlessly above the skyline */}
        <div className="grid sm:grid-cols-3 gap-3 sm:gap-4 max-w-5xl mx-auto">
          {USAGE_PILLARS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                style={{ transitionDelay: `${100 + idx * 80}ms` }}
                className={`de-reveal ${
                  visible ? 'is-visible' : ''
                } rounded-2xl bg-[#FFFBF5]/92 border border-[#DFC9AC] p-4 sm:p-5 shadow-[0_14px_34px_-22px_rgba(38,19,20,0.45)] flex items-start gap-3`}
              >
                <span className="w-9 h-9 rounded-xl bg-[#790B13] text-[#FFF0DC] grid place-items-center shrink-0">
                  <Icon size={17} />
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-sm text-[#261314]">{item.title}</h3>
                  <p className="text-xs text-[#6B4E47] leading-relaxed mt-0.5">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Smooth 60fps multi-layer architectural skyline */}
      <div
        aria-hidden="true"
        className="relative w-full overflow-hidden select-none pointer-events-none leading-none -mt-2 sm:-mt-4"
      >
        <div className="absolute inset-x-0 bottom-0 h-[72%] bg-gradient-to-t from-[#790B13]/20 via-[#790B13]/8 to-transparent" />

        <svg
          viewBox="0 0 1440 246"
          preserveAspectRatio="xMidYMax slice"
          className="relative block w-full h-[135px] sm:h-[185px] lg:h-[224px]"
        >
          <defs>
            <linearGradient id="de-sky-back" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#790B13" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#5B1F31" stopOpacity="0.52" />
            </linearGradient>
            <linearGradient id="de-sky-front" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4A070C" />
              <stop offset="50%" stopColor="#261314" />
              <stop offset="100%" stopColor="#180809" />
            </linearGradient>
          </defs>

          {/* Back drifting skyline silhouette (single GPU layer) */}
          <g
            className={`de-skyline-back ${visible ? 'is-visible' : ''}`}
            fill="url(#de-sky-back)"
          >
            {BACK_BUILDINGS.map((b, i) => (
              <rect key={i} x={b.x} y={BASE_Y - b.h} width={b.w} height={b.h + 12} rx={2} />
            ))}
          </g>

          {/* Foreground towers + caps */}
          <g className={`de-skyline-front ${visible ? 'is-visible' : ''}`}>
            {FRONT_TOWERS.map((t, i) => {
              const topY = BASE_Y - t.h;
              return (
                <g key={i}>
                  {t.cap === 'stepped' && (
                    <rect
                      x={t.x + t.w * 0.16}
                      y={topY - 12}
                      width={t.w * 0.68}
                      height={14}
                      fill="#3B0509"
                      rx={1.5}
                    />
                  )}
                  {t.cap === 'spire' && (
                    <>
                      <rect
                        x={t.x + t.w * 0.25}
                        y={topY - 10}
                        width={t.w * 0.5}
                        height={12}
                        fill="#3B0509"
                      />
                      <rect
                        x={t.x + t.w * 0.48}
                        y={topY - 30}
                        width={2.5}
                        height={22}
                        fill="#790B13"
                      />
                      <circle
                        cx={t.x + t.w * 0.48 + 1.25}
                        cy={topY - 31}
                        r={2.5}
                        fill="#FFF0DC"
                        className="de-beacon-pulse"
                      />
                    </>
                  )}
                  {t.cap === 'slant' ? (
                    <polygon
                      points={`${t.x},${topY + 14} ${t.x + t.w},${topY} ${t.x + t.w},${BASE_Y + 10} ${t.x},${BASE_Y + 10}`}
                      fill="url(#de-sky-front)"
                    />
                  ) : (
                    <rect
                      x={t.x}
                      y={topY}
                      width={t.w}
                      height={t.h + 10}
                      fill="url(#de-sky-front)"
                      rx={1.5}
                    />
                  )}
                  {t.cap !== 'slant' && (
                    <rect
                      x={t.x + 1}
                      y={topY}
                      width={t.w - 2}
                      height={1.5}
                      fill="#E6D3B8"
                      opacity={0.3}
                    />
                  )}
                </g>
              );
            })}

            {/* ONLY 3 GPU-composited window layers instead of 250+ individual animations */}
            {windowGroups.map((group, gIdx) => (
              <g
                key={gIdx}
                className={`de-window-layer de-window-layer-${gIdx + 1}`}
              >
                {group.map((win, idx) => (
                  <rect
                    key={idx}
                    x={win.x}
                    y={win.y}
                    width={win.w}
                    height={win.h}
                    rx={0.8}
                    fill={win.warm ? '#F7D7A8' : '#FFF0DC'}
                  />
                ))}
              </g>
            ))}
          </g>

          {/* Ground foundation line */}
          <rect x={0} y={BASE_Y} width={1440} height={8} fill="#180809" />
          <rect x={0} y={BASE_Y - 1} width={1440} height={2} fill="#790B13" opacity={0.85} />
        </svg>
      </div>
    </div>
  );
}
