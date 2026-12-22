import React from 'react';
import { Crown } from 'lucide-react';

export const ProChip: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`chip chip-pro !px-1.5 !py-0 text-[0.625rem] ${className}`}>
    <Crown className="w-2.5 h-2.5" aria-hidden="true" />
    PRO
  </span>
);
