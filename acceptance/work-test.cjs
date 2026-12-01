const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const source = fs.readFileSync(path.join(__dirname, '../local/chaoxing-exam-local.user.js'), 'utf8');
const simulatePageFailure = process.argv.includes('--extension-fallback');
const useAnanas = process.argv.includes('--ananas');
const manualImage = process.argv.includes('--manual-image');
const useLocalRelay = useAnanas || process.argv.includes('--local-relay');
const imageHost = useAnanas ? 'p.ananas.chaoxing.com' : 'p.cldisk.com';
const imagePath = useLocalRelay ? '/star3/origin/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png' : '/cx-formula-test.png';
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
function question(type, stem, controls) {
  return '<div class="questionLi"><h3><span class="colorShallow">（' + type +
    '题）</span>' + stem + '</h3>' + controls + '</div>';
}
function options(items) {
  return '<div class="stem_answer">' + items.map(([key, text]) =>
    '<div class="answerBg" data-option="' + key + '" aria-checked="false">' +
    '<span class="num_option" data="' + key + '"></span><span class="answer_p">' + text + '</span></div>'
  ).join('') + '</div>';
}
const html = '<!doctype html><meta charset="utf-8"><main>' +
  question('单选', '2+2', options([['A','3'],['B','4']])) +
  question('多选', '偶数', options([['A','2'],['B','3'],['C','4']])) +
  question('判断', '三角形有四条边', options([['B','错误'],['A','正确']])) +
  question('填空', '填写甲和乙<img data-latex="x^2">', '<input type="text"><input type="text">') +
  question('简答', '<img src="https://' + imageHost + imagePath + '">给出步骤', '<div class="eidtDiv"><textarea name="fixture-editor" hidden></textarea></div>') +
  '</main><script>' + [
  "const prompts = []; const imageRequests = []; const pageImageRequests = []; const answers = ['B', ['A','C'], '错误', ['甲','乙'], 'lim(x→1) = −2；甲<乙\\n因此 x² ≥ 0'];",
  "const delay = key => key.includes('Delay');",
  "const GM_getValue=(key, fallback)=>delay(key)?0:key==='cx_apiKey'?'mock-key':fallback;",
  "const GM_setValue=()=>{};",
  "window.fetch=(url,options)=>{pageImageRequests.push([url,options.referrer===location.origin+'/',options.referrerPolicy,options.credentials,options.redirect]);const bytes=Uint8Array.from(atob('" + image.split(',')[1] + "'),c=>c.charCodeAt(0));return Promise.resolve(" + simulatePageFailure + " ? new Response('',{status:403}) : new Response(bytes,{status:200}));};",
  "const GM_xmlhttpRequest=request=>{if(request.method==='GET'){imageRequests.push([request.url,request.anonymous,request.responseType,request.headers?.Referer===location.origin+'/',request.headers?.['X-Chaoxing-Image']==='1']);const bytes=Uint8Array.from(atob('" + image.split(',')[1] + "'),c=>c.charCodeAt(0));setTimeout(()=>request.onload({status:200,response:bytes.buffer}),3);return {abort(){}};}prompts.push(JSON.parse(request.data).messages[1].content); const answer=answers.shift(); setTimeout(()=>request.onload({status:200,responseText:JSON.stringify({choices:[{message:{content:JSON.stringify({answer})}}]})}),3);};",
  "const editorContent = document.createElement('div'); const editorField = document.querySelector('textarea');",
  "window.UE = { instants: { fixture: { key:'fixture-editor', isReady:true, setContent(html){editorContent.innerHTML=html;}, sync(){ editorField.value=editorContent.innerHTML; }, getContentTxt(){ return editorContent.innerHTML.replace(/<br>/g,' ').replace(/&lt;/g,'<'); } } } };",
  "document.querySelectorAll('.answerBg').forEach(el=>el.addEventListener('click',()=>{if(!el.closest('.questionLi').textContent.includes('多选')) el.parentElement.querySelectorAll('.answerBg').forEach(s=>{if(s!==el)s.setAttribute('aria-checked','false')});el.setAttribute('aria-checked',String(el.getAttribute('aria-checked')!=='true'));}));",
  source,
  "document.addEventListener('DOMContentLoaded', async()=>{",
  "const pause=()=>new Promise(r=>setTimeout(r,140)); const one=document.querySelector('#cx-one-btn'); one.click(); await pause(); const first=[prompts.length,...Array.from(document.querySelectorAll('[aria-checked=true]'),e=>e.dataset.option)];",
  "const next=document.querySelector('button[title=\"下一题\"]'); for(let i=0;i<4;i++){next.click();if(i===3 && " + manualImage + "){const input=document.querySelector('#cx-import-image + input');input.click=()=>{const transfer=new DataTransfer();const data=Uint8Array.from(atob('" + image.split(',')[1] + "'),c=>c.charCodeAt(0));transfer.items.add(new File([data],'fixture.png',{type:'image/png'}));input.files=transfer.files;input.dispatchEvent(new Event('change'));};document.querySelector('#cx-import-image').click();await pause();}one.click();await pause();}",
  "const output=document.createElement('pre');output.id='machine-results'; output.textContent=JSON.stringify({first,imageRequests,pageImageRequests,prompts:prompts.map(p=>Array.isArray(p)?p.map(x=>x.type==='image_url'?x.image_url.url.slice(0,22):x.text):p), selected:Array.from(document.querySelectorAll('[aria-checked=true]'),e=>e.dataset.option), values:Array.from(document.querySelectorAll('main input'),e=>e.value), rich:editorContent.innerHTML, summary:document.querySelector('#cx-toast').textContent});document.body.append(output);",
  "});",
].join('\n') + '</script>';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-work-dom-'));
const server = http.createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html));
async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  // Use the Work path on the local fixture server.
  const port = server.address().port;
  const child = spawn(edge, [
    '--headless','--host-resolver-rules=MAP p.cldisk.com ~NOTFOUND, MAP p.ananas.chaoxing.com ~NOTFOUND','--disable-gpu','--disable-extensions','--disable-background-networking','--no-first-run',
    '--user-data-dir=' + scratch, '--virtual-time-budget=2800','--dump-dom',
    'http://localhost:' + port + '/mooc-ans/mooc2/work/dowork',
  ], {windowsHide:true});
  let output = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  const timeout = setTimeout(() => child.kill(), 20000);
  try {
    await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    const match = output.match(/<pre id="machine-results">(.*?)<\/pre>/s);
    assert.ok(match, output.slice(-900));
    const result = JSON.parse(match[1].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
    assert.deepEqual(result.first,[1,'B']);
    assert.deepEqual(result.selected,['B','A','C','B']);
    assert.deepEqual(result.values,['甲','乙']);
    assert.equal(result.rich,'lim(x→1) = −2；甲&lt;乙<br>因此 x² ≥ 0');
    assert.equal(result.prompts.length,5);
    assert.deepEqual(result.pageImageRequests,useLocalRelay || manualImage ? [] :
      [['https://p.cldisk.com' + imagePath,true,'strict-origin','omit','error']]);
    const expectedImageRequests = manualImage ? [] : useLocalRelay
      ? [['http://127.0.0.1:18766/question-image/star4/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/origin.png',true,'arraybuffer',false,true]]
      : simulatePageFailure ? [['https://p.cldisk.com' + imagePath,true,'arraybuffer',true,false]] : [];
    assert.deepEqual(result.imageRequests,expectedImageRequests);
    assert.match(result.prompts[3], /x\^2/);
    assert.match(result.prompts[0], /A\. 3.*B\. 4/s);
    assert.match(result.prompts[3], /填写空数：2/);
    assert.ok(result.prompts[4].includes('data:image/png;base64,'));
    if (manualImage) assert.match(result.prompts[4][0], /附图是当前题截图/);
    assert.match(result.summary,/已核对 1 \/ 1 题，失败 0 题/);
    console.log(JSON.stringify(result,null,2));
  } finally {
    clearTimeout(timeout);
    server.close();
    fs.rmSync(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
