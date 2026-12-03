const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');

const original = process.argv.includes('--original');
const truncated = process.argv.includes('--truncated');
const entry = original ? '../chaoxing-exam.user.js' : '../local/chaoxing-exam-local.user.js';
const source = fs.readFileSync(path.join(__dirname, entry), 'utf8');
const fixture = fs.readFileSync(path.join(__dirname, 'practice.html'), 'utf8');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-dom-'));
const setup = `
  let requests = [];
  let answers = ['{"answer":"B"}', '\`\`\`json\\n{"answer":["A","C"]}\\n\`\`\`', '{"answer":"错误"}'];
  const GM_getValue = (key, otherwise) => key === 'cx_apiKey' ? 'fake-local-key' :
    key === 'cx_baseUrl' ? 'https://api.deepseek.com' :
    key === 'cx_model' ? 'deepseek-flash' : key.includes('Delay') ? 0 : otherwise;
  const GM_setValue = () => {};
  const GM_xmlhttpRequest = request => {
    requests.push([request.url, JSON.parse(request.data).model, JSON.parse(request.data).messages[1].content]);
    const answer = answers.shift();
    setTimeout(() => request.onload({
      status: answer === null ? 401 : 200,
      responseText: JSON.stringify(answer === null ? { error: { message: 'fixture 401' }} :
        { choices: [{ finish_reason: answer === "TRUNCATED" ? "length" : "stop", message: { content: answer === "TRUNCATED" ? '{"answer":"正确"}' : answer } }] }),
    }), 5);
  };
`;
const scenario = `
  const sleepTest = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function run() {
    document.querySelector('#cx-launcher')?.click();
    const button = document.querySelector('#cx-auto-btn');
    const clickCounts = [0, 0, 0];
    questions.forEach((question, index) => question.addEventListener('click', () => clickCounts[index]++));
    button.click();
    await sleepTest(150);
    const first = readState();
    const requestCount = requests.length;
    const firstClicks = clickCounts.slice();
    const navigation = document.querySelector('button[title="上一题"]');
    navigation.click();
    navigation.click();
    answers = ['I cannot answer this question.', '{"answer":["A","Z"]}', ${truncated ? "'TRUNCATED'" : "null"}];
    button.click();
    await sleepTest(2600);
    const result = { first, firstClicks, requestCount, requests, afterErrors: readState(),
      errorClicks: clickCounts.map((count, index) => count - firstClicks[index]),
      toast: document.querySelector('#cx-toast')?.textContent };
    const output = document.createElement('pre');
    output.id = 'machine-results';
    output.textContent = JSON.stringify(result);
    document.body.append(output);
  }
  document.addEventListener('DOMContentLoaded', run);
`;

try {
  fs.writeFileSync(path.join(scratch, 'test.html'), fixture.replace('</body>',
    '<script>' + setup + '\n' + source + '\n' + scenario + '</script></body>'));
  const run = spawnSync(edge, [
    '--headless', '--disable-gpu', '--disable-extensions', '--disable-background-networking',
    '--no-first-run', '--user-data-dir=' + path.join(scratch, 'profile'),
    '--virtual-time-budget=4500', '--dump-dom', pathToFileURL(path.join(scratch, 'test.html')).href,
  ], { encoding: 'utf8', timeout: 25000, windowsHide: true });
  if (run.error) throw run.error;
  const result = JSON.parse(run.stdout.match(/<pre id="machine-results">(.*?)<\/pre>/s)?.[1] ?? 'null');
  assert.ok(result, run.stderr);
  console.log(JSON.stringify(result, null, 2));
  assert.equal(result.requestCount, 3);
  assert.deepEqual(result.first, ['B', 'AC', 'false']);
  assert.deepEqual(result.firstClicks, [1, 2, 1]);
  assert.deepEqual(result.afterErrors, result.first);
  assert.deepEqual(result.errorClicks, [0, 0, 0]);
  assert.match(result.toast, /失败 3/);
  for (const [index, type] of ['单选题', '多选题', '判断题'].entries()) {
    const [url, model, prompt] = result.requests[index];
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(model, 'deepseek-flash');
    assert.ok(prompt.includes(type));
    assert.match(prompt, index === 2 ? /正确.*错误/ : /A\..*B\..*C\./);
  }
} finally {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
