// Renders a proposal to PDF using the project's puppeteer.
//   node build.mjs            → proposal.html    → lab-routing-proposal.pdf
//   node build.mjs --bn       → proposal-bn.html → lab-routing-proposal-bn.pdf
//   add --png <dir> for page previews.
import puppeteer from "puppeteer";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await puppeteer.launch({ args: ["--no-sandbox"], executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "/usr/bin/google-chrome" });
const bn = process.argv.includes("--bn");
const src = bn ? "proposal-bn.html" : "proposal.html", out = bn ? "lab-routing-proposal-bn.pdf" : "lab-routing-proposal.pdf";
const page = await browser.newPage();
await page.setViewport({ width: 1123, height: 794 });
await page.goto("file://" + path.join(dir, src), { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);
const errs = await page.evaluate(() => window.__pages);
if (!errs) throw new Error("page script did not finish");
await page.pdf({ path: path.join(dir, out), format: "A4", landscape: true, printBackground: true, preferCSSPageSize: true });
console.log("pages:", errs);
if (process.argv.includes("--png")) {
  const out = process.argv[process.argv.indexOf("--png") + 1];
  const els = await page.$$("section.page");
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: `${out}/p${String(i + 1).padStart(2, "0")}.png` });
}
await browser.close();
