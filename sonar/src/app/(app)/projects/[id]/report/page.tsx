import type { Metadata } from 'next';
import { ReportView } from '@/components/reports/report-view';

export const metadata: Metadata = { title: 'Rapport' };

export default function ReportPage() {
  return <ReportView />;
}
