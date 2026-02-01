import { auth, currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';

export default async function DashboardPage() {
  const { userId } = await auth();

  if (!userId) {
    redirect('/sign-in');
  }

  const user = await currentUser();

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <h1 className="text-3xl font-bold text-foreground">
          Welcome, {user?.firstName || 'User'}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Dashboard for Reference Verifier
        </p>
        <div className="mt-8 rounded-lg border border-border bg-card p-6">
          <p className="text-card-foreground">
            Dashboard content will appear here.
          </p>
        </div>
      </div>
    </div>
  );
}
