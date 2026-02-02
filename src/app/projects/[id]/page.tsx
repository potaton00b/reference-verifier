import { notFound } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import { getProject } from './actions';
import { ManuscriptList } from '@/components/manuscripts/manuscript-list';
import { ManuscriptForm } from '@/components/manuscripts/manuscript-form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { FileText, Calendar } from 'lucide-react';

export default async function ProjectPage({ params }: { params: { id: string } }) {
  const result = await getProject(params.id);

  if (!result.success || !result.project) {
    notFound();
  }

  const { project } = result;

  return (
    <div className="container mx-auto py-8 max-w-7xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">{project.name}</h1>
        {project.description && (
          <p className="mt-2 text-muted-foreground">{project.description}</p>
        )}
        <div className="mt-4 flex items-center gap-4 text-sm text-muted-foreground">
          <div className="flex items-center gap-1">
            <Calendar className="h-4 w-4" />
            Created {formatDistanceToNow(new Date(project.createdAt), { addSuffix: true })}
          </div>
          <div className="flex items-center gap-1">
            <FileText className="h-4 w-4" />
            {project.manuscripts.length} {project.manuscripts.length === 1 ? 'manuscript' : 'manuscripts'}
          </div>
        </div>
      </div>

      <Separator className="my-8" />

      <div className="space-y-8">
        <ManuscriptForm projectId={project.id} />

        <ManuscriptList manuscripts={project.manuscripts} />
      </div>
    </div>
  );
}
