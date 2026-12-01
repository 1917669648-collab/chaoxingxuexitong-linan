const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const files = {
  '/exam-ans/mooc2/exam/local-practice': ['practice.html', 'text/html; charset=utf-8'],
  '/chaoxing-exam-local.user.js': ['../local/chaoxing-exam-local.user.js', 'text/javascript; charset=utf-8'],
};
http.createServer((req, res) => {
  const file = files[req.url];
  if (req.method !== 'GET' || !Array.isArray(file)) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(__dirname, file[0]), (error, body) => {
    if (error) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' }).end(body);
  });
}).listen(18765, '127.0.0.1', () => {
  console.log('http://127.0.0.1:18765/exam-ans/mooc2/exam/local-practice');
});
