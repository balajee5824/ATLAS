import React from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { getReviewStalenessStatus } from '../../utils/knowledgeEngine';

interface StalenessBadgeProps {
  nextReviewDate?: string | null;
  status?: string | null;
  compact?: boolean;
  className?: string;
}

export const StalenessBadge: React.FC<StalenessBadgeProps> = ({
  nextReviewDate,
  status,
  compact = false,
  className = '',
}) => {
  const info = getReviewStalenessStatus(nextReviewDate, new Date(), 21, status);
  if (info.state !== 'overdue' && info.state !== 'due_soon') {
    return null;
  }

  const isOverdue = info.state === 'overdue';
  return (
    <span
      title={info.label}
      data-staleness-state={info.state}
      className={`inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap shrink-0 border atlas-badge-raised ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      } ${
        isOverdue
          ? 'bg-red-50 text-red-700 border-red-200'
          : 'bg-amber-50 text-amber-800 border-amber-200'
      } ${className}`}
    >
      {isOverdue ? (
        <AlertTriangle className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      ) : (
        <Clock className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      )}
      <span>{compact ? info.shortLabel : info.label}</span>
    </span>
  );
};
