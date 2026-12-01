import path from "node:path";

// Every command (next dev, npm test, npm run eval) runs from the project root.
// DEMO_ROOT lets tests point the app at a temporary copy of the data folder.
export function projectRoot(): string {
  return process.env.DEMO_ROOT ? path.resolve(process.env.DEMO_ROOT) : process.cwd();
}

export function dataDir(): string {
  return process.env.DEMO_DATA_DIR ? path.resolve(process.env.DEMO_DATA_DIR) : path.join(projectRoot(), "data");
}
