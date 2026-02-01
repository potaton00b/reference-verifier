import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { stripe } from '@/lib/stripe';
import { db } from '@/lib/db';
import Stripe from 'stripe';

export async function POST(req: NextRequest) {
  const body = await req.text();
  const signature = (await headers()).get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'No signature' }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err);
    return NextResponse.json(
      { error: 'Webhook signature verification failed' },
      { status: 400 }
    );
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;

        if (session.mode === 'subscription' && session.subscription) {
          const customerEmail = session.customer_email || session.customer_details?.email;

          // Find user by email
          const user = await db.user.findUnique({
            where: { email: customerEmail! },
          });

          if (!user) {
            throw new Error(`User not found for email: ${customerEmail}`);
          }

          // Expand subscription to get full object
          const sessionWithSubscription = await stripe.checkout.sessions.retrieve(
            session.id,
            { expand: ['subscription'] }
          );

          const subscription = sessionWithSubscription.subscription as Stripe.Subscription;

          if (subscription && typeof subscription !== 'string') {
            // Extract period dates from items.data[0]
            const rawData = subscription as any;
            const firstItem = rawData.items?.data?.[0];
            const periodStart = firstItem?.current_period_start;
            const periodEnd = firstItem?.current_period_end;

            console.log('Checkout - Period start:', periodStart, 'Period end:', periodEnd);

            const subscriptionData: any = {
              userId: user.id,
              stripeCustomerId: subscription.customer as string,
              stripeSubscriptionId: subscription.id,
              planTier: 'PRO',
              status: 'ACTIVE',
            };

            // Only add dates if they exist and are valid
            if (periodStart && typeof periodStart === 'number') {
              subscriptionData.currentPeriodStart = new Date(periodStart * 1000);
            }
            if (periodEnd && typeof periodEnd === 'number') {
              subscriptionData.currentPeriodEnd = new Date(periodEnd * 1000);
            }

            // Update or create subscription in database
            await db.subscription.upsert({
              where: {
                stripeSubscriptionId: subscription.id,
              },
              create: subscriptionData,
              update: {
                ...subscriptionData,
                userId: undefined, // Don't update userId on update
              },
            });
          }
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;

        // Extract period dates from items.data[0]
        const rawData = subscription as any;
        const firstItem = rawData.items?.data?.[0];
        const periodStart = firstItem?.current_period_start;
        const periodEnd = firstItem?.current_period_end;

        console.log('Subscription updated - Period start:', periodStart, 'Period end:', periodEnd);

        const updateData: any = {
          status: subscription.status === 'active' ? 'ACTIVE' :
                  subscription.status === 'canceled' ? 'CANCELED' :
                  subscription.status === 'past_due' ? 'PAST_DUE' :
                  subscription.status === 'unpaid' ? 'UNPAID' :
                  subscription.status === 'trialing' ? 'TRIALING' : 'ACTIVE',
          cancelAtPeriodEnd: rawData.cancel_at_period_end || false,
        };

        // Only update dates if they exist
        if (periodStart && typeof periodStart === 'number') {
          updateData.currentPeriodStart = new Date(periodStart * 1000);
        }
        if (periodEnd && typeof periodEnd === 'number') {
          updateData.currentPeriodEnd = new Date(periodEnd * 1000);
        }

        await db.subscription.update({
          where: {
            stripeSubscriptionId: subscription.id,
          },
          data: updateData,
        });
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;

        await db.subscription.update({
          where: {
            stripeSubscriptionId: subscription.id,
          },
          data: {
            status: 'CANCELED',
            planTier: 'FREE',
          },
        });
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Error processing webhook:', error);
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    );
  }
}
