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
            // Update or create subscription in database
            await db.subscription.upsert({
              where: {
                stripeSubscriptionId: subscription.id,
              },
              create: {
                userId: user.id,
                stripeCustomerId: subscription.customer as string,
                stripeSubscriptionId: subscription.id,
                planTier: 'PRO',
                status: 'ACTIVE',
                currentPeriodStart: new Date((subscription as any).current_period_start * 1000),
                currentPeriodEnd: new Date((subscription as any).current_period_end * 1000),
              },
              update: {
                stripeCustomerId: subscription.customer as string,
                planTier: 'PRO',
                status: 'ACTIVE',
                currentPeriodStart: new Date((subscription as any).current_period_start * 1000),
                currentPeriodEnd: new Date((subscription as any).current_period_end * 1000),
              },
            });
          }
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;

        await db.subscription.update({
          where: {
            stripeSubscriptionId: subscription.id,
          },
          data: {
            status: subscription.status === 'active' ? 'ACTIVE' :
                    subscription.status === 'canceled' ? 'CANCELED' :
                    subscription.status === 'past_due' ? 'PAST_DUE' :
                    subscription.status === 'unpaid' ? 'UNPAID' :
                    subscription.status === 'trialing' ? 'TRIALING' : 'ACTIVE',
            currentPeriodStart: new Date((subscription as any).current_period_start * 1000),
            currentPeriodEnd: new Date((subscription as any).current_period_end * 1000),
            cancelAtPeriodEnd: (subscription as any).cancel_at_period_end,
          },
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
