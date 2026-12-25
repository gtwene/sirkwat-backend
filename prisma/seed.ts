import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL!;
  const password = await bcrypt.hash(process.env.ADMIN_PASSWORD!, 10);
  await prisma.admin.upsert({ where: { email }, update: { password }, create: { email, password } });
  console.log(`Admin ready: ${email}`);
}

main().finally(() => prisma.$disconnect());
