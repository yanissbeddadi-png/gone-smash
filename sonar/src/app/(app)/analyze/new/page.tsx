import type { Metadata } from 'next';
import { UploadView } from '@/components/upload/upload-view';

export const metadata: Metadata = { title: 'Nouvelle analyse' };

export default function NewAnalysisPage() {
  return <UploadView />;
}
