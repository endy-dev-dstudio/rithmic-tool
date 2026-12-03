/**
 * Test riêng bộ đọc captcha: node tools/test-captcha.js <ảnh.png> [...]
 * In ra chuỗi đọc được + độ tin cậy + số phiếu.
 */
import fs from "node:fs/promises";
import { ocrBuffer, disposeWorker } from "../src/captcha.js";

const files = process.argv.slice(2);
if (!files.length) {
  console.log("Cách dùng: node tools/test-captcha.js anh1.png [anh2.png ...]");
  process.exit(0);
}

for (const f of files) {
  const t0 = Date.now();
  const r = await ocrBuffer(await fs.readFile(f));
  console.log(
    `${f}\n  => ${JSON.stringify(r.text)}  conf=${r.confidence}  votes=${r.votes}/${r.total}  ok=${r.ok}  ${Date.now() - t0}ms`
  );
}
await disposeWorker();
