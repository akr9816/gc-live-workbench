/**
 * Pre-release verification gate for GC Live Catalysis Workbench.
 *
 * Checks:
 *   1. Version consistency across src/sw.js, src/index.html, src/js/app.js, and CHANGELOG.md
 *   2. Public-repo sanitization scan (no secrets, local paths, personal emails, or project codes)
 *   3. Node.js unit test suite (tests/*.test.js)
 *
 * Usage:
 *   node scripts/check_release.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function fail(message) {
  console.error(`[FAIL] ${message}`);
  process.exitCode = 1;
}

function readUtf8(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

function checkVersionConsistency() {
  const swText = readUtf8("src/sw.js");
  const htmlText = readUtf8("src/index.html");
  const appText = readUtf8("src/js/app.js");
  const changelogText = readUtf8("CHANGELOG.md");

  const swMatch = swText.match(/CACHE_NAME\s*=\s*["']gc-live-pwa-v(\d+\.\d+\.\d+)["']/);
  const htmlMatch = htmlText.match(/id=["']app-version-badge["'][^>]*>v(\d+\.\d+\.\d+)</);
  const appMatch = appText.match(/APP_VERSION\s*=\s*["']v(\d+\.\d+\.\d+)["']/);
  const changelogMatch = changelogText.match(/^## \[(\d+\.\d+\.\d+)\]\s*-\s*\d{4}-\d{2}-\d{2}/m);

  const versions = {
    "src/sw.js": swMatch ? swMatch[1] : null,
    "src/index.html": htmlMatch ? htmlMatch[1] : null,
    "src/js/app.js": appMatch ? appMatch[1] : null,
    "CHANGELOG.md": changelogMatch ? changelogMatch[1] : null,
  };

  const missing = Object.entries(versions)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length > 0) {
    fail(`Unable to parse version from: ${missing.join(", ")}`);
    return null;
  }

  const unique = new Set(Object.values(versions));
  if (unique.size !== 1) {
    const detail = Object.entries(versions)
      .map(([k, v]) => `${k}=v${v}`)
      .join(", ");
    fail(`Version mismatch detected: ${detail}`);
    return null;
  }

  const version = [...unique][0];
  console.log(`[PASS] Version consistency verified across 4 files: v${version}`);
  return version;
}

function walkFiles(dir, result = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(repoRoot, fullPath).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      if (
        entry.name === ".git" ||
        entry.name === "node_modules" ||
        relPath === "src/vendor" ||
        relPath === "tests/tmp_out"
      ) {
        continue;
      }
      walkFiles(fullPath, result);
    } else if (entry.isFile()) {
      if (entry.name.endsWith(".local.txt")) {
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if ([".js", ".mjs", ".html", ".css", ".json", ".md", ".ps1", ".bat", ".py", ".txt", ".svg"].includes(ext)) {
        result.push({ fullPath, relPath });
      }
    }
  }
  return result;
}

function checkSanitization() {
  // Build patterns dynamically so this checker itself never embeds restricted literal tokens.
  const restrictedRules = [
    { label: "Google OAuth client secret", regex: new RegExp("GOC" + "SPX-", "i") },
    { label: "Windows local Users path", regex: new RegExp("[A-Za-z]:\\\\" + "Users\\\\", "i") },
    { label: "Windows local Dev path", regex: new RegExp("[A-Za-z]:\\\\" + "Dev\\\\", "i") },
    { label: "Workspace hub identifier", regex: new RegExp("Research" + "_Hub") },
    { label: "Local G-drive path", regex: new RegExp("\\bG:\\\\", "i") },
    { label: "Cloud drive Chinese path", regex: new RegExp("\\u96f2\\u7aef\\u786c\\u789f") },
    { label: "Personal Gmail address", regex: new RegExp("[A-Za-z0-9._%+-]+@gm" + "ail\\.com", "i") },
    { label: "Internal catalyst project code", regex: new RegExp("\\b(BC" + "uO|MC" + "M48)\\b", "i") },
  ];

  const files = walkFiles(repoRoot);
  const findings = [];

  for (const file of files) {
    const content = fs.readFileSync(file.fullPath, "utf8");
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const rule of restrictedRules) {
        if (rule.regex.test(line)) {
          findings.push(`${file.relPath}:${i + 1} (${rule.label})`);
        }
      }
    }
  }

  if (findings.length > 0) {
    fail(`Sanitization scan found ${findings.length} violation(s):\n  - ${findings.join("\n  - ")}`);
    return false;
  }

  console.log(`[PASS] Sanitization scan clean across ${files.length} tracked-type files (0 violations)`);
  return true;
}

function runUnitTests() {
  const testsDir = path.join(repoRoot, "tests");
  const testFiles = fs
    .readdirSync(testsDir)
    .filter((name) => name.endsWith(".test.js"))
    .sort()
    .map((name) => path.join(testsDir, name));

  if (testFiles.length === 0) {
    fail("No *.test.js files found in tests/");
    return false;
  }

  const res = spawnSync(process.execPath, ["--test", ...testFiles], {
    cwd: repoRoot,
    encoding: "utf8",
  });

  if (res.status !== 0) {
    fail(`Unit tests failed (exit code ${res.status}):\n${res.stdout}\n${res.stderr}`);
    return false;
  }

  const passMatch = (res.stdout || "").match(/# pass (\d+)|pass (\d+)/i);
  const passCount = passMatch ? passMatch[1] || passMatch[2] : "all";
  console.log(`[PASS] Node.js unit tests succeeded (${passCount} passed across ${testFiles.length} files)`);
  return true;
}

const version = checkVersionConsistency();
const clean = checkSanitization();
const tested = runUnitTests();

if (!version || !clean || !tested || process.exitCode) {
  console.error("\nRelease gate FAILED. Fix the issues above before deploying.");
  process.exit(1);
}

console.log(`\nRelease gate PASSED for v${version}. Ready to push and deploy.`);
