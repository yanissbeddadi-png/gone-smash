import { ProjectShell } from '@/components/projects/project-shell';

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectShell id={decodeURIComponent(id)}>{children}</ProjectShell>;
}
