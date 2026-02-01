import { db } from '@/lib/db';
import { currentUser } from '@clerk/nextjs/server';
import { getOrCreateSubscription } from '@/lib/subscription';

export async function syncUser() {
  const clerkUser = await currentUser();

  if (!clerkUser) {
    throw new Error('No authenticated user found');
  }

  const email = clerkUser.emailAddresses[0]?.emailAddress;

  if (!email) {
    throw new Error('User has no email address');
  }

  const user = await db.user.upsert({
    where: { clerkUserId: clerkUser.id },
    create: {
      clerkUserId: clerkUser.id,
      email,
      firstName: clerkUser.firstName,
      lastName: clerkUser.lastName,
      imageUrl: clerkUser.imageUrl,
    },
    update: {
      email,
      firstName: clerkUser.firstName,
      lastName: clerkUser.lastName,
      imageUrl: clerkUser.imageUrl,
    },
  });

  // Ensure user has a subscription (defaults to FREE)
  await getOrCreateSubscription(user.id);

  return user;
}

export async function getCurrentUser() {
  return await syncUser();
}
