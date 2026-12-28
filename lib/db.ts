import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client";
import { DATABASE_URL } from "./database-url";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createClient() {
  const adapter = new PrismaBetterSqlite3(
    { url: DATABASE_URL },
    // Prisma 5 stored dates as epoch milliseconds. The adapter defaults to ISO
    // text, which would sort wrongly against rows from existing databases.
    { timestampFormat: "unixepoch-ms" }
  );
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
