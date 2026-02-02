import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// Load .env.local file
config({ path: '.env.local' });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
    // Note: directUrl is specified in schema.prisma instead
  },
});
