import { auth, currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { createProject, getProjects } from './actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getUsageStats } from '@/lib/usage-limits';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertCircle } from 'lucide-react';
import Link from 'next/link';

// Force dynamic rendering
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const { userId } = await auth();

  if (!userId) {
    redirect('/sign-in');
  }

  const user = await currentUser();
  const projectsResult = await getProjects();
  const usageStats = await getUsageStats(userId);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <h1 className="text-3xl font-bold text-foreground">
          Welcome, {user?.firstName || 'User'}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Dashboard for Reference Verifier
        </p>

        {/* Usage Alert for FREE users near limits */}
        {!usageStats.isPro && (
          (usageStats.manuscripts.used >= (usageStats.manuscripts.limit as number) ||
           usageStats.verifications.used >= (usageStats.verifications.limit as number)) ? (
            <Alert className="mt-6 border-destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Usage Limit Reached</AlertTitle>
              <AlertDescription>
                You've reached your monthly limit.
                <Link href="/pricing" className="underline ml-1">
                  Upgrade to PRO
                </Link> for unlimited access.
              </AlertDescription>
            </Alert>
          ) : (
            usageStats.manuscripts.used >= (usageStats.manuscripts.limit as number) * 0.8 ||
            usageStats.verifications.used >= (usageStats.verifications.limit as number) * 0.8
          ) ? (
            <Alert className="mt-6">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Approaching Usage Limit</AlertTitle>
              <AlertDescription>
                You're using {usageStats.manuscripts.used}/{usageStats.manuscripts.limit} manuscripts and {usageStats.verifications.used}/{usageStats.verifications.limit} verifications this month.
                <Link href="/pricing" className="underline ml-1">
                  Upgrade to PRO
                </Link> for unlimited access.
              </AlertDescription>
            </Alert>
          ) : null
        )}

        {/* Create New Project Form */}
        <Card className="mt-8">
          <CardHeader>
            <CardTitle>Create New Project</CardTitle>
            <CardDescription>
              Start a new project to verify manuscript citations
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createProject} className="space-y-4">
              <div>
                <label htmlFor="name" className="block text-sm font-medium mb-2">
                  Project Name *
                </label>
                <Input
                  id="name"
                  name="name"
                  type="text"
                  placeholder="My Research Paper"
                  required
                />
              </div>
              <div>
                <label htmlFor="description" className="block text-sm font-medium mb-2">
                  Description (optional)
                </label>
                <Textarea
                  id="description"
                  name="description"
                  placeholder="Brief description of your project..."
                  rows={3}
                />
              </div>
              <Button type="submit">Create Project</Button>
            </form>
          </CardContent>
        </Card>

        {/* Projects List */}
        <div className="mt-8">
          <h2 className="text-2xl font-semibold mb-4">Your Projects</h2>
          {projectsResult.success && projectsResult.projects && projectsResult.projects.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {projectsResult.projects.map((project) => (
                <Link key={project.id} href={`/projects/${project.id}`}>
                  <Card className="cursor-pointer transition-all hover:shadow-lg hover:border-primary">
                    <CardHeader>
                      <CardTitle>{project.name}</CardTitle>
                      {project.description && (
                        <CardDescription>{project.description}</CardDescription>
                      )}
                    </CardHeader>
                    <CardContent>
                      <div className="text-sm text-muted-foreground space-y-1">
                        <p>Manuscripts: {project._count.manuscripts}</p>
                        <p>
                          Created: {new Date(project.createdAt).toLocaleDateString()}
                        </p>
                        <p className="text-xs font-mono opacity-50">ID: {project.id.slice(0, 8)}</p>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="py-8">
                <p className="text-center text-muted-foreground">
                  No projects yet. Create your first project above!
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
