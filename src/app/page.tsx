import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { auth } from '@clerk/nextjs/server';

export default async function Home() {
  const { userId } = await auth();

  return (
    <main className="mx-auto max-w-5xl px-4 py-24">
      <div className="text-center">
        <h1 className="text-5xl font-bold tracking-tight text-foreground">
          Reference Verifier
        </h1>
        <p className="mt-6 text-xl text-muted-foreground">
          Validate your manuscript citations against source references with AI-powered precision.
        </p>

        <div className="mt-8">
          <Link href="/pricing">
            <Button variant="link" size="lg">
              View Pricing →
            </Button>
          </Link>
        </div>

        <div className="mt-6 flex justify-center gap-4">
          {userId ? (
            <Link href="/dashboard">
              <Button size="lg">Go to Dashboard</Button>
            </Link>
          ) : (
            <>
              <Link href="/sign-up">
                <Button size="lg">Get Started</Button>
              </Link>
              <Link href="/sign-in">
                <Button size="lg" variant="outline">Sign In</Button>
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
