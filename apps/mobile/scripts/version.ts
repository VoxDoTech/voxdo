import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

// package.json is the single source of truth: the web build embeds it via
// vite `define` and the Android versionName/versionCode are derived from it.
export function bumpVersion(): { version: string; code: number } {
  const pkgPath = join(root, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
    version: string;
  };
  const parts = pkg.version.split(".").map((part) => Number(part) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] = (parts[2] ?? 0) + 1;
  const version = parts.slice(0, 3).join(".");
  pkg.version = version;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  const [major = 0, minor = 0, patch = 0] = parts;
  const code = major * 100000 + minor * 1000 + patch;
  console.log(`Version bumped: ${version} (versionCode ${code})`);
  return { version, code };
}

export function currentVersion(): string {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    version: string;
  };
  return pkg.version;
}
