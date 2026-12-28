import { existsSync } from "node:fs";

// The only folders agent personas may read, from ARENA_FOLDERS in .env:
//   ARENA_FOLDERS="Vault=D:\Notes;Papers=C:\Users\me\papers"
// Personas pick one by name. The app answers to anyone on the network, so a
// path typed into the page must never decide what gets read.
export function readableFolders(): Record<string, string> {
  const folders: Record<string, string> = {};
  for (const entry of (process.env.ARENA_FOLDERS ?? "").split(";")) {
    const at = entry.indexOf("=");
    const name = entry.slice(0, at).trim();
    const path = entry.slice(at + 1).trim();
    if (at > 0 && name && existsSync(path)) folders[name] = path;
  }
  return folders;
}
