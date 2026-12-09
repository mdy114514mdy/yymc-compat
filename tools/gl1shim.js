/* ==== js/gl1shim.js ==== */
'use strict';

// ---------------------------------------------------------------------------
// WebGL1 兜底实验（未完工）：webgl2 拿不到时退回 webgl1，并尽量把 WebGL2 的用法垫平：
//   · getContext('webgl2') 失败 → getContext('webgl')，标记 __YYMC_GL1
//   · createVertexArray / bindVertexArray → OES_vertex_array_object
//   · shaderSource 时把 GLSL 300 es 机械降级成 100
//   · drawElementsInstanced → ANGLE_instanced_arrays（本项目没用，留着兜底）
// 仍然缺的：整数顶点属性（uvec2/uint）、纹理数组（sampler2DArray）、texelFetch、flat 限定符
// —— 这几样 WebGL1 没有等价物，必须在 mesher/纹理打包层解决，当前会在编译或绑定处停下。
// ---------------------------------------------------------------------------
(function () {
  var og = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opt) {
    if (type === 'webgl2') {
      var gl2 = null;
      try {
        gl2 = og.call(this, 'webgl2', opt);
      } catch (e) {}
      if (gl2) return gl2;
      // 退到 WebGL1
      var gl1 = null;
      try {
        gl1 = og.call(this, 'webgl', opt) || og.call(this, 'experimental-webgl', opt);
      } catch (e) {}
      if (!gl1) return null;
      window.__YYMC_GL1 = true;
      return shim(gl1);
    }
    return og.apply(this, arguments);
  };

  function shim(gl) {
    if (gl.__shimmed) return gl;
    gl.__shimmed = true;

    var vaoExt = gl.getExtension('OES_vertex_array_object');
    var instExt = gl.getExtension('ANGLE_instanced_arrays');

    var vao = vaoExt ? vaoExt.createVertexArrayOES.bind(vaoExt) : function () { return {}; };
    gl.createVertexArray = function () { return vao(); };
    gl.bindVertexArray = function (v) {
      if (!vaoExt) return;
      if (v) vaoExt.bindVertexArrayOES(v); else vaoExt.bindVertexArrayOES(null);
    };
    gl.deleteVertexArray = function (v) { if (vaoExt && v) vaoExt.deleteVertexArrayOES(v); };

    if (!gl.drawElementsInstanced && instExt) {
      gl.drawElementsInstanced = function (mode, count, type, offset, n) {
        instExt.drawElementsInstancedANGLE(mode, count, type, offset, n);
      };
    }
    // WebGL1 的 drawBuffers 扩展（MRT 兜底）
    if (!gl.drawBuffers) {
      var dbExt = gl.getExtension('WEBGL_draw_buffers');
      if (dbExt) gl.drawBuffers = function (arr) { dbExt.drawBuffersWEBGL(arr); };
    }

    // GLSL 300 es -> 100（只在编译前处理源码）
    var ogSource = gl.shaderSource;
    gl.shaderSource = function (sh, src) {
      if (window.__YYMC_GL1 && typeof src === 'string' && src.indexOf('#version 300 es') >= 0) {
        src = downgrade(src);
      }
      return ogSource.call(gl, sh, src);
    };
    return gl;
  }

  function downgrade(src) {
    var bad = [];
    if (/sampler2DArray/.test(src)) bad.push('sampler2DArray');
    if (/texelFetch\(/.test(src)) bad.push('texelFetch');
    if (/\buvec[234]\b/.test(src)) bad.push('uvec');
    if (/\bflat\s+/.test(src)) bad.push('flat');
    if (bad.length) {
      try {
        console.warn('[YYMC] WebGL1 下无法处理:', bad.join(', '));
      } catch (e) {}
      window.__YYMC_GL1_BLOCKED = bad;
    }
    var out = src.replace('#version 300 es', '');
    out = out.replace(/layout\s*\(location\s*=\s*\d+\)\s*/g, '');
    out = out.replace(/\bout\s+vec4\s+\w+\s*;/g, '');
    out = out.replace(/\bin\s+/g, 'attribute ');
    out = out.replace(/\bout\s+/g, 'varying ');
    out = out.replace(/(?<![\w.])texture\s*\(/g, 'texture2D(');
    return out;
  }
})();
