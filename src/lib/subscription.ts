import { db } from '@/lib/db';
import { PlanTier } from '@prisma/client';

export async function getUserSubscription(userId: string) {
  const subscription = await db.subscription.findFirst({
    where: {
      userId,
      status: { in: ['ACTIVE', 'TRIALING'] },
    },
  });
  return subscription;
}

export async function checkIsPro(clerkUserId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { clerkUserId },
    include: {
      subscriptions: {
        where: {
          status: { in: ['ACTIVE', 'TRIALING'] },
        },
      },
    },
  });

  if (!user || user.subscriptions.length === 0) {
    return false;
  }

  const activeSubscription = user.subscriptions[0];
  return activeSubscription.planTier === 'PRO';
}

export async function getOrCreateSubscription(userId: string) {
  let subscription = await db.subscription.findFirst({
    where: { userId },
  });

  if (!subscription) {
    subscription = await db.subscription.create({
      data: {
        userId,
        planTier: 'FREE',
        status: 'ACTIVE',
      },
    });
  }

  return subscription;
}
