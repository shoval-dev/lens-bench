# Spot：WebGPU 混合精度复测

[三路对照](https://shoval-dev.github.io/lens-bench/gpu.html) · [交互演示](https://shoval-dev.github.io/lens-bench/runs/preview.html) · [GPU 首版提交](https://github.com/shoval-dev/lens-bench/commit/c1a18e7cda75ff6bed436e0810a20a6d2c1611d1) · [RMS 修正和扩展测试](https://github.com/shoval-dev/lens-bench/commit/9cff978252d22055ee5d3545733a8b28550d72bd) · [原始记录](evidence/spot-gpu/)

以 `anvcor/lens-bench@acf1510` 的 JavaScript 作数值参照，比较该版本的 WebGPU 与 `shoval-dev/lens-bench@9cff978`。只讨论点列图，不把实拍的渲染优化或 CPU SIMD 算作 GPU 提速。此前的 [V1](RESULTS.md)、[V2](IMAGING.md) 和[旧演示](https://shoval-dev.github.io/lens-bench/runs/preview-v2.html) 仍可查看。V2 原历史保留在 `spot-performance-v2`，与整理后的 `23f5e71` 同一 Git tree。

## 本机表现

Windows x64，Playwright Chromium 161.0.8219.4，硬件 WebGPU（本机高性能适配器探测为 NVIDIA Lovelace），页面报告 8 个逻辑核，不是 OS 绑核。两套 GPU 均使用默认 `requestAdapter()`，没有分别锁定适配器。唯卓仕 AF 35mm F1.2 LAB、无限远、目标 600 µm、6 视场 × 5 波长 × 2 行、每格每波长 10 万、400 px，实际 6,005,832 条。4 轮正反交替，每轮每版在新页面连续生成 3 次。浏览器与驱动缓存没有清空，不代表完全冷启动；也未单独测量编译耗时。

|点击生成至 Worker 消息，中位数|原版 GPU|混合版|原版 / 混合版|
|---|---:|---:|---:|
|首次完成（各 4 次）|3254.5 ms|540.5 ms|6.02×|
|首次收到第一格（各 4 次）|3106.5 ms|501.5 ms|6.19×|
|重复完成（各 8 次）|143.5 ms|65.5 ms|2.19×|

不含页面初载、最后的屏幕合成或事后的像素读取。首次包含 Worker 载入、编译、物距搜索与出图；原版首格没有完整统计标签，混合版首格已复核。小任务未必值得启动 GPU。网页对照用真实可见 CPU 并行度，和此处的本机脚本不必得到相同耗时。

|同一标准场景，相对原版 JS|原版 GPU|混合版|
|---|---:|---:|
|焦前物距（JS：1577.498167 mm）|1577.596452 mm|1577.498167 mm|
|外径 D 最大绝对差|0.073825 µm|0.0013163 µm|
|RMS 最大绝对差|0.010259 µm|0.001351 µm|
|透过率 T 最大绝对差|4.38×10⁻⁸ 以下|0|
|每次与 JS 显示不一致的读数|2 / 36|0 / 36|

物距搜索也从 GPU 算法换回与原版 JS 相同的算法，差异不能全部归因于舍入。每次有 25 条临界光线由 CPU 重算，不含常规抽检。**显示一致不等于逐条光线、浮点结果或像素完全相同，更不证明实物模型准确。**

## 覆盖与限制

- 13 组中有 10 组实际走混合精度，124 格、372 个 D/RMS/T 显示值均与原版 JS 一致；未取整的最大绝对差：D 0.001329 µm 以下，RMS 0.004142 µm 以下，T 为 0。物距对象与光线总数一致。覆盖唯卓仕 35（标准、30 万 × 8 视场、1 m 主波长）、索尼 FE 12–24、FE 16–35 II、Otus 55、佳能 EF 50/1.8 STM、尼康 Z 50/1.8 S、Z 58/0.95 Noct、Z 100–400。未遍历全镜库，也没有在移动 GPU 或所有驱动上复测。
- 增测 Noct 时发现一格 RMS 从 199.4960 µm 变成 199.5003 µm，会导致整数显示从 199 变成 200。现在距取整分界不超过 0.01 µm 时，CPU 重新追迹该格整个主波长；若 RMS 绝对差大于 0.05 µm 或 T 不一致，则整张回退。这是经验保护，不是数学误差上界。10 组中有 4 格触发主波长重算，标准场景未触发。**精度保护有耗时**：30 万档本机单次 1251 ms，早期未加此项检查时为 605 ms；这不是配对基准。
- 索尼 8–14 鱼眼、FE 600/4 的 5 万和 30 万档共三组走 CPU，不算 GPU 成绩。后两组未通过外径候选复核，未放宽阈值。另注入资源 404、非法着色器、第二行抽检错误、卡住的初始化；四项都整张回退，最终统计及含文字的 RGBA 摘要与原版 JS 一致。不要把这项断言套用到正常的 GPU 成图。
- 本机 [f64 编译探测](evidence/spot-gpu/f64.json) 返回 `unresolved type 'f64'`。新实现没有模拟或声称原生 GPU 双精度。CPU 双精度计算各行物距、主光线和瞄准表，GPU 以单精度使用打包数据，一次光学调度完成采样、插值/重瞄准、折射与投影。CPU 将被标记的孔径边界、临界折射和可疑求交按原始格点重算，按 FP32 写回，之后再归约及栅格化。每格待复算超过 1024 条时整图回退。
- 每格每波长从实际网格分层抽检 64 个位置；检查通光状态及坐标（偏差上限 `min(0.05, max(0.001, 0.002 × D))` µm），双精度复核外径极值和接近并列的候选，合并 64 份中心化统计量。抽检可能遗漏未标记光线，特别是孔径、全反射边界或排序很接近的极值。对细微差异敏感时使用默认 CPU 追迹；它仍沿用原版 FP32 落点存储。

## 复现

在性能分支根目录使用 Playwright + 支持硬件 WebGPU 的 Chromium。若未在当前项目中安装 Playwright，可设置 `PLAYWRIGHT_PATH` 指向其模块。按顺序运行，不同时跑两项计时。

```sh
SPOT_ROUNDS=4 SPOT_REPEAT=3 node tools/bench-spot.cjs --gpu
node tools/bench-spot.cjs --gpu --matrix
node tools/bench-spot.cjs --gpu --faults
```

PowerShell 设置轮数用 `$env:SPOT_ROUNDS='4'; $env:SPOT_REPEAT='3'`。原始文件依次为 [final-ab.jsonl](evidence/spot-gpu/final-ab.jsonl)、[final-matrix.jsonl](evidence/spot-gpu/final-matrix.jsonl)、[final-faults.jsonl](evidence/spot-gpu/final-faults.jsonl)。首行是运行环境；脚本的 `labels` 是单次生成时三种显示读数中不同的数量，`refined` 是每次由 CPU 复算的临界光线数。测试页导出的 JSON 另含各格详细数值。

`primaryReplays` 为主波长重算的格数。未带 `final-` 前缀的三份记录来自较早的 `c1a18e7`，请勿合并统计。
