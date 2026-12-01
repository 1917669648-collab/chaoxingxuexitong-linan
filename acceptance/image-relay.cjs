const http = require('node:http');
const { Readable } = require('node:stream');

const address = '127.0.0.1';
const port = 18766;
const maxBytes = 2_000_000;
const route = /^\/question-image(\/star[0-9]+\/[a-f0-9]{32}\/origin\.(?:png|jpe?g|gif|webp))$/i;

async function serveImage(req, res) {
  const match = req.url.match(route);
  if (req.method !== 'GET' || req.headers.host !== address + ':' + port ||
      req.headers['x-chaoxing-image'] !== '1' || !match) {
    res.writeHead(404).end();
    return;
  }

  try {
    const image = await fetch('https://p.cldisk.com' + match[1], {
      headers: { referer: 'https://mooc1.chaoxing.com/' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const type = image.headers.get('content-type')?.split(';')[0].trim();
    if (!image.ok || !image.body || !/^image\/(?:png|jpeg|gif|webp)$/i.test(type ?? '') ||
        Number(image.headers.get('content-length')) > maxBytes) {
      await image.body?.cancel();
      res.writeHead(502, { 'X-Image-Status': String(image.status) }).end();
      return;
    }

    let size = 0;
    const chunks = [];
    for await (const chunk of Readable.fromWeb(image.body)) {
      size += chunk.length;
      if (size > maxBytes) {
        res.writeHead(502).end();
        return;
      }
      chunks.push(chunk);
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(Buffer.concat(chunks));
  } catch (error) {
    res.writeHead(error.name === 'TimeoutError' ? 504 : 502).end();
  }
}

http.createServer(serveImage).listen(port, address);
