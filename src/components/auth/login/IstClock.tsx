import { useState, useEffect } from 'react'

function getIst() {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date())
}

function getIstDate() {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date())
}

export function IstClock() {
  const [time, setTime] = useState(getIst)
  const [date] = useState(getIstDate)

  useEffect(() => {
    const id = setInterval(() => setTime(getIst()), 1000)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="text-right tabular-nums select-none" aria-label={`Current IST time: ${time}`}>
      <div className="text-emerald-200/90 font-mono text-sm tracking-widest">{time} IST</div>
      <div className="text-emerald-400/50 text-[11px] mt-0.5">{date}</div>
    </div>
  )
}
