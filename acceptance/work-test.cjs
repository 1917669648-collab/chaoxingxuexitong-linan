const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const source = fs.readFileSync(path.join(__dirname, '../local/chaoxing-exam-local.user.js'), 'utf8');
const manualImage = process.argv.includes('--manual-image');
const rejectCapture = process.argv.includes('--reject-capture');
const checkPreview = process.argv.includes('--preview');
const changeQuestion = process.argv.includes('--changed-question');
const checkLauncher = process.argv.includes('--launcher');
const legacyExam = process.argv.includes('--legacy-exam');
const exam = legacyExam || process.argv.includes('--exam');
const route = checkLauncher ? '/personal/dashboard' : exam ? '/exam-ans/mooc2/exam/preview' : '/mooc-ans/mooc2/work/dowork';
assert.match(source, /@match\s+https:\/\/\*\.chaoxing\.com\/\*/);
const itemSelector = legacyExam ? '.TiMu' : '.questionLi';
const editorClass = legacyExam ? 'Cy_ulTk' : 'eidtDiv';
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
function question(type, stem, controls) {
  const typeLabel = '<span class="colorShallow">（' + type + '题）</span>';
  const heading = legacyExam ? '<div class="Cy_TItle"><div class="clearfix">' + typeLabel +
    stem + '</div></div>' : '<h3>' + typeLabel + stem + '</h3>';
  return '<div class="' + itemSelector.slice(1) + '">' + heading + controls + '</div>';
}
function options(items) {
  return '<div class="stem_answer">' + items.map(([key, text]) =>
    '<div class="answerBg" data-option="' + key + '" aria-checked="false">' +
    '<span class="num_option" data="' + key + '"></span><span class="answer_p">' + text + '</span></div>'
  ).join('') + '</div>';
}
const html = '<!doctype html><meta charset="utf-8"><main>' +
  question('单选', '2+2', options([['A','3'],['B','4<canvas width=18 height=12></canvas>']])) +
  question('多选', '偶数', options([['A','2'],['B','3'],['C','4']])) +
  question('判断', '三角形有四条边', options([['B','错误'],['A','正确']])) +
  question('填空', '填写甲和乙<img data-latex="x^2">', '<input type="text"><input type="text">') +
  question('简答', '<img src="' + image + '">给出步骤', '<div class="' + editorClass + '"><textarea name="fixture-editor" hidden></textarea></div>') +
  '</main><script>' + [
  "const prompts = []; const requests = []; const crops = []; let shares = 0, stops = 0; const answers = ['B', ['A','C'], '错误', ['甲','乙'], 'lim(x→1) = −2；甲<乙\\n因此 x² ≥ 0', '仅预览答案'];",
  "const delay = key => key.includes('Delay');",
  "const GM_getValue=(key, fallback)=>delay(key)?0:key==='cx_apiKey'?'mock-key':fallback;",
  "const GM_setValue=()=>{};",
  "window.fetch=()=>{throw new Error('Unexpected direct download');};",
  "let captureBounds; window.CropTarget={fromElement:async el=>el.getBoundingClientRect()};",
  "navigator.mediaDevices.getDisplayMedia=async options=>{shares++; if(!options.preferCurrentTab || options.audio!==false || " + rejectCapture + ")throw Error('Capture denied'); const track={readyState:'live',getSettings:()=>({displaySurface:'browser'}),stop(){if(this.readyState==='live'){this.readyState='ended';stops++;}},async cropTo(bounds){captureBounds=bounds;const question=[...document.querySelectorAll('" + itemSelector + "')].find(q=>q.getBoundingClientRect().top<=bounds.top+1 && q.getBoundingClientRect().bottom>=bounds.bottom-1);const options=question?.querySelectorAll('.answerBg')||[];crops.push({optionCount:options.length,optionFits:[...options].every(el=>el.getBoundingClientRect().bottom<=bounds.bottom+1),panelHidden:document.querySelector('#cx-exam-panel').style.visibility==='hidden',width:bounds.width,height:bounds.height});}};return {getVideoTracks:()=>[track],getTracks:()=>[track]};};",
  "Object.defineProperties(HTMLVideoElement.prototype,{srcObject:{set(){}},videoWidth:{get(){return captureBounds.width;}},videoHeight:{get(){return captureBounds.height;}}});",
  "HTMLVideoElement.prototype.play=async()=>{}; HTMLVideoElement.prototype.pause=()=>{};",
  "CanvasRenderingContext2D.prototype.drawImage=function(video){this.fillRect(0,0,video.videoWidth,video.videoHeight);};",
  "const GM_xmlhttpRequest=request=>{if(request.method!=='POST')throw Error('Unexpected image download'); const body=JSON.parse(request.data); requests.push({tokens:body.max_tokens,thinking:body.thinking?.type,effort:body.reasoning_effort,timeout:request.timeout,structured:!!body.response_format}); prompts.push(body.messages[1].content); const answer=answers.shift(); if(" + changeQuestion + " && requests.length===1) document.querySelector('h3').append('（已更改）'); setTimeout(()=>request.onload({status:200,responseText:JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer})}}]})}),3);};",
  "const editorContent = document.createElement('div'); const editorField = document.querySelector('textarea');",
  "window.UE = { instants: { fixture: { key:'fixture-editor', isReady:true, setContent(html){editorContent.innerHTML=html;}, sync(){ editorField.value=editorContent.innerHTML; }, getContentTxt(){ return editorContent.innerHTML.replace(/<br>/g,' ').replace(/&lt;/g,'<'); } } } };",
  "document.querySelectorAll('.answerBg').forEach(el=>el.addEventListener('click',()=>{if(!el.closest('" + itemSelector + "').textContent.includes('多选')) el.parentElement.querySelectorAll('.answerBg').forEach(s=>{if(s!==el)s.setAttribute('aria-checked','false')});el.setAttribute('aria-checked',String(el.getAttribute('aria-checked')!=='true'));}));",
  source,
  "document.addEventListener('DOMContentLoaded', async()=>{",
  "const launcher=document.querySelector('#cx-launcher'); const status=()=>document.querySelector('#cx-status').textContent;",
  "const passive={beforePanel:!!document.querySelector('#cx-exam-panel'), initiallyExpanded:launcher.getAttribute('aria-expanded')};",
  "if(" + checkLauncher + "){const main=document.querySelector('main');const contents=new DocumentFragment();contents.append(...main.childNodes);launcher.click();passive.empty=status();passive.emptyDisabled=document.querySelector('#cx-one-btn').disabled;const readOnly=document.createElement('div');readOnly.className='questionLi';readOnly.innerHTML='<h3>单选题：已结束</h3><label><input type=radio disabled>A. 示例</label>';main.append(readOnly);document.querySelector('#cx-scan-page').click();passive.readOnly=status();passive.readOnlyDisabled=document.querySelector('#cx-one-btn').disabled;readOnly.remove();main.append(contents);launcher.click();passive.hidden=document.querySelector('#cx-exam-panel').style.display;launcher.click();}else{launcher.click();}",
  "passive.ready=status();passive.requestsBeforeAnswer=prompts.length;passive.exposedKey=document.querySelector('input[type=password]').value;",
  "const pause=()=>new Promise(r=>setTimeout(r,140)); const one=document.querySelector('#cx-one-btn'); one.click(); await pause(); const first=[prompts.length,...Array.from(document.querySelectorAll('[aria-checked=true]'),e=>e.dataset.option)];",
  "if(!" + (rejectCapture || changeQuestion) + "){const next=document.querySelector('button[title=\"下一题\"]'); for(let i=0;i<4;i++){next.click();if(i===3 && " + manualImage + "){const input=document.querySelector('#cx-import-image + input');input.click=()=>{const transfer=new DataTransfer();const data=Uint8Array.from(atob('" + image.split(',')[1] + "'),c=>c.charCodeAt(0));File.prototype.arrayBuffer=async()=>data.buffer; window.FileReader=class {readAsDataURL(){this.result='" + image + "'; queueMicrotask(()=>this.onload());}}; transfer.items.add(new File([data],'fixture.png',{type:'image/png'}));input.files=transfer.files;input.dispatchEvent(new Event('change'));};document.querySelector('#cx-import-image').click();await pause();}one.click();await pause();}}",
  "const finalSummary=status(); if(" + checkPreview + "){document.querySelector('button[title=\"AI获取答案\"]').click(); await pause();}",
  "const output=document.createElement('pre');output.id='machine-results'; output.textContent=JSON.stringify({first,passive,requests,crops,shares,stops,prompts:prompts.map(p=>Array.isArray(p)?p.map(x=>x.type==='image_url'?x.image_url.url.slice(0,22):x.text):p), selected:Array.from(document.querySelectorAll('[aria-checked=true]'),e=>e.dataset.option), values:Array.from(document.querySelectorAll('main input'),e=>e.value), rich:editorContent.innerHTML, summary:finalSummary, error:document.querySelector('#cx-answer-text').textContent});document.body.append(output);",
  "});",
].join('\n') + '</script>';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-work-dom-'));
const server = http.createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html));
async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  // Use the selected route on the local fixture server.
  const port = server.address().port;
  const child = spawn(edge, [
    '--headless','--disable-gpu','--disable-extensions','--disable-background-networking','--no-first-run',
    '--user-data-dir=' + scratch, '--virtual-time-budget=2800','--dump-dom',
    'http://localhost:' + port + route,
  ], {windowsHide:true});
  let output = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  const timeout = setTimeout(() => child.kill(), 20000);
  try {
    await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    const match = output.match(/<pre id="machine-results">(.*?)<\/pre>/s);
    assert.ok(match, output.slice(-900));
    const result = JSON.parse(match[1].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
    assert.equal(result.passive.beforePanel,false);
    assert.equal(result.passive.initiallyExpanded,'false');
    assert.equal(result.passive.requestsBeforeAnswer,0);
    assert.equal(result.passive.exposedKey,'');
    assert.match(result.passive.ready,/找到 5 题 · 可答 5 题/);
    if (checkLauncher) {
      assert.match(result.passive.empty,/未找到/);
      assert.equal(result.passive.emptyDisabled,true);
      assert.match(result.passive.readOnly,/找到 1 题 · 可答 0 题/);
      assert.equal(result.passive.readOnlyDisabled,true);
      assert.equal(result.passive.hidden,'none');
    }
    if (changeQuestion) {
      assert.deepEqual(result.first, [1]);
      assert.deepEqual(result.selected, []);
      assert.match(result.error,/题目或图片已变化/);
      assert.equal(result.stops,1);
      console.log('Changed question is not modified after an API response.');
      return;
    }
    if (rejectCapture) {
      assert.deepEqual(result.first,[0]);
      assert.deepEqual(result.requests,[]);
      assert.equal(result.shares,1);
      assert.match(result.error,/未授权截图/);
      console.log('Capture denial leaves all answers untouched.');
      return;
    }
    assert.deepEqual(result.first,[1,'B']);
    assert.deepEqual(result.selected,['B','A','C','B']);
    assert.deepEqual(result.values,['甲','乙']);
    assert.equal(result.rich,'lim(x→1) = −2；甲&lt;乙<br>因此 x² ≥ 0');
    assert.equal(result.prompts.length,checkPreview ? 6 : 5);
    assert.equal(result.shares, manualImage ? 2 : checkPreview ? 4 : 3);
    assert.equal(result.stops,result.shares);
    assert.equal(result.crops.length,result.shares);
    assert.equal(result.crops[0].optionCount,2,JSON.stringify(result.crops));
    assert.ok(result.crops.every(crop=>crop.optionFits && crop.panelHidden && crop.width>0 && crop.height>0));
    for (const [index, request] of result.requests.entries()) {
      assert.deepEqual(request,{tokens:16384,thinking:'enabled',effort:'high',timeout:120000,structured:index<5});
    }
    assert.match(result.prompts[0][0], /A\. 3.*B\. 4/s);
    assert.match(result.prompts[3][0], /x\^2.*填写空数：2/s);
    for (const index of [0,3,4]) {
      assert.equal(result.prompts[index].length,2);
      assert.match(result.prompts[index][0], /完整截图/);
      assert.equal(result.prompts[index][1],'data:image/png;base64,');
    }
    if (checkPreview) assert.match(result.error,/仅预览答案/);
    assert.match(result.summary,/已核对 1 \/ 1 题，失败 0 题/);
    console.log(JSON.stringify(result,null,2));
  } finally {
    clearTimeout(timeout);
    server.close();
    fs.rmSync(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
