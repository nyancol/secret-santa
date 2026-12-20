import Database from "better-sqlite3";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

/**
 * App-consistent online SQLite snapshot for the zerobyte pre-backup webhook.
 *
 * Uses better-sqlite3's online backup API (sqlite3_backup_* under the hood):
 * the copy is taken from the live, WAL-mode database while the app keeps
 * serving traffic — the source only ever holds a read lock per page batch.
 * The result is a single self-contained file with no -wal/-shm sidecars, so
 * the volume-level snapshot zerobyte takes afterwards is app-consistent by
 * construction (no WAL replay needed on restore).
 *
 * Safety sequence — every failure path below removes the temp file, and the
 * previous good snapshot is never touched until the new one has passed
 * integrity_check:
 *   1. online copy into <dir>/.app-backup.tmp-<pid> (same directory as the
 *      live db → same filesystem → the final rename is atomic)
 *   2. fsync the temp file
 *   3. PRAGMA integrity_check on the temp file, opened readonly — a failed
 *      check aborts BEFORE the swap, so the previous snapshot survives
 *   4. atomic rename(2) onto <dir>/app-backup.db + best-effort dir fsync
 */

export const SNAPSHOT_FILENAME = "app-backup.db";
export const SNAPSHOT_TEMP_PREFIX = ".app-backup.tmp-";
/** Wall-clock guard for the copy. The db is small; 30s is already generous. */
export const SNAPSHOT_TIMEOUT_MS = 30_000;

export class SnapshotError extends Error {}

export interface BackupSnapshotResult {
  /** Absolute path of the finished snapshot (the swapped-in final file). */
  file: string;
  /** Size of the finished snapshot in bytes. */
  bytes: number;
  /** Wall-clock duration of the whole snapshot sequence (ms). */
  durationMs: number;
}

export interface BackupSnapshotOptions {
  /** Directory holding both the temp file and the final snapshot. Must be
   * the live database's directory so the rename stays within one filesystem. */
  dir: string;
  /** Timeout override (tests). Defaults to SNAPSHOT_TIMEOUT_MS. */
  timeoutMs?: number;
}

function tempPath(dir: string): string {
  return path.join(dir, `${SNAPSHOT_TEMP_PREFIX}${process.pid}`);
}

/**
 * Best-effort removal of a temp file trio (main + -wal/-shm sidecars), or a
 * stale directory sitting at that path. Never masks the original failure.
 */
async function removeTemp(temp: string): Promise<void> {
  for (const p of [temp, `${temp}-wal`, `${temp}-shm`]) {
    try {
      await fsp.rm(p, { force: true, recursive: true });
    } catch {
      // best-effort
    }
  }
}

/**
 * A readonly open of a WAL-flagged database makes SQLite create empty
 * -wal/-shm sidecars (a readonly connection cannot write frames, so they
 * stay zero-byte; better-sqlite3's readonly close never removes them).
 * Remove them so the snapshot remains a single self-contained file and no
 * temp-named leftovers survive the rename.
 */
async function removeSidecars(temp: string): Promise<void> {
  for (const p of [`${temp}-wal`, `${temp}-shm`]) {
    try {
      await fsp.rm(p, { force: true });
    } catch {
      // best-effort
    }
  }
}

/** Best-effort directory fsync so the rename itself is durable too. */
async function syncDirectory(dir: string): Promise<void> {
  try {
    const dfd = await fsp.open(dir, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
    try {
      await dfd.sync();
    } finally {
      await dfd.close();
    }
  } catch {
    // Cosmetic durability nicety: unsupported platforms/filesystems ignore.
  }
}

/**
 * Open a finished snapshot file readonly and run PRAGMA integrity_check.
 * Throws SnapshotError unless the file is a readable sqlite database whose
 * check reports "ok" for every row.
 */
export async function assertSnapshotIntegrity(file: string): Promise<void> {
  let snap: Database.Database;
  try {
    // Bounded busy-wait (better-sqlite3's default is 5s): the file was just
    // written by this process and is never contended — a wait would only
    // mask an environment problem. Synchronous by nature: the caller's
    // webhook timeout remains the outer bound (fail closed).
    snap = new Database(file, { readonly: true, fileMustExist: true, timeout: 1_000 });
  } catch (err) {
    throw new SnapshotError(
      `snapshot is not a readable sqlite database: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  let rows: Array<{ integrity_check: string }>;
  try {
    rows = snap.prepare("PRAGMA integrity_check").all() as Array<{ integrity_check: string }>;
  } catch (err) {
    throw new SnapshotError(
      `snapshot integrity_check could not run: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    snap.close();
  }
  const bad = rows.filter((r) => r.integrity_check !== "ok");
  if (rows.length === 0 || bad.length > 0) {
    throw new SnapshotError(
      `snapshot failed integrity_check (${bad.length} of ${rows.length} rows not "ok")`,
    );
  }
}

/**
 * Create an app-consistent snapshot of the live database and swap it into
 * place atomically. Throws on any failure (temp file already cleaned up).
 */
export async function createBackupSnapshot(
  sqlite: Database.Database,
  opts: BackupSnapshotOptions,
): Promise<BackupSnapshotResult> {
  const started = Date.now();
  const timeoutMs = opts.timeoutMs ?? SNAPSHOT_TIMEOUT_MS;
  const dir = opts.dir;
  const temp = tempPath(dir);
  const finalPath = path.join(dir, SNAPSHOT_FILENAME);

  // Sweep temp files left by a previous crashed run. The app is the single
  // writer to its data volume, so nothing legitimate owns these names —
  // same-process concurrency is excluded by the route's 409 in-flight guard
  // (src/backup/routes.ts); only a crashed run can leave these behind.
  // Best-effort: a readdir failure is not fatal — the copy below surfaces
  // real IO errors.
  try {
    for (const entry of await fsp.readdir(dir)) {
      if (entry.startsWith(SNAPSHOT_TEMP_PREFIX)) {
        await removeTemp(path.join(dir, entry));
      }
    }
  } catch {
    // ignore
  }

  let backupPromise: Promise<Database.BackupMetadata> | null = null;
  try {
    // Online backup: consistent point-in-time copy while the app keeps
    // serving. The progress callback doubles as the timeout guard — throwing
    // from it aborts the copy (better-sqlite3 then closes the destination;
    // a fresh destination file is removed by the library itself). Returning
    // undefined keeps the library's default pacing (100 pages per tick);
    // a numeric 0 would mean "copy zero pages per tick" — an infinite loop.
    // (Verified against better-sqlite3@13.2.0 lib/methods/backup.js: a
    // non-number return leaves the current rate untouched.)
    const startedAt = Date.now();
    let timer: NodeJS.Timeout | undefined;
    backupPromise = sqlite.backup(temp, {
      progress: ((info: Database.BackupMetadata) => {
        if (Date.now() - startedAt > timeoutMs) {
          throw new SnapshotError(`snapshot copy exceeded ${timeoutMs}ms`);
        }
        return undefined as unknown as number; // keep default pacing
      }) as (info: Database.BackupMetadata) => number,
    });
    // Mark the copy's rejection handled up front: the timeout race (or any
    // future early-return path) must never turn an aborted copy into an
    // unhandled rejection. The catch block still awaits settlement before
    // unlinking the temp file.
    backupPromise.catch(() => {});
    try {
      await Promise.race([
        backupPromise,
        // Wall-clock guard: also fires when the copy stalls inside a single
        // synchronous tick (the progress callback would never run then).
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new SnapshotError(`snapshot copy exceeded ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }

    // Durability before the swap: flush the temp file to stable storage.
    // ("r+": FlushFileBuffers on Windows needs a writable handle.)
    const fd = await fsp.open(temp, "r+");
    try {
      await fd.sync();
    } finally {
      await fd.close();
    }

    // Verify the copy BEFORE it replaces the previous good snapshot: a bad
    // temp is cleaned up below and the previous snapshot stays intact.
    await assertSnapshotIntegrity(temp);
    await removeSidecars(temp); // drop the empty sidecars the check created

    // Atomic swap: rename(2) within the same directory.
    await fsp.rename(temp, finalPath);
    await syncDirectory(dir);

    const bytes = (await fsp.stat(finalPath)).size;
    return { file: finalPath, bytes, durationMs: Date.now() - started };
  } catch (err) {
    // The timeout race can reject before the aborted copy itself has settled
    // (the progress guard throws at its next tick). Await the copy's
    // settlement before unlinking its destination — better-sqlite3 always
    // settles its backup promise (progress-throw → reject), so this cannot
    // hang, and it keeps the caller's in-flight window honest (a concurrent
    // snapshot must not race the aborted copy on the same sqlite handle).
    if (backupPromise) {
      await backupPromise.then(
        () => {},
        () => {},
      );
    }
    await removeTemp(temp);
    throw err;
  }
}
