import { db } from '@/lib/db';
import { checkIsPro } from '@/lib/subscription';

const LIMITS = {
  FREE: {
    manuscriptsPerMonth: 3,
    verificationsPerMonth: 10,
  },
  PRO: {
    manuscriptsPerMonth: Infinity,
    verificationsPerMonth: Infinity,
  },
};

export async function canCreateManuscript(clerkUserId: string): Promise<{ allowed: boolean; reason?: string }> {
  const isPro = await checkIsPro(clerkUserId);

  if (isPro) {
    return { allowed: true };
  }

  // Count manuscripts created this month
  const user = await db.user.findUnique({
    where: { clerkUserId },
    include: {
      projects: {
        include: {
          manuscripts: {
            where: {
              createdAt: {
                gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
              },
            },
          },
        },
      },
    },
  });

  const manuscriptCount = user?.projects.reduce((sum, p) => sum + p.manuscripts.length, 0) || 0;

  if (manuscriptCount >= LIMITS.FREE.manuscriptsPerMonth) {
    return {
      allowed: false,
      reason: `You've reached the FREE tier limit of ${LIMITS.FREE.manuscriptsPerMonth} manuscripts per month. Upgrade to PRO for unlimited manuscripts.`,
    };
  }

  return { allowed: true };
}

export async function canRunVerification(clerkUserId: string): Promise<{ allowed: boolean; reason?: string }> {
  const isPro = await checkIsPro(clerkUserId);

  if (isPro) {
    return { allowed: true };
  }

  // Count verification runs this month
  const user = await db.user.findUnique({
    where: { clerkUserId },
    include: {
      projects: {
        include: {
          verificationRuns: {
            where: {
              createdAt: {
                gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
              },
            },
          },
        },
      },
    },
  });

  const verificationCount = user?.projects.reduce((sum, p) => sum + p.verificationRuns.length, 0) || 0;

  if (verificationCount >= LIMITS.FREE.verificationsPerMonth) {
    return {
      allowed: false,
      reason: `You've reached the FREE tier limit of ${LIMITS.FREE.verificationsPerMonth} verifications per month. Upgrade to PRO for unlimited verifications.`,
    };
  }

  return { allowed: true };
}

export async function getUsageStats(clerkUserId: string) {
  const isPro = await checkIsPro(clerkUserId);

  const user = await db.user.findUnique({
    where: { clerkUserId },
    include: {
      projects: {
        include: {
          manuscripts: {
            where: {
              createdAt: {
                gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
              },
            },
          },
          verificationRuns: {
            where: {
              createdAt: {
                gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
              },
            },
          },
        },
      },
    },
  });

  const manuscriptCount = user?.projects.reduce((sum, p) => sum + p.manuscripts.length, 0) || 0;
  const verificationCount = user?.projects.reduce((sum, p) => sum + p.verificationRuns.length, 0) || 0;

  return {
    isPro,
    manuscripts: {
      used: manuscriptCount,
      limit: isPro ? 'Unlimited' : LIMITS.FREE.manuscriptsPerMonth,
    },
    verifications: {
      used: verificationCount,
      limit: isPro ? 'Unlimited' : LIMITS.FREE.verificationsPerMonth,
    },
  };
}
