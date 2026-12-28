import "dotenv/config";
import { defineConfig } from "prisma/config";
import { DATABASE_URL } from "./lib/database-url";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: DATABASE_URL },
});
