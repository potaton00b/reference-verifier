import { auth, currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { createProject, getProjects } from './actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default async function DashboardPage() {
  const { userId } = await auth();

  if (!userId) {
    redirect('/sign-in');
  }

  const user = await currentUser();
  const projectsResult = await getProjects();

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <h1 className="text-3xl font-bold text-foreground">
          Welcome, {user?.firstName || 'User'}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Dashboard for Reference Verifier
        </p>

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
                <Card key={project.id}>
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
                    </div>
                  </CardContent>
                </Card>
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
