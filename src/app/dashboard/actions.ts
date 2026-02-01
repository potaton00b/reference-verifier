'use server';

import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/user-sync';
import { revalidatePath } from 'next/cache';

export async function createProject(formData: FormData) {
  try {
    const user = await getCurrentUser();
    const name = formData.get('name') as string;
    const description = formData.get('description') as string | null;

    if (!name || name.trim().length === 0) {
      throw new Error('Project name is required');
    }

    await db.project.create({
      data: {
        userId: user.id,
        name: name.trim(),
        description: description?.trim() || null,
      },
    });

    revalidatePath('/dashboard');
  } catch (error) {
    console.error('Error creating project:', error);
    throw error;
  }
}

export async function getProjects() {
  try {
    const user = await getCurrentUser();

    const projects = await db.project.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { manuscripts: true } },
      },
    });

    return {
      success: true,
      projects: projects.map(p => ({
        ...p,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('Error fetching projects:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to fetch projects',
    };
  }
}
