import fs from "node:fs";
import zlib from "node:zlib";

const manifestPath = "dist/.vite/manifest.json";
const budgetBytes = 180_000;
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry);

if (!entryKey) {
  throw new Error(`No application entry found in ${manifestPath}`);
}

function staticFiles(entry) {
  const files = new Set();
  function visit(key) {
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Missing build output for ${key}`);
    if (files.has(chunk.file)) return;
    files.add(chunk.file);
    for (const imported of chunk.imports || []) visit(imported);
  }
  visit(entry);
  return files;
}

const sizes = new Map();
function compressedSize(files) {
  let total = 0;
  for (const file of files) {
    if (!sizes.has(file)) sizes.set(file, zlib.gzipSync(fs.readFileSync(`dist/${file}`)).length);
    total += sizes.get(file);
  }
  return total;
}

const gzipBytes = compressedSize(staticFiles(entryKey));
console.log(`Initial JavaScript gzip: ${gzipBytes} bytes (budget: ${budgetBytes})`);
if (gzipBytes > budgetBytes) process.exit(1);

// Check transitive imports as well as the main bundle. A route can silently pull a
// large feature onto mobile even if the shell itself remains below its budget.
const onDemand = [
  "MarkdownContent", "workspace/MarkdownEditor", "workspace/ReadingImageViewer",
  "InteractiveCharts", "knowledge/IntervalChart", "knowledge/CandidateOrganizer",
  "KnowledgeImportDialog", "SpaceManagerDialog", "ReviewItemsPanel", "TodayAIPanel",
  "settings/AIPanel", "settings/AIRoutingPanel", "settings/DataSafetyPanel",
];
const routes = Object.keys(manifest).filter(key => /^src\/components\/\w+Page\.tsx$/.test(key));
for (const key of routes) {
  const files = staticFiles(key);
  for (const feature of onDemand) {
    const module = manifest[`src/components/${feature}.tsx`];
    if (!module?.isDynamicEntry || files.has(module.file)) {
      throw new Error(`${feature} must stay on demand. Check static imports from ${key}.`);
    }
  }
  console.log(`${key}: ${files.size} static files, ${compressedSize(files)} bytes gzip including shell`);
}
