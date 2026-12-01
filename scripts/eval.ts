// Evaluation entry point.
//
// Usage: npm run eval                                general enquiries (scripts/eval-general.ts)
//        npm run eval -- --scenario freight          freight quote requests (scripts/eval-freight.ts)
//        add --out <file> to also save the report

export {};

const i = process.argv.indexOf("--scenario");
const scenario = i >= 0 ? process.argv[i + 1] : "general";

if (scenario === "freight") {
  await import("./eval-freight.ts");
} else if (scenario === "general") {
  await import("./eval-general.ts");
} else {
  console.error(`Unknown scenario "${scenario}" (use general or freight)`);
  process.exitCode = 1;
}
