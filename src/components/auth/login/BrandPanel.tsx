import { motion } from 'framer-motion'
import { BrsMark } from './BrsMark'
import { IstClock } from './IstClock'
import { easings, dur } from '@lib/motion'

const TOPO_PATHS = [
  'M-20,120 C60,80 140,160 220,120 C300,80 380,140 460,100 C540,60 620,130 700,100',
  'M-20,180 C80,140 180,220 260,170 C340,120 420,190 500,150 C580,110 660,180 740,150',
  'M-20,240 C100,200 200,280 300,230 C400,180 480,250 560,210 C640,170 720,240 780,200',
]

const GRID_SIZE = 32

function TopoLines() {
  return (
    <>
      <style>{`
        @keyframes pathDraw0 { from { stroke-dashoffset: 1200; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes pathDraw1 { from { stroke-dashoffset: 1200; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes pathDraw2 { from { stroke-dashoffset: 1200; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes loadBar { from { transform: translateX(-100%); } to { transform: translateX(200%); } }
      `}</style>
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        preserveAspectRatio="xMidYMid slice"
        viewBox="0 0 680 480"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="topoFade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0" />
            <stop offset="30%" stopColor="#10B981" stopOpacity="0.12" />
            <stop offset="70%" stopColor="#10B981" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="barFade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0" />
            <stop offset="50%" stopColor="#10B981" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </linearGradient>
        </defs>

        {TOPO_PATHS.map((d, i) => (
          <path
            key={i}
            d={d}
            stroke="url(#topoFade)"
            strokeWidth="1"
            fill="none"
            style={{
              strokeDasharray: 1200,
              strokeDashoffset: 1200,
              animation: `pathDraw${i} ${2.5 + i * 0.4}s cubic-bezier(0.16,1,0.3,1) ${i * 0.3}s forwards`,
            }}
          />
        ))}

        {/* Animated load bars via SVG foreignObject workaround: use rect with CSS */}
        {[0, 1, 2].map(i => (
          <rect
            key={`bar-${i}`}
            x="0"
            y={320 + i * 24}
            width="680"
            height="0.5"
            fill="url(#barFade)"
            style={{
              animation: `loadBar ${8 + i * 2}s linear ${i * 1.5}s infinite`,
              transformOrigin: 'center',
            }}
          />
        ))}
      </svg>
    </>
  )
}

function PrecisionGrid() {
  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none opacity-[0.03]"
      aria-hidden="true"
    >
      <defs>
        <pattern id="grid" width={GRID_SIZE} height={GRID_SIZE} patternUnits="userSpaceOnUse">
          <path
            d={`M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}`}
            fill="none"
            stroke="#10B981"
            strokeWidth="0.5"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
    </svg>
  )
}

export function BrandPanel() {
  return (
    <div
      className="relative hidden lg:flex flex-col justify-between h-full overflow-hidden select-none"
      style={{
        background: 'linear-gradient(145deg, #03150E 0%, #062217 55%, #0B3D26 100%)',
      }}
    >
      <PrecisionGrid />
      <TopoLines />

      {/* Top brand mark */}
      <motion.div
        className="relative z-10 p-10 flex items-center gap-4"
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: dur.medium, ease: easings.out, delay: 0.1 }}
      >
        <BrsMark className="h-9 w-9 text-emerald-400" />
        <div>
          <div className="text-white font-semibold tracking-wide text-base leading-tight">
            BRS Inventory
          </div>
          <div className="text-emerald-400/60 text-[11px] font-mono uppercase tracking-widest mt-0.5">
            Weighbridge System
          </div>
        </div>
      </motion.div>

      {/* Center headline */}
      <motion.div
        className="relative z-10 px-10"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: dur.long, ease: easings.out, delay: 0.25 }}
      >
        <div className="text-[11px] font-mono text-emerald-400/50 uppercase tracking-[0.2em] mb-3">
          Industrial Precision
        </div>
        <h1 className="text-white text-3xl font-semibold leading-tight tracking-tight">
          Scrap. Scale.
          <br />
          <span className="text-emerald-400">Sorted.</span>
        </h1>
        <p className="mt-4 text-emerald-200/40 text-sm leading-relaxed max-w-[260px]">
          Real-time weighbridge operations, inventory tracking, and billing — built for the yard.
        </p>

        <div className="mt-8 flex items-center gap-2">
          <div className="h-px flex-1 bg-emerald-500/20" />
          <span className="text-emerald-400/40 text-[10px] font-mono uppercase tracking-widest whitespace-nowrap">
            Precision. Scale. Profit.
          </span>
        </div>
      </motion.div>

      {/* Bottom IST clock */}
      <motion.div
        className="relative z-10 p-10"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: dur.medium, delay: 0.6 }}
      >
        <IstClock />
      </motion.div>

      {/* Vignette overlay */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 20% 50%, transparent 40%, rgba(2,20,13,0.7) 100%)',
        }}
      />
    </div>
  )
}
