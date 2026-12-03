import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AnalysisView } from '@/components/analysis/analysis-view';

export const metadata: Metadata = { title: 'Analyses détaillées' };

export default function AnalysisPage() {
  return (
    <Suspense>
      <AnalysisView />
    </Suspense>
  );
}
