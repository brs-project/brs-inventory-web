import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { BrsMark } from './BrsMark'
import { IstClock } from './IstClock'
import { easings, dur } from '@lib/motion'

// App version displayed in status chip (factual, never fabricated metrics)
const APP_VERSION = '0.1'

const TOPO_PATHS = [
  'M-20,120 C60,80 140,160 220,120 C300,80 380,140 460,100 C540,60 620,130 700,100',
  'M-20,180 C80,140 180,220 260,170 C340,120 420,190 500,150 C580,110 660,180 740,150',
  'M-20,240 C100,200 200,280 300,230 C400,180 480,250 560,210 C640,170 720,240 780,200',
]

const GRID_SIZE = 32

/** Parallax shift for a layer given its depth (px) using CSS custom properties */
function parallaxStyle(depth: number, extraStyle?: React.CSSProperties): React.CSSProperties {
  return {
    transform: `translate(calc(var(--px, 0) * ${depth}px), calc(var(--py, 0) * ${depth}px))`,
    transition: 'transform 180ms ease-out',
    willChange: 'transform',
    ...extraStyle,
  }
}

interface TopoLinesProps {
  paused: boolean
}

function TopoLines({ paused }: TopoLinesProps) {
  return (
    <>
      <style>{`
        @keyframes pathDraw0 { from { stroke-dashoffset: 1200; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes pathDraw1 { from { stroke-dashoffset: 1200; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes pathDraw2 { from { stroke-dashoffset: 1200; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes loadBar   { from { transform: translateX(-100%); } to { transform: translateX(200%); } }
        @keyframes sweepDiag { from { transform: translate(-40%, -40%); } to { transform: translate(140%, 140%); } }
      `}</style>
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        preserveAspectRatio="xMidYMid slice"
        viewBox="0 0 680 480"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="topoFade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%"   stopColor="#10B981" stopOpacity="0" />
            <stop offset="30%"  stopColor="#10B981" stopOpacity="0.11" />
            <stop offset="70%"  stopColor="#10B981" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="barFade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%"   stopColor="#10B981" stopOpacity="0" />
            <stop offset="50%"  stopColor="#10B981" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sweepFade" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%"   stopColor="#10B981" stopOpacity="0" />
            <stop offset="45%"  stopColor="#10B981" stopOpacity="0.04" />
            <stop offset="55%"  stopColor="#10B981" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Layer 0: static topo paths draw in on mount */}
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
              animationPlayState: paused ? 'paused' : 'running',
            }}
          />
        ))}

        {/* Layer 1: load-flow strips at different speeds (opacity < 0.15) */}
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
              animationPlayState: paused ? 'paused' : 'running',
            }}
          />
        ))}

        {/* Layer 2: slow diagonal light sweep */}
        <rect
          x="-200"
          y="-200"
          width="300"
          height="900"
          fill="url(#sweepFade)"
          style={{
            animation: `sweepDiag 45s linear infinite`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
        />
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

const HEADLINE_WORDS = ['Scrap.', 'Scale.']
const HEADLINE_ACCENT = 'Sorted.'

const STATUS_CHIPS = [
  { label: 'Role-based access' },
  { label: 'Encrypted' },
  { label: `v${APP_VERSION}` },
]

export function BrandPanel() {
  const [paused, setPaused] = useState(false)

  // Pause ambient CSS animations when tab is not visible
  useEffect(() => {
    function onVisibility() { setPaused(document.hidden) }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  return (
    <div
      className="relative hidden lg:flex flex-col justify-between h-full overflow-hidden select-none"
      style={{ background: 'linear-gradient(145deg, #03150E 0%, #062217 55%, #0B3D26 100%)' }}
    >
      {/* Static layers (no parallax — deepest) */}
      <PrecisionGrid />
      <TopoLines paused={paused} />

      {/* Topographic layer — slight parallax depth 4 */}
      <div className="absolute inset-0 pointer-events-none" style={parallaxStyle(4)} />

      {/* Top brand mark — parallax depth 6 */}
      <div className="relative z-10 p-10" style={parallaxStyle(6)}>
        <motion.div
          className="flex items-center gap-4"
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: dur.medium, ease: easings.out, delay: 0.1 }}
        >
          <BrsMark className="h-9 w-9 text-emerald-400" />
          <div>
            <div className="text-white font-semibold tracking-wide text-base leading-tight">
              BRS Inventory
            </div>
            <div className="text-emerald-400/60 text-[11px] font-id uppercase tracking-widest mt-0.5">
              Weighbridge System
            </div>
          </div>
        </motion.div>
      </div>

      {/* Center headline — parallax depth 10 (closest) */}
      <div className="relative z-10 px-10" style={parallaxStyle(10)}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: dur.short, delay: 0.3 }}
        >
          <div className="text-[11px] font-id text-emerald-400/50 tracking-[0.2em] mb-3">
            Industrial Precision
          </div>
        </motion.div>

        {/* Per-word headline reveal */}
        <h1 className="text-white text-3xl font-semibold leading-tight tracking-tight">
          {HEADLINE_WORDS.map((word, i) => (
            <motion.span
              key={word}
              className="inline-block mr-[0.22em]"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.38 + i * 0.08, ease: [0.16, 1, 0.3, 1] }}
            >
              {word}
            </motion.span>
          ))}
          <br />
          <motion.span
            className="inline-block text-emerald-400"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.38 + HEADLINE_WORDS.length * 0.08, ease: [0.16, 1, 0.3, 1] }}
          >
            {HEADLINE_ACCENT}
          </motion.span>
        </h1>

        <motion.p
          className="mt-4 text-emerald-200/40 text-sm leading-relaxed max-w-[260px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: dur.medium, delay: 0.72 }}
        >
          Real-time weighbridge operations, inventory tracking, and billing — built for the yard.
        </motion.p>

        {/* Status chips — factual only, no fabricated metrics */}
        <motion.div
          className="flex flex-wrap gap-2 mt-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: dur.medium, delay: 0.9 }}
        >
          {STATUS_CHIPS.map((chip, i) => (
            <motion.div
              key={chip.label}
              className="text-[10px] font-id text-emerald-400/40 border border-emerald-500/15 rounded px-2.5 py-1 leading-none"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: dur.short, delay: 0.9 + i * 0.08 }}
            >
              {chip.label}
            </motion.div>
          ))}
        </motion.div>

        <div className="mt-8 flex items-center gap-2">
          <div className="h-px flex-1 bg-emerald-500/20" />
          <span className="text-emerald-400/35 text-[10px] font-id tracking-widest whitespace-nowrap">
            Precision. Scale. Profit.
          </span>
        </div>
      </div>

      {/* Bottom IST clock — parallax depth 4 */}
      <div className="relative z-10 p-10" style={parallaxStyle(4)}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: dur.medium, delay: 0.65 }}
        >
          <IstClock />
        </motion.div>
      </div>

      {/* Edge vignette */}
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
