import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Shared by the browser server and both desktop launchers. A portable or
// explicitly selected profile never goes through this function.
export function defaultProfile(home) {
  const old = path.join(home, 'KG Reader'), current = path.join(home, 'Omnivoir');
  const stat = name => fs.lstatSync(name, { throwIfNoEntry: false });
  if (stat(current)) return current;
  const source = stat(old);
  if (!source) return current;
  if (!source.isDirectory()) throw Error('Check the KG Reader profile location before upgrading.');

  // Copy the backup first. A crash cannot leave a partially copied live
  // profile. The final same-volume rename also preserves the sync identity.
  const backup = fs.mkdtempSync(path.join(home, 'KG Reader.backup-'));
  try {
    fs.cpSync(old, path.join(backup, 'data'), {
      recursive: true, force: false, errorOnExist: true, preserveTimestamps: true,
      verbatimSymlinks: true
    });
    if (!stat(current)) fs.renameSync(old, current);
  } catch (error) {
    // Another launcher may have completed the migration concurrently.
    if (!stat(current) || stat(old)) throw error;
  }
  return current;
}

// Older Node versions lack import.meta.main. macOS can launch through
// /var while the actual module URL starts with /private/var.
if (import.meta.main ?? (process.argv[1] && fs.existsSync(process.argv[1]) &&
    import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href)) {
  defaultProfile(process.argv[2]);
}
