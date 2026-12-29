// Hammerfall — hand-in program.
//
// The grader runs this file twice in a sandbox with the repository
// read-only and a writable /output; both runs must produce identical
// bytes. So: copy game/ and screenshots/ verbatim, write dossier.json
// with the kit library's buildDossier, and touch nothing else — no
// timestamps, no randomness, no network. Locally, MAKEFUN_OUTPUT_DIR
// stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, type DossierCaps } from "./vendor/makefun-game.ts";

const repoRoot = fileURLToPath(new URL(".", import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// This bounty's caps: source text in the dossier at most 160 KiB, at most
// 4 screenshots of 256 KiB each, game/ within 993 entries and 48 MiB,
// every path within 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function fail(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

function copyTree(from: string, to: string): void {
  if (!existsSync(from)) fail(`missing ${from}`);
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
}

// Outputs are collected by a different user than the one running this
// program, so everything under /output is left world-readable. The output
// folder itself is never chmodded: in the grader it is a mount point
// owned by root, and chmod on it fails with EPERM.
function makeReadable(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      chmodSync(path, 0o755);
      makeReadable(path);
    } else {
      chmodSync(path, 0o644);
    }
  }
}

function checkScreenshots(dir: string): string[] {
  const names = readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .sort();
  if (names.length < 3 || names.length > 4) {
    fail(`screenshots/ must hold 3 or 4 images, found ${names.length}`);
  }
  for (const name of names) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png)$/i.test(name)) {
      fail(`screenshot name is not a plain image name: ${name}`);
    }
    const size = statSync(join(dir, name)).size;
    if (size > 262144) fail(`screenshot ${name} is ${size} bytes, over the 256 KiB cap`);
  }
  return names;
}

function countFiles(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = countFiles(path);
      files += sub.files;
      bytes += sub.bytes;
    } else {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

mkdirSync(outputDir, { recursive: true });
copyTree(join(repoRoot, "game"), join(outputDir, "game"));
copyTree(join(repoRoot, "screenshots"), join(outputDir, "screenshots"));
if (!existsSync(join(outputDir, "game", "index.html"))) {
  fail("game/index.html is missing");
}
const shots = checkScreenshots(join(outputDir, "screenshots"));

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, "dossier.json"), dossier);
  makeReadable(outputDir);
  const game = countFiles(join(outputDir, "game"));
  console.log(
    `Hammerfall handed in: game/ (${game.files} files, ${game.bytes} bytes), `
      + `${shots.length} screenshots (${shots.join(", ")}), `
      + `dossier.json (${dossier.length} bytes).`,
  );
} catch (err) {
  if (err instanceof DossierError) {
    fail(`buildDossier refuses this entry: ${err.message}`);
  }
  throw err;
}
