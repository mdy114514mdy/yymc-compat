#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""chrome90-software 分支的补丁：
① 给 Chrome 90/91 补 Array/String.prototype.at（92 起才有，游戏里用了 30 处）
② 记录第一个 webgl2 上下文，启动后读渲染器字符串；检测到软件渲染（SwiftShader / basic render）
   就强制「低」画质预设并在页面上挂一条提示，免得用户以为卡死了

用法：python tools/patch_software_compat.py [--check]
幂等：标记 __yymcCompat 已在文件里就直接退出。
"""
import io
import os
import shutil
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET = os.path.join(ROOT, 'game', 'OpusMC.v6.html')
MARK = '__yymcCompat'

BLOCK = """<script>
/* ==== chrome90-software compatibility shims (branch: chrome90-software) ==== */
(function () {
  var mark = '__yymcCompat';
  if (window[mark]) return;
  window[mark] = 1;

  // Array.prototype.at / String.prototype.at (Chrome 92+)
  if (!Array.prototype.at) {
    try {
      Object.defineProperty(Array.prototype, 'at', {
        configurable: true, writable: true,
        value: function (i) {
          var n = this.length >>> 0, k = Math.trunc(i) || 0;
          if (k < 0) k += n;
          return (k < 0 || k >= n) ? undefined : this[k];
        }
      });
    } catch (e) {}
  }
  if (!String.prototype.at) {
    try {
      Object.defineProperty(String.prototype, 'at', {
        configurable: true, writable: true,
        value: function (i) {
          var s = String(this), n = s.length, k = Math.trunc(i) || 0;
          if (k < 0) k += n;
          return (k < 0 || k >= n) ? undefined : s.charAt(k);
        }
      });
    } catch (e) {}
  }

  // keep the first webgl2 context so we can read the renderer later
  var og = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type) {
    var c = og.apply(this, arguments);
    if (c && type === 'webgl2' && !window.__gl2) window.__gl2 = c;
    return c;
  };

  function banner(text) {
    if (document.getElementById('yymc-sw-note')) return;
    var d = document.createElement('div');
    d.id = 'yymc-sw-note';
    d.style.cssText = 'position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:2147483646;' +
      'max-width:92vw;padding:8px 40px 8px 12px;border-radius:8px;background:rgba(20,26,20,.92);' +
      'border:1px solid rgba(217,164,65,.6);color:#e8efe5;font:12px/1.5 -apple-system,"Microsoft YaHei",sans-serif;' +
      'text-align:center';
    d.innerHTML = '没有 GPU 加速，正在用软件渲染（' + text + '）。已自动切到最低画质，帧率仍然会很低。' +
      '<span id="yymc-sw-x" style="position:absolute;right:10px;top:6px;cursor:pointer;color:#93a08d">✕</span>';
    document.body.appendChild(d);
    d.querySelector('#yymc-sw-x').onclick = function () { d.remove(); };
  }

  function check() {
    try {
      var gl = window.__gl2;
      if (!gl) return;
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      var r = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      if (!/swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(r)) return;
      window.__yymcSoftwareRenderer = r;
      var g = window.game;
      if (g && g.settings && g.settings.preset !== 'low' && typeof applyPreset === 'function') {
        try {
          applyPreset(g, 'low');
          if (g.saveSettings) g.saveSettings();
          if (g.applySettings) g.applySettings();
        } catch (e) {}
      }
      banner(r.replace(/^ANGLE \\((.*?)\\)$/, '$1').slice(0, 48));
    } catch (e) {}
  }
  var tries = 0;
  function poll() {
    tries++;
    if (window.__gl2) check();
    if (!window.__yymcSoftwareRenderer && tries < 45) setTimeout(poll, 800);
  }
  if (document.readyState === 'complete') setTimeout(poll, 600);
  else window.addEventListener('load', function () { setTimeout(poll, 600); });
})();
</script>
"""


def main():
    check = '--check' in sys.argv
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    html = io.open(TARGET, encoding='utf-8', newline='').read()
    if MARK in html:
        print('已打过软件渲染兼容补丁，跳过')
        return 0
    crlf = '\r\n' in html
    block = BLOCK.replace('\n', '\r\n') if crlf else BLOCK

    anchor = '<head>'
    if html.count(anchor) != 1:
        print('锚点 <head> 命中 %d 次' % html.count(anchor))
        return 2
    at = html.index(anchor) + len(anchor)
    # 跳过紧跟的换行，插在 head 里的第一个元素位置
    while at < len(html) and html[at] in '\r\n':
        at += 1
    html = html[:at] + block + html[at:]

    print('插入 +%d 字节%s' % (len(block.encode('utf-8')), '（未写入）' if check else ''))
    if check:
        return 0
    bak = os.path.join(os.path.dirname(ROOT), '_tmp', 'OpusMC.v6.%s.compat.bak' % time.strftime('%Y%m%d-%H%M%S'))
    shutil.copy2(TARGET, bak)
    io.open(TARGET, 'w', encoding='utf-8', newline='').write(html)
    print('已写入（备份 %s）' % bak)
    return 0


if __name__ == '__main__':
    sys.exit(main())
