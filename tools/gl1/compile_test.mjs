// 把 GLSL 300 es 机械降到 100，并在真实 WebGL1 上下文里逐个编译，报告失败原因
import fs from 'node:fs';

const SRC = 'E:/deepseek/_deploy/yymc-mirror/game/OpusMC.v6.html';
const DBG = 'http://127.0.0.1:9223';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const s = fs.readFileSync(SRC, 'utf8');
const shaders = [];
for (let i = s.indexOf('#version 300 es'); i >= 0; i = s.indexOf('#version 300 es', i + 1)) {
  const end = s.indexOf('`', i);
  if (end > 0 && end - i < 9000) shaders.push({ src: s.slice(i, end), kind: s.slice(i, end).includes('gl_Position') ? 'vs' : 'fs' });
}

function convert(src, kind) {
  let t = src.replace('#version 300 es', '');
  t = t.replace(/layout\s*\(location\s*=\s*\d+\)\s*/g, '');
  t = t.replace(/precision\s+highp\s+sampler2DArray\s*;/g, 'precision highp float;');
  t = t.replace(/uniform\s+sampler2DArray\s+(\w+)\s*;/g, 'uniform sampler2D $1;');
  t = t.replace(/\bflat\s+out\s+uint\b/g, 'varying float');
  t = t.replace(/\bflat\s+in\s+uint\b/g, 'varying float');
  t = t.replace(/\bflat\s+(out|in)\s+/g, '$1 ');
  t = t.replace(/\buvec2\b|\buvec3\b|\buvec4\b/g, 'vec2');
  t = t.replace(/\bout\s+vec4\s+(\w+)\s*;/g, '');
  if (kind === 'vs') t = t.replace(/\bin\s+/g, 'attribute ').replace(/\bout\s+/g, 'varying ');
  else t = t.replace(/\bin\s+/g, 'varying ').replace(/\bout\s+vec4\s+/g, '');
  t = t.replace(/\buint\b/g, 'float');
  t = t.replace(/(?<![\w.])texture\s*\(/g, 'texture2D(');
  // 着色器里对整数的位运算/取整写法，先粗处理
  t = t.replace(/\bvec2\s*\(\s*float\s*\(\s*(\w+)\s*\)\s*\)/g, 'vec2($1)');
  return t;
}

const payload = shaders.map((sh, i) => ({ i, kind: sh.kind, src: convert(sh.src, sh.kind) }));

const list = await (await fetch(DBG + '/json/list')).json();
const t = list.find(x => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const w = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (m, p = {}) => new Promise(res => { const i = ++id; w.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
await send('Runtime.enable');

const expr = `(function(list){
  var c = document.createElement('canvas');
  var gl = c.getContext('webgl');
  if (!gl) return 'no webgl1';
  var out = [];
  for (var k = 0; k < list.length; k++) {
    var it = list[k];
    var sh = gl.createShader(it.kind === 'vs' ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
    gl.shaderSource(sh, it.src);
    gl.compileShader(sh);
    var ok = gl.getShaderParameter(sh, gl.COMPILE_STATUS);
    var log = ok ? '' : String(gl.getShaderInfoLog(sh) || '').split('\\n').slice(0, 2).join(' / ');
    out.push({ i: it.i, kind: it.kind, ok: !!ok, log: log.slice(0, 160) });
    gl.deleteShader(sh);
  }
  return JSON.stringify(out);
})(${JSON.stringify(payload)})`;

const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
const res = JSON.parse(r.result.result.value || '[]');
const bad = res.filter(x => !x.ok);
console.log('着色器总数', res.length, '编译通过', res.length - bad.length, '失败', bad.length);
for (const b of bad.slice(0, 8)) console.log(' FAIL shader', b.i, b.kind, '|', b.log);
ws.close();
