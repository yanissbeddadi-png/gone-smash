import { cn } from '@/lib/cn';

export function SonarMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <circle cx="12" cy="12" r="2.2" fill="#5488FF" />
      <path d="M7.5 7.5a6.4 6.4 0 0 0 0 9" stroke="#5488FF" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M16.5 7.5a6.4 6.4 0 0 1 0 9" stroke="#5488FF" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M4.3 4.3a11 11 0 0 0 0 15.4" stroke="#9274FF" strokeWidth="1.7" strokeLinecap="round" strokeOpacity=".8" />
      <path d="M19.7 4.3a11 11 0 0 1 0 15.4" stroke="#9274FF" strokeWidth="1.7" strokeLinecap="round" strokeOpacity=".8" />
    </svg>
  );
}

export function SonarLogo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2', className)}>
      <SonarMark />
      <span className="text-[15px] font-semibold tracking-[0.22em] text-fg">SONAR</span>
    </span>
  );
}
