/* 静态检查：列出 public/ib-call/ib-call-engine.js 里引用了但没声明、也不是浏览器内置的标识符
 * 用法：node scripts/ib-call/check-undef.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Linter } = require("eslint");
const globals = require("globals");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(__dirname, "..", "..", "public", "ib-call", "ib-call-engine.js");
const code = fs.readFileSync(file, "utf8");

const linter = new Linter();
/* 运行时挂在 window 上的名字（window.X = … / Object.defineProperty(window,'X',…)）在浏览器里可直接裸用 */
const runtimeGlobals = {};
for (const m of code.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)) runtimeGlobals[m[1]] = "readonly";
for (const m of code.matchAll(/Object\.defineProperty\(window\s*,\s*['"]([A-Za-z_$][\w$]*)['"]/g)) runtimeGlobals[m[1]] = "readonly";
const messages = linter.verify(code, {
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: "script",
    globals: Object.assign({}, globals.browser, globals.es2021, runtimeGlobals, {
      /* 引擎在别处定义、运行时才有的全局（IB 宿主或 float 注入） */
      Capacitor: "readonly",
    }),
  },
  rules: { "no-undef": "error" },
});

const seen = new Map();
for (const m of messages) {
  if (m.ruleId !== "no-undef") continue;
  const name = (m.message.match(/'([^']+)'/) || [])[1] || m.message;
  if (!seen.has(name)) seen.set(name, m.line);
}
if (!seen.size) {
  console.log("[check-undef] OK — no undefined identifiers");
} else {
  console.log(`[check-undef] ${seen.size} undefined identifier(s):`);
  for (const [name, line] of seen) console.log(`  ${name}  (first at line ${line})`);
  process.exitCode = 1;
}
