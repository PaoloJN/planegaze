import { cn } from '@/lib/utils';
import { PLANE_PATH } from '@/lib/constants';

export function PlanegazeLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 240"
      fill="currentColor"
      aria-label="Planegaze"
      className={cn('inline-block', className)}
    >
      <path d={PLANE_PATH} />
    </svg>
  );
}
