// Run watch build.
import { watch } from 'rolldown';
import sirv from 'sirv';
import config from '../rolldown.config.ts';

const watcher = watch(config);

watcher.on('event', event => {
  if (event.code === 'BUNDLE_END') {
    console.log('[watch] Bundle built in', event.duration, 'ms');
  }
  if (event.code === 'ERROR') {
    console.error(event.error);
  }
});

// Setup a proxy server (https://github.com/rolldown/repl/blob/-/server/api/proxy/%5B...path%5D.ts)
// to bypass isolated CORS issues (even in localhost). Because @rolldown/browser
// uses shared array buffers across web workers.
import http from 'node:http';
import https from 'node:https';

const sendFile = sirv('.', {
  dev: true,
  setHeaders(res, pathname, stats) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  }
});

const server = http.createServer((req, res) => {
  if (req.url?.startsWith('/api/proxy/')) {
    let path = req.url.slice(10); // path = '/dist/index.js'
    console.log('Proxying', path);
    let url = `https://cdn.jsdelivr.net/npm/@rolldown/browser${path}`;
    let proxyReq = https.request(url, {
      method: req.method,
      headers: {
        'user-agent': 'Rolldown Browser Proxy',
        'accept': 'application/javascript, application/json, text/plain, */*'
      }
    }, async proxyRes => {
      if (proxyRes.statusCode !== 200) {
        res.writeHead(proxyRes.statusCode || 500);
        res.end(`Failed to fetch ${url}: ${proxyRes.statusCode}`);
        return;
      }
      let body = await readText(proxyRes);
      body = body
        .replaceAll(
          `from '@napi-rs/wasm-runtime'`,
          `from 'https://cdn.jsdelivr.net/npm/@napi-rs/wasm-runtime/+esm'`,
        )
        .replaceAll(
          `from '@napi-rs/wasm-runtime/fs'`,
          `from 'https://cdn.jsdelivr.net/npm/@napi-rs/wasm-runtime/fs/+esm'`,
        )
        .replaceAll(
          `import __wasmUrl from './rolldown-binding.wasm32-wasi.wasm?url'`,
          `const __wasmUrl = ${JSON.stringify(new URL('./rolldown-binding.wasm32-wasi.wasm', url).href)}`,
        )
        .replaceAll(
          `const __wasmUrl = new URL('./rolldown-binding.wasm32-wasi.wasm', ${'import.meta'}.url).href`,
          `const __wasmUrl = ${JSON.stringify(new URL('./rolldown-binding.wasm32-wasi.wasm', url).href)}`,
        )
        .replaceAll(
          `from "pathe"`,
          `from "https://cdn.jsdelivr.net/npm/pathe/+esm"`,
        )
        .replaceAll(
          `from "ansis"`,
          `from "https://cdn.jsdelivr.net/npm/ansis/+esm"`,
        );
      res.writeHead(200, {
        ...proxyRes.headers,
        'content-length': Buffer.byteLength(body).toString(),
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      });
      res.end(body);
    });
    req.pipe(proxyReq);
  } else {
    sendFile(req, res);
  }
});

async function readText(stream: NodeJS.ReadableStream) {
  let chunks: Uint8Array[] = [];
  for await (let chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  let text = Buffer.concat(chunks).toString('utf-8');
  return text;
}

server.listen(5112, () => {
  console.log('Listening http://localhost:5112');
});

process.on('SIGINT', () => {
  watcher.close();
  server.close();
});
