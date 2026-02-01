'use server';

import { stripe } from '@/lib/stripe';
import { db } from '@/lib/db';
import { auth } from '@clerk/nextjs/server';
import type Stripe from 'stripe';

export async function handleCheckoutSuccess(sessionId: string) {
  try {
    const { userId } = await auth();

    if (!userId) {
      return { success: false, error: 'Unauthorized' };
    }

    // Get the checkout session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.mode !== 'subscription' || !session.subscription) {
      return { success: false, error: 'Invalid session' };
    }

    const subscriptionId = typeof session.subscription === 'string'
      ? session.subscription
      : session.subscription.id;

    const customerEmail = session.customer_email || session.customer_details?.email;
    const customerId = session.customer as string;

    // Find user by Clerk ID or email
    const user = await db.user.findFirst({
      where: {
        OR: [
          { clerkUserId: userId },
          { email: customerEmail! },
        ],
      },
    });

    if (!user) {
      return { success: false, error: 'User not found' };
    }

    // Update or create subscription in database
    // We'll set basic info now and let the webhook fill in period details
    const existingSubscription = await db.subscription.findFirst({
      where: { userId: user.id },
    });

    if (existingSubscription) {
      // Update existing subscription to PRO
      await db.subscription.update({
        where: { id: existingSubscription.id },
        data: {
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          planTier: 'PRO',
          status: 'ACTIVE',
        },
      });
    } else {
      // Create new PRO subscription
      await db.subscription.create({
        data: {
          userId: user.id,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          planTier: 'PRO',
          status: 'ACTIVE',
        },
      });
    }

    return { success: true };
  } catch (error) {
    console.error('Error handling checkout success:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process checkout'
    };
  }
}
