# WebGL1 后端：架构结论与进度

## 关键发现（省掉一大块工作）

顶点属性 `a_tex` 是 **两个 UNSIGNED_SHORT**（层号、叠加层号，偏移 20），`a_anim` 是 UNSIGNED_BYTE（偏移 30）。
WebGL1 的 `gl.vertexAttribPointer(..., gl.UNSIGNED_SHORT, false, ...)` 会把整数**直接转成 float 传进着色器**——
所以**顶点缓冲完全不用改**，只要把 `vertexAttribIPointer` 换成 `vertexAttribPointer`、shader 里按 float 用。

纹理侧：现在是 `TEXTURE_2D_ARRAY`，每层 16×(16*F)（F=动画帧数），用 `texStorage3D` + `texSubImage3D` 上传。
改成一张 2D 图集：按 `cols` 列排布，着色器里 `mod/floor` 算偏移（GLSL 100 可用，不需要动态索引）。

## 改动面

| 位置 | 改什么 |
|---|---|
| `Renderer` 纹理创建（约 539 / 617 行） | `texStorage3D`→`texImage2D` 图集；`texSubImage3D`→把每层拷进图集对应格 |
| 绑定处（1655 / 1907） | `TEXTURE_2D_ARRAY`→`TEXTURE_2D` |
| 顶点属性（740 / 746 / 757） | `vertexAttribIPointer`→`vertexAttribPointer` |
| 31 段 shader | `sampler2DArray`→`sampler2D`+偏移函数；`uint/uvec`→`float`；`flat`→普通 varying（片元里 round）；`texelFetch`→`texture2D` |

## 当前进度（2026-12-09）

`tools/gl1/compile_test.mjs`：把源码里的 31 段着色器按规则降级，然后在**真实 WebGL1 上下文**里逐个编译。

第一次结果：**5 / 31 通过**。失败原因已经归好类，全是机械问题：

1. `0u` 这类无符号字面量（GLSL 100 不认）
2. `out vec4 o; o = ...` → 声明被删了但赋值没改，要变成 `gl_FragColor =`
3. `vec2[](...)` 数组构造器（GLSL 100 不支持）
4. 少数着色器是**模板字符串拼出来的**（源码里带 `${...}`），静态降级不了，要按运行时参数生成两套

## 下一步

1. 修降级器的三类问题 → 目标 31/31 全部编译通过（这一步不碰引擎，可离线验证）
2. 图集改造（纹理创建 + 上传 + 绑定 + 着色器偏移函数）
3. `vertexAttribIPointer` → `vertexAttribPointer`
4. `--disable-webgl2` 下跑起来，截图与 WebGL2 版本逐像素比对
