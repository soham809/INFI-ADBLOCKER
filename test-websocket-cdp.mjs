import http from 'node:http';
import { WebSocket } from 'ws';

function json(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const url = new URL(`http://127.0.0.1:9222${path}`);
    const socket = http.request({
      hostname: '127.0.0.1',
      port: 9222,
      path: `/${url.pathname}${url.search}`,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data ? Buffer.byteLength(data) : undefined
      }
    }, (res) => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch { resolve(buf); }
      });
    });
    socket.on('error', reject);
    if (data) socket.write(data);
    socket.end();
  });
}

async function main() {
  console.log('Waiting for CDP /json...');
  for (let i = 0; i < 30; i++) {
    try {
      const pages = await json('GET', '/json');
      if (Array.isArray(pages) && pages.length) break;
    } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  const pages = await json('GET', '/json');
  const ytPage = pages.find(p => p.url && p.url.toLowerCase().startsWith('https://www.youtube.com/shorts'));
  if (!ytPage) {
    console.log('YouTube Shorts page not found. Pages:');
    pages.forEach(p => console.log((p.type||'').padEnd(10), (p.url||'').slice(0,100)));
    return;
  }
  const wsUrl = ytPage.webSocketDebuggerUrl;
  console.log('Found Shorts page id:', ytPage.id);
  console.log('WebSocket URL:', wsUrl);

  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.on('open', r));
  let id = 1;
  const send = async (method, params={}) => {
    return new Promise((resolve, reject) => {
      const msgId = id++;
      ws.send(JSON.stringify({ id: msgId, method, params }));
      const handler = (evt) => {
        let m;
        try { m = JSON.parse(evt.data); } catch { return; }
        if (m && m.id === msgId) {
          ws.off('message', handler);
          resolve(m);
        }
      };
      ws.on('message', handler);
      setTimeout(() => {
        ws.off('message', handler);
        reject(new Error('send timed out: ' + method));
      }, 10000);
    });
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  function evaljs(expr) {
    return send('Runtime.evaluate', {
      expression: expr,
      includeCommandLineAPI: true
    }).then(r => r.result.value);
  };

  console.log('--- Extension integrity ---');
  const ext = await evaljs(`
    (function() {
      var parts = [];
      if (typeof chrome === 'object' && chrome && chrome.runtime && chrome.runtime.id) {
        parts.push('ext_id=' + chrome.runtime.id);
      } else {
        parts.push('ext_id=MISSING');
      }
      try {
        var bg = chrome.runtime.getBackgroundPage();
        if (bg && bg.document) {
          var scripts = bg.document.getElementsByTagName('script');
          var found = false;
          for (var i = 0; i < scripts.length; i++) {
            var src = scripts[i].src || '';
            var text = scripts[i].textContent || '';
            if (src.indexOf('background.js') !== -1 || text.indexOf('background.js') !== -1) {
              parts.push('bg_script=background.js');
              found = true;
              break;
            }
          }
          if (!found) parts.push('bg_script=not-found');
        } else {
          parts.push('bg_page=unreachable');
        }
      } catch (e) {
        parts.push('bg_page=error:' + e.message);
      }
      return parts.join('\\n');
    })()
  `);
  console.log('Result:', ext);

  ws.close();
  console.log('Done.');
}

main().catch(e => { console.error('Failed:', e); process.exit(1); });
