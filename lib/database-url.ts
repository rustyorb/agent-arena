// Shared by the app and the Prisma CLI so both always open the same file.
// Relative paths resolve from the project root.
export const DATABASE_URL = process.env.DATABASE_URL || "file:./prisma/dev.db";
