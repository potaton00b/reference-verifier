import { auth } from '@clerk/nextjs/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CheckIcon } from 'lucide-react';
import { checkIsPro } from '@/lib/subscription';
import { UpgradeButton } from '@/components/upgrade-button';
import Link from 'next/link';

export default async function PricingPage() {
  const { userId } = await auth();
  const isPro = userId ? await checkIsPro(userId) : false;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-16">
        <div className="text-center mb-16">
          <h1 className="text-4xl font-bold mb-4">Simple, Transparent Pricing</h1>
          <p className="text-xl text-muted-foreground">
            Choose the plan that works for you
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-8 max-w-4xl mx-auto">
          {/* FREE Plan */}
          <Card className="relative">
            <CardHeader>
              <CardTitle className="text-2xl">FREE</CardTitle>
              <CardDescription>Perfect for trying out the service</CardDescription>
              <div className="mt-4">
                <span className="text-4xl font-bold">$0</span>
                <span className="text-muted-foreground">/month</span>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3 mb-6">
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span>3 manuscripts per month</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span>10 verification runs per month</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span>Basic citation verification</span>
                </li>
              </ul>
              <Button className="w-full" variant="outline" disabled>
                Current Plan
              </Button>
            </CardContent>
          </Card>

          {/* PRO Plan */}
          <Card className="relative border-primary shadow-lg">
            <div className="absolute top-0 right-0 bg-primary text-primary-foreground px-3 py-1 text-sm font-semibold rounded-bl-lg rounded-tr-lg">
              RECOMMENDED
            </div>
            <CardHeader>
              <CardTitle className="text-2xl">PRO</CardTitle>
              <CardDescription>For serious researchers</CardDescription>
              <div className="mt-4">
                <span className="text-4xl font-bold">$29</span>
                <span className="text-muted-foreground">/month</span>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3 mb-6">
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span className="font-semibold">Unlimited manuscripts</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span className="font-semibold">Unlimited verification runs</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span>Priority processing</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckIcon className="h-5 w-5 text-green-600 mt-0.5" />
                  <span>Advanced analytics</span>
                </li>
              </ul>
              {userId ? (
                <UpgradeButton isPro={isPro} />
              ) : (
                <Button className="w-full" asChild>
                  <Link href="/sign-up">Get Started</Link>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
