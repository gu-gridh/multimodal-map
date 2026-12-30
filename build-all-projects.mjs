// Script to build all projects in the repository to test that they compile successfully after changes
// Usage: yarn build:all

import { readdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const projects = readdirSync("projects", { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((project) =>
    existsSync(join("projects", project, "index.html"))
  );

const failed = [];

console.log(`Found ${projects.length} projects`);

for (const project of projects) {
  console.log(`\n--- Building ${project} ---\n`);

  const result = spawnSync("yarn", ["build"], {
    stdio: "inherit",
    env: {
      ...process.env,
      PROJECT: project,
    },
  });

  if (result.status !== 0) {
    failed.push(project);
  }
}

console.log("\n--- Build summary ---");

for (const project of projects) {
  console.log(
    `${failed.includes(project) ? "❌" : "✅"} ${project}`
  );
}

if (failed.length > 0) {
  process.exitCode = 1;
}