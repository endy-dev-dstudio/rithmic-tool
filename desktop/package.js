import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { packager } from "@electron/packager";
import { licenseUrl } from "../src/license-check.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const platform = process.argv[2] || process.platform;
const arch = process.argv[3] || (platform === "win32" ? "x64" : process.arch);
const iconExtension = platform === "darwin" || platform === "mas" ? "icns" : platform === "win32" ? "ico" : "png";
const project = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
const licenseServer = licenseUrl({ base: process.env.LICENSE_SERVER_URL, fixed: true });
if (!licenseServer.startsWith("https://")) {
  throw new Error("LICENSE_SERVER_URL phải là địa chỉ HTTPS của máy chủ license phát hành.");
}
const { profile, country, state, mailTimeoutMs } = JSON.parse(
  await fs.readFile(path.join(root, "config.json"), "utf8"),
);
const staging = await fs.mkdtemp(path.join(os.tmpdir(), "rithmic-desktop-"));
const manifest = {
  name: "rithmic-tool",
  productName: "Rithmic Tool",
  version: project.version,
  description: "Rithmic desktop registration assistant",
  type: "module",
  main: "desktop/main.js",
  licenseServer,
  dependencies: {
    "puppeteer-core": project.dependencies["puppeteer-core"],
  },
};

try {
  for (const [directory, files] of [
    ["desktop", ["main.js", "settings.js", "preload.cjs", "index.html", "styles.css", "renderer.js", "icon.png"]],
    ["src", ["signup.js", "browser.js", "mail.js", "license.js", "license-check.js"]],
  ]) {
    await fs.mkdir(path.join(staging, directory));
    for (const file of files) await fs.copyFile(path.join(root, directory, file), path.join(staging, directory, file));
  }
  await fs.writeFile(path.join(staging, "package.json"), JSON.stringify(manifest, null, 2));
  await fs.writeFile(path.join(staging, "config.json"), JSON.stringify({ profile, country, state, mailTimeoutMs }, null, 2));

  await promisify(execFile)(process.execPath, [
    process.env.npm_execpath, "install", "--omit=dev", "--no-audit", "--no-fund",
  ], { cwd: staging });

  const paths = await packager({
    dir: staging, name: manifest.productName, electronVersion: project.devDependencies.electron,
    icon: path.join(root, "desktop", "icon." + iconExtension),
    platform, arch, asar: true, out: path.join(root, "dist"), overwrite: true,
  });
  for (const output of paths) console.log(output);
} finally {
  await fs.rm(staging, { recursive: true, force: true });
}
