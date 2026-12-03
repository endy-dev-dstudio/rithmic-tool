/**
 * Test server giải captcha từ xa: node tools/test-remote.js <ảnh.png>
 * Cần: LICENSE_KEY=... CAPTCHA_SERVICE_URL=http://127.0.0.1:8788
 */
import fs from "node:fs";
import { solveRemote } from "../src/captcha-remote.js";
import { machineId } from "../src/license.js";

const file = process.argv[2] || "../sample-captcha.png";
const buf = fs.readFileSync(file);
const t0 = Date.now();
const r = await solveRemote(buf, {
  base: process.env.CAPTCHA_SERVICE_URL || "http://127.0.0.1:8788",
  key: process.env.LICENSE_KEY,
  timeoutMs: 30000,
});
console.log("machineId:", machineId());
console.log("KẾT QUẢ:", JSON.stringify(r), Date.now() - t0 + "ms");
