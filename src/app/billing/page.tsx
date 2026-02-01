import { auth, currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { getUsageStats } from '@/lib/usage-limits';
import { ManageSubscriptionButton } from '@/components/manage-subscription-button';
import { CheckoutSuccessHandler } from '@/components/checkout-success-handler';
import { Suspense } from 'react';
import Link from 'next/link';

export default async function BillingPage() {
  const { userId } = await auth();

  if (!userId) {
    redirect('/sign-in');
  }

  const user = await currentUser();
  const dbUser = await db.user.findUnique({
    where: { clerkUserId: userId },
    include: {
      subscriptions: {
        where: {
          status: { in: ['ACTIVE', 'TRIALING'] },
        },
      },
    },
  });

  const subscription = dbUser?.subscriptions[0];
  const usageStats = await getUsageStats(userId);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-3xl font-bold mb-8">Billing & Subscription</h1>

        {/* Checkout Success Handler */}
        <Suspense fallback={null}>
          <CheckoutSuccessHandler />
        </Suspense>

        {/* Current Plan */}
        <Card className="mb-8">
          <CardHeader>
            <CardTitle>Current Plan</CardTitle>
            <CardDescription>Manage your subscription</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-muted-foreground">Plan</p>
                <p className="text-2xl font-bold">{subscription?.planTier || 'FREE'}</p>
              </div>
              {subscription?.planTier === 'PRO' && (
                <>
                  <div>
                    <p className="text-sm text-muted-foreground">Status</p>
                    <p className="text-lg capitalize">{subscription.status.toLowerCase()}</p>
                  </div>
                  {subscription.currentPeriodEnd && (
                    <div>
                      <p className="text-sm text-muted-foreground">
                        {subscription.cancelAtPeriodEnd ? 'Expires on' : 'Renews on'}
                      </p>
                      <p className="text-lg">
                        {new Date(subscription.currentPeriodEnd).toLocaleDateString()}
                      </p>
                    </div>
                  )}
                  <ManageSubscriptionButton />
                </>
              )}
              {subscription?.planTier === 'FREE' && (
                <Button asChild>
                  <Link href="/pricing">Upgrade to PRO</Link>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Usage Stats */}
        <Card>
          <CardHeader>
            <CardTitle>Usage This Month</CardTitle>
            <CardDescription>Track your monthly usage</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm font-medium">Manuscripts</span>
                  <span className="text-sm text-muted-foreground">
                    {usageStats.manuscripts.used} / {usageStats.manuscripts.limit}
                  </span>
                </div>
                {!usageStats.isPro && (
                  <div className="w-full bg-secondary h-2 rounded-full">
                    <div
                      className="bg-primary h-2 rounded-full"
                      style={{
                        width: `${(usageStats.manuscripts.used / (usageStats.manuscripts.limit as number)) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm font-medium">Verification Runs</span>
                  <span className="text-sm text-muted-foreground">
                    {usageStats.verifications.used} / {usageStats.verifications.limit}
                  </span>
                </div>
                {!usageStats.isPro && (
                  <div className="w-full bg-secondary h-2 rounded-full">
                    <div
                      className="bg-primary h-2 rounded-full"
                      style={{
                        width: `${(usageStats.verifications.used / (usageStats.verifications.limit as number)) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
