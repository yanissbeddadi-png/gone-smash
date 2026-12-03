import type { Metadata } from 'next';
import { ConfigureView } from '@/components/upload/configure-view';

export const metadata: Metadata = { title: 'Configuration' };

export default function ConfigurePage() {
  return <ConfigureView />;
}
