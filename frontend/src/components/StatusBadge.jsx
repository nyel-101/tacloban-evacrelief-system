import React from 'react';

const STYLES = {
  Available: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Open: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Near Capacity': 'bg-amber-50 text-amber-800 border-amber-200',
  Standby: 'bg-amber-50 text-amber-800 border-amber-200',
  Full: 'bg-rose-50 text-rose-800 border-rose-200',
  Closed: 'bg-slate-100 text-slate-600 border-slate-200',

  NORMAL: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ADVISORY: 'bg-sky-50 text-sky-800 border-sky-200',
  WARNING: 'bg-amber-50 text-amber-900 border-amber-300',
  CRITICAL: 'bg-rose-50 text-rose-800 border-rose-300',
  INFO: 'bg-slate-100 text-slate-700 border-slate-200',

  Normal: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Low Stock': 'bg-amber-50 text-amber-800 border-amber-200',
  'Out of Stock': 'bg-rose-50 text-rose-800 border-rose-200',

  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  'Partially Fulfilled': 'bg-sky-50 text-sky-800 border-sky-200',
  Fulfilled: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Low: 'bg-slate-100 text-slate-600 border-slate-200',
  Medium: 'bg-sky-50 text-sky-800 border-sky-200',
  High: 'bg-amber-50 text-amber-900 border-amber-300',
  Critical: 'bg-rose-50 text-rose-800 border-rose-300',

  'Checked In': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Checked Out': 'bg-slate-100 text-slate-600 border-slate-200',
  Active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Inactive: 'bg-slate-100 text-slate-600 border-slate-200',
  Locked: 'bg-rose-50 text-rose-800 border-rose-300',
  ENFORCED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  HEALTHY: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

export default function StatusBadge({ value, className = '' }) {
  const style = STYLES[value] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap ${style} ${className}`}
    >
      {value}
    </span>
  );
}
