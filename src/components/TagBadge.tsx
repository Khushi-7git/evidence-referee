import { AlertTriangle, Ban, ShieldCheck } from 'lucide-react';
import type { EvidenceTag } from '../lib/referee';

interface TagBadgeProps {
  tag: EvidenceTag;
  size?: 'sm' | 'md';
}

const TAG_CONFIG: Record<
  EvidenceTag,
  {
    label: string;
    classes: string;
    Icon: typeof ShieldCheck;
  }
> = {
  Strong: {
    label: 'Strong',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Icon: ShieldCheck,
  },
  Weak: {
    label: 'Weak',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: AlertTriangle,
  },
  Discounted: {
    label: 'Discounted',
    classes: 'bg-rose-50 text-rose-800 border-rose-200',
    Icon: Ban,
  },
};

export function TagBadge({ tag, size = 'md' }: TagBadgeProps) {
  const { label, classes, Icon } = TAG_CONFIG[tag];
  const sizing =
    size === 'sm' ? 'px-2 py-0.5 text-xs gap-1' : 'px-2.5 py-1 text-xs gap-1.5';

  return (
    <span
      className={`inline-flex items-center font-medium border rounded-md whitespace-nowrap shrink-0 ${sizing} ${classes}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
