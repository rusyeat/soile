import { readFileSync } from "node:fs";
const config = readFileSync(new URL("../worker/wrangler.toml", import.meta.url), "utf8");
if (/id\s*=\s*"0{32}"/.test(config) || /AZURE_REGION\s*=\s*""/.test(config) || !/AZURE_TIER\s*=\s*"F0"/.test(config)) {
  console.error("Deployment blocked: verify Azure F0, set its region and create the LIMITS namespace first.");
  process.exitCode = 1;
}
