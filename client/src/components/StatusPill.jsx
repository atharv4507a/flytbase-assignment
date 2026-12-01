const TONE_CLASSES = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  CLOSED: 'bg-slate-600/20 text-slate-300 ring-slate-500/40',
  REVOKED: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
  EXPIRED: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  CRITICAL: 'bg-rose-500/20 text-rose-200 ring-rose-500/40',
  HIGH: 'bg-orange-500/20 text-orange-200 ring-orange-500/40',
  MEDIUM: 'bg-amber-500/20 text-amber-200 ring-amber-500/40',
  LOW: 'bg-sky-500/20 text-sky-200 ring-sky-500/40',
  INFO: 'bg-slate-500/20 text-slate-200 ring-slate-500/40',
  ORGANIZER: 'bg-sky-500/20 text-sky-200 ring-sky-500/40',
  RESPONDER: 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30',
};

export default function StatusPill({ value, label }) {
  const cls = TONE_CLASSES[value] || 'bg-slate-700/40 text-slate-200 ring-slate-600/40';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${cls}`}
    >
      {label || value}
    </span>
  );
}
