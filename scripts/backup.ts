import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { createBackupZipBuffer } from "../src/lib/services/backup";
import { db } from "../src/lib/db";

async function main() {
  const backupsDir = path.resolve(process.cwd(), "backups");
  await fs.mkdir(backupsDir, { recursive: true });

  const { buffer, filename, manifest } = await createBackupZipBuffer(db);
  const outPath = path.join(backupsDir, filename);
  await fs.writeFile(outPath, buffer);

  const totalRows = Object.values(manifest.rowCounts).reduce(
    (sum, c) => sum + c,
    0,
  );
  console.log(`Backup written: ${outPath}`);
  console.log(
    `Exported ${Object.keys(manifest.rowCounts).length} tables (${totalRows} rows) at ${manifest.exportedAtDhaka}`,
  );
}

main()
  .catch((err) => {
    console.error("Backup failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
