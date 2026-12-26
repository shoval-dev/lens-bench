# Spot WebGPU 独立补丁复测 · b97ec5a

[在浏览器中对照三种引擎](https://shoval-dev.github.io/lens-bench/gpu-pr.html?v=b97ec5a) · [上游基线](https://github.com/anvcor/lens-bench/commit/acf1510bf7773b54cdc80e9a75913db7cd4389d6) · [独立提交](https://github.com/shoval-dev/lens-bench/commit/b97ec5a18925d38bd5eb4b4755d158a8da81b728) · [独立 WGSL](spot-webgpu.wgsl)

这组结果来自只应用 Spot 补丁的测试副本，Git tree 为 `d91321c86a1963561841dd776d404e9cc1de80d0`，与提交 `b97ec5a` 一致。没有使用 `spot-performance` 的其他优化。WGSL 从 `js/spot-webgpu-shader.js` 中原样提取，方便审阅和同步到源工程。上一级目录的 `final-*` 是完整性能分支的结果，不用于下表。

## 时间与误差

[计时记录](ab.jsonl) · Windows x64，Playwright Chromium 161.0.8219.4，启用 GPU，未指定适配器。页面的 `navigator.hardwareConcurrency` 设为 8，不是 OS 绑核。唯卓仕 AF 35mm F1.2 LAB，无限远、目标 600 µm、6 视场 × 5 波长 × 2 行、每格每波长 10 万档、400 px，实际 6,005,832 条。每轮每版新开页面，先生成一次再重复两次。四轮正反交替，未清浏览器或驱动缓存。统计点击至 Worker `done`，不含页面加载、最终屏幕合成和事后画布读取；不是纯着色器编译时间。

|中位数|上游 WebGPU|独立补丁|比值|
|---|---:|---:|---:|
|首次，各 4 个样本|3365.5 ms|519.5 ms|6.48×|
|重复，各 8 个样本|149 ms|65 ms|2.29×|

[13 组数值复测](matrix.jsonl) 使用上游 JS 作参照。10 组由 GPU 完成，124 格共 372 个 D、RMS、T 显示值一致，未取整最大绝对差分别为 0.00132846 µm 以内、0.00414113 µm 以内、0。其余 3 组（索尼 8–14 鱼眼、FE 600/4 的 5 万及 30 万档）回退 JS，不算 GPU 样本。[故障注入](faults.jsonl) 覆盖资源缺失、WGSL 错误、第二行抽检异常及初始化卡住；脚本断言回退后的统计及各画布 RGBA 摘要与上游 JS 一致。正常 GPU 输出没有逐光线或逐像素一致性保证，结果不能外推到其他硬件。

每个 JSONL 的首行记录环境及基线 `rev`，后续每行一个场景。`base` 是上游 WebGPU，`mixed` 是补丁，实际引擎见 `engine` 与 `fallback`。`ms` 为总耗时，`delta` 和 `labels` 分别是相对上游 JS 的最大绝对差和按显示精度比较的差异个数。`refined` 不含常规抽检；`primaryReplays` 是额外复算主波长的格数。

## 复现

网页提供两款镜头的预设，用设备实际可见的并行度。选择“标准”、4 轮、首次 + 2 次重复可对照上面的工作量；网页每轮都运行上游 JS，命令行使用一次 JS 基准。网页只缩减镜头目录、去除访问统计和打赏图片、修改静态资源路径并禁止索引。生成脚本 [gpu-pr.py](../../../gpu-pr.py) 逐一比对上游和补丁使用的脚本及镜头文件与对应 Git 对象。

命令行需 Node.js、Git、Playwright 和它对应的 Chromium。使用包含上述两个提交及上游基线的 fork 完整克隆，切到 `b97ec5a18925d38bd5eb4b4755d158a8da81b728`，将[固定版本的测试脚本](https://github.com/shoval-dev/lens-bench/blob/9cff978252d22055ee5d3545733a8b28550d72bd/tools/bench-spot.cjs) 单独放在 `tools/bench-spot.cjs`。脚本通过 `git show` 读取上游文件，只需以下 GPU 模式。示例为 POSIX shell：

```sh
export SPOT_ROUNDS=4 SPOT_REPEAT=3
node tools/bench-spot.cjs --gpu
node tools/bench-spot.cjs --gpu --matrix
node tools/bench-spot.cjs --gpu --faults
```

如模块不在项目依赖目录，可通过 `PLAYWRIGHT_PATH` 指向本机 Playwright 模块。脚本需要可用的 WebGPU 设备；网页的导出 JSON 还包含浏览器 UA，分享前可自行检查。
