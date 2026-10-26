import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const demo = await prisma.traderProfile.upsert({
    where: {
      platform_handle: { platform: 'demo', handle: 'demo_only_profile' },
    },
    update: {
      displayName: 'DEMO ONLY — no live provider data',
      isDemo: true,
    },
    create: {
      platform: 'demo',
      handle: 'demo_only_profile',
      displayName: 'DEMO ONLY — no live provider data',
      isDemo: true,
    },
  });
  console.info(
    `Seeded explicitly labeled demo profile ${demo.id}; no market records were created.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('Demo seed failed.', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
