// Debounce logic verification (node --experimental-strip-types)
import { debounce } from "../src/services/debounce.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
function check(label: string, cond: boolean) {
  if (cond) {
    pass++;
    console.log(`PASS ${label}`);
  } else {
    fail++;
    console.log(`FAIL ${label}`);
  }
}

async function main() {
  // Fire rapidly; within wait, only one execution should happen (with the last arguments).
  let calls = 0;
  let last = -1;
  const fn = debounce((n: number) => {
    calls++;
    last = n;
  }, 50);
  fn(1);
  fn(2);
  fn(3);
  check("防抖期间未立即执行", calls === 0 && last === -1);
  await sleep(80);
  check("wait 后仅执行一次", calls === 1);
  check("取最后一次参数", last === 3);

  // cancel should prevent execution.
  calls = 0;
  const fn2 = debounce(() => {
    calls++;
  }, 50);
  fn2();
  fn2.cancel();
  await sleep(80);
  check("cancel 后不执行", calls === 0);

  // flush should immediately run the pending invocation.
  calls = 0;
  const fn3 = debounce(() => {
    calls++;
  }, 1000);
  fn3();
  fn3.flush();
  check("flush 立即执行", calls === 1);

  console.log(`\n=== ${pass} passed, ${fail} failed ===`);
  if (fail > 0) process.exit(1);
}

void main();
