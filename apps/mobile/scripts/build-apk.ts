import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const isWindows = process.platform === "win32";

// Bump the patch version on every build so each APK is distinguishable.
// package.json is the single source of truth: the web build embeds it via
// vite `define` and the Android versionName/versionCode are derived here.
function bumpVersion(): { version: string; code: number } {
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

function applyAndroidVersion(version: string, code: number) {
  const gradlePath = join(root, "android", "app", "build.gradle");
  if (!existsSync(gradlePath)) return;
  let gradle = readFileSync(gradlePath, "utf8");
  gradle = gradle.replace(/versionCode \d+/, `versionCode ${code}`);
  gradle = gradle.replace(/versionName "[^"]*"/, `versionName "${version}"`);
  writeFileSync(gradlePath, gradle);
}

const skipBump = process.argv.includes("--no-bump");
if (!skipBump) {
  const { version, code } = bumpVersion();
  applyAndroidVersion(version, code);
}

async function run(cmd: string[], cwd = root, env?: Record<string, string>) {
  console.log(`\n> ${cmd.join(" ")}`);
  const proc = Bun.spawn(cmd, {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
    env: env ? { ...process.env, ...env } : process.env,
  });
  if ((await proc.exited) !== 0) {
    console.error(`Command failed: ${cmd.join(" ")}`);
    process.exit(1);
  }
}

await run(["bun", "run", "build"]);
await run(["bun", "x", "cap", "sync", "android"]);
// Gradle 8.x doesn't support very new JDKs (e.g. Java 25+). Prefer a
// JDK 17-21 if one is lying around in the usual spots.
function findJdk(): string | undefined {
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  const candidates = [
    process.env.VOXDO_JAVA_HOME,
    join(home, ".jdks", "jbr-21.0.11"),
    join(home, ".jdks", "jbr-17"),
    ...(isWindows
      ? ["C:\\Program Files\\Android\\Android Studio\\jbr"]
      : ["/opt/android-studio/jbr"]),
  ].filter((c): c is string => Boolean(c));
  for (const dir of candidates) {
    const java = join(dir, "bin", isWindows ? "java.exe" : "java");
    if (existsSync(java)) return dir;
  }
  return undefined;
}

function findAndroidSdk(): string | undefined {
  if (process.env.ANDROID_HOME) return undefined; // already set, nothing to do
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  const candidates = isWindows
    ? [
        join(
          process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"),
          "Android",
          "Sdk",
        ),
      ]
    : [join(home, "Android", "Sdk"), join(home, "Library", "Android", "sdk")];
  for (const dir of candidates) {
    if (existsSync(join(dir, "platforms"))) return dir;
  }
  return undefined;
}

const androidDir = join(root, "android");
const jdk = findJdk();
const sdk = findAndroidSdk();
const gradleEnv: Record<string, string> = {};
if (jdk) {
  gradleEnv.JAVA_HOME = jdk;
  console.log(`Using JAVA_HOME: ${jdk}`);
}
if (sdk) {
  gradleEnv.ANDROID_HOME = sdk;
  console.log(`Using ANDROID_HOME: ${sdk}`);
}
if (isWindows) {
  await run(
    ["cmd", "/c", "gradlew.bat", "assembleRelease"],
    androidDir,
    gradleEnv,
  );
} else {
  await run(
    [join(androidDir, "gradlew"), "assembleRelease"],
    androidDir,
    gradleEnv,
  );
}

const src = join(root, "android/app/build/outputs/apk/release/app-release.apk");
if (!existsSync(src)) {
  console.error(`APK not found at ${src}`);
  process.exit(1);
}
const outDir = join(root, "apk");
mkdirSync(outDir, { recursive: true });
const current = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as { version: string };
const dest = join(outDir, `voxdo-${current.version}.apk`);
copyFileSync(src, dest);
copyFileSync(src, join(outDir, "voxdo-release.apk"));
console.log(`\nAPK ready: ${dest}`);
