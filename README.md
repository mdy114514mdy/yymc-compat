# YYMC 兼容版（Chrome 90–109 / 无 GPU）

YYMC（网页版 Minecraft 自研引擎，游戏本体 51.9 MB）的**兼容分支**，专门对付「浏览器版本不算新」和「没有显卡加速」这两种环境。功能与主线完全一致，只是多了两处保底。

主线仓库：[mdy114514mdy/yymc-mirror](https://github.com/mdy114514mdy/yymc-mirror)（Pages: http://mdy114514mdy.us.ci/yymc-mirror/）

## 这个版本多了什么

### 1. Chrome 90 / 91 的 API 补丁

游戏里用了 30 处 `Array.prototype.at` / `String.prototype.at`，这个 API 要 **Chrome 92** 才有；90/91 打开会在运行时抛 `... is not a function`。这里在 `<head>` 最前面补了标准实现（支持负数下标）。

### 2. 没有 GPU 时的自动降档

启动后读 WebGL 渲染器字符串，命中 `SwiftShader / llvmpipe / basic render / Microsoft basic` 就：

- 自动切「低」画质预设（视距 6、渲染比例 0.75、关云、关光影）
- 页面顶部挂一条可关闭的提示，说明正在软件渲染

### 3. WebGL2 拿不到时不再只是一句「启动失败」

上下文创建改成四级参数回退：`high-performance → default → conservative → 浏览器默认`（有些虚拟机和老驱动会因为 `powerPreference` / `antialias` 直接返回 null）。

四级全失败才报错，并渲染一块诊断面板：四组参数各自的结果、WebGL1 是否可用及其 `GL_RENDERER`、按顺序的处理步骤，外加**复制报告**按钮。

## 本地跑

```bash
python -m http.server 8123
# 打开 http://127.0.0.1:8123/
```

别用 `file://` 双击——游戏里有 `new Worker(blob:)`，origin 为 null 时 worker 全废。

## 结构

```
index.html                 横屏壳 → game/OpusMC.v6.html
game/OpusMC.v6.html        游戏本体（51.9 MB，已含上面三处改造）
tools/patch_software_compat.py   Chrome 90 的 .at 补丁 + 软件渲染降档（幂等）
tools/patch_gl2_fallback.py      WebGL2 四级回退 + 诊断面板（幂等）
favicon.*                  图标
```

两个脚本都是幂等的，可对原始本体重放：`python tools/patch_*.py`。

## 实测（2026-12-09，无头 Chrome 152）

| 用例 | 做法 | 结果 |
|---|---|---|
| 模拟 Chrome 90 | 页面脚本前 `delete Array.prototype.at` / `String.prototype.at` | 补丁兜住，`[1,2].at(-1)===2`；一路加载到标题画面，**0 个未捕获异常** |
| 模拟无 GPU | 伪造 `UNMASKED_RENDERER_WEBGL` 为 SwiftShader | 提示条出现，预设自动 `low`（renderDist 6 / resScale 0.75） |
| 第一组参数失败 | 让 `powerPreference:'high-performance'` 返回 null | 回退到 `default` 成功，正常进标题 |
| 四组全失败 | 全部返回 null | 诊断面板出现，报告里四行都是「失败」，WebGL1 那行带真实渲染器 |

## 边界

- 这里是「能不能进得去」，不是「跑得多流畅」。软件渲染帧率个位数是常态。
- 仍然要求浏览器**能给出 WebGL2**。Chrome 90–109 在无 GPU 时由 SwiftShader 提供 WebGL2，所以成立；Win7 的 Edge 109 之类给不出 WebGL2 的环境，本版本只会给出诊断面板，不会变出渲染能力。
- 游戏内容版权归原作者「土豆味小哲」；Minecraft 素材归 Mojang / Microsoft。

## WebGL1 回退：做到哪一步了（2026-12-09 实测）

`tools/gl1shim.js` 是回退垫片：`getContext('webgl2')` 失败时退到 `webgl`，并补齐 `createVertexArray`（走 `OES_vertex_array_object`）、`drawElementsInstanced`、`drawBuffers`，编译前把 GLSL 300 es 机械降级成 100。

在 `--disable-webgl2` 的 Chrome 里实测的结果：

- 上下文回退**成功**（`__YYMC_GL1 === true`）
- 30 段着色器里 **13 段可机械转换**
- **第一堵墙**：`ERROR: 0:4: 'a_tex' : syntax error` —— 顶点属性用的是 `uvec2 a_tex`（纹理层号），WebGL1 没有整数顶点属性
- 其余阻塞：`flat` 限定符 10 处、`uint` 9 处、`sampler2DArray` 5 处、`texelFetch` 2 处

也就是说：**回退的架子通了，但纹理系统要重做**（整数属性 → float 编码；纹理数组 → 图集或按页拆 draw），这不是改几句 shader 能完成的。

审计明细见 `docs_webgl1_audit.json`。
