# Lens Bench · 实拍、MTF 与点列图复核（2026-12-27）

[实拍与 MTF 在线对照](https://shoval-dev.github.io/lens-bench/imaging.html) · [第一版点列图实验](https://shoval-dev.github.io/lens-bench/) · [第一版完整报告](https://shoval-dev.github.io/lens-bench/evidence/imaging/v1-report.html) · [逐项记录和脚本](evidence/imaging/) · [性能分支](https://github.com/shoval-dev/lens-bench/tree/spot-performance)

本轮基线 `anvcor/lens-bench@acf1510`，第一版 `spot-performance-v1`（`2f93439`）仍可独立审阅。最终提交 `d7e1ad8`。实拍的主要计时在 `1f83ad9` 完成，此后只改了主界面 MTF 的复用逻辑和测试，所有 `js/shot-*` 文件与最终版逐字节相同。新版在线页使用最终版，不把第一版换掉。主页、单文件离线版、处方和着色器都没改。分支是静态站补丁，不是作者的源构建树；合入需在源工程同步并考虑 `vigSig` 的更新。

## 同设备交替测试：用时中位数，单位 ms

Windows x64，Ryzen 7 8845H，Chromium 161.0.8219.4 headless，WebGPU 适配器标识 Lovelace。唯卓仕 35mm F1.2 LAB，Z1，F/1.26。速度为两组中位数之比；括号是新版更快的配对数。不同运行的热状态和后台负载会变化，不宜与旧报告跨轮相除。

|任务|原版 → 新版|比值（胜出 / 配对）|
|---|---:|---:|
|CPU 点列图，3 m，9008766 条，首次|3070.5 → 1668.5|1.84×（4/4）|
|同页再次生成|3044 → 1353|2.25×（4/4）|
|WebGPU，3840×2560，16×，首拍成图|1887.5 → 1217.5|1.55×（5/5）|
|WebGPU，重拍成图|1115.1 → 496|2.25×（5/5）|
|多核 CPU，1080×720，4×，首拍成图|2565.8 → 2566.35|1.00×（3/4）|
|多核 CPU，同种子再渲染|1917 → 1767.05|1.08×（4/4）|
|几何 MTF 全算，32² × 6|26.55 → 25.05|1.06×（14/24）|
|几何 MTF 全算，48² × 31|101.9 → 100.2|1.02×（13/24）|
|衍射 MTF 全算，48² × 31|147.75 → 140.9|1.05×（17/24）|
|48² × 31 只改光路着色，几何|107.9 → 21.1|5.11×（12/12）|
|48² × 31 只改光路着色，衍射|153.6 → 20.85|7.37×（12/12）|

**不要把复用的收益算作 MTF 全算加速。** 全算差距小且波动大。前两行从点击到 Worker done，15 个子线程。实拍 wall 从 `startRender` 到同步绘制完成，不含后续 PNG 和屏幕合成；ms 是后端耗时，包含渐进预览开销，均非纯 GPU kernel 计时。GPU 只在 UI 请求时减少中间帧回读（预览完成后间隔 150 ms），保留首末帧、逐轮计数和全部采样，少做一次最终 ISP；预览可能更稀疏。CPU 只对普通非偏振折射球面缩短分派。MTF 用站点计时，含光路、像差和扇形图，按 20/40/80 cyc/mm 测试，6 或 15 个 Worker；全算每场景先预热 6 对。着色测量为 `layout-chromium` 中 k=4…15，先预热两次全算与两次着色切换，切换波长 / 视场着色。页面版每轮新开两份测试副本，预热较短，适合本机核对，不预期逐毫秒复现。

## 精度、兼容性和边界

- 点列图：全库 1097 份处方 / 5018 结构，焦面三个视场 × 五波长，目标 1024 条 / 格，76234766 条光线中 61972294 个有效落点，命中掩码、有效双精度坐标、存储与统计均无差异；70140/75270 格实际使用了 SIMD。相同的 8 个鱼眼空格没有坐标证据。另有 5 场景 32 次完整生成，528 面板的统计及 RGBA 匹配。是抽样回归，不是全参数或光学模型的物理认证。
- 4K 实拍：三层标板，2 m，圆形光阑，偏振关，种子 1、2 分别配对，10/10 组发射、命中、ISP 前线性 RGB 和最终 RGBA 相同。另测偏振、胸像、单轮、默认逐轮回读、取消重启。CPU 12 线程最终画布相同，归并顺序不确定，原版自比与新旧版比较最大线性通道绝对差均为 1.49e-8（各三次，种子 1）。不承诺 CPU 对 GPU 或跨设备逐位相同。
- MTF：18 组配置，167 行、501 对视场/频率；原始 MTF、光路、扇形图、像差、照度及输出 DOM 匹配。另有 Chromium / Firefox 162.0.1 / WebKit 27.2 各 60 / 40 / 40 对复用与失效检查，含同时改变显示和波长、物距、光圈、离焦、频率、瞄准、网格、视场或模式，以及显式重算。
- 无 Wasm、404、损坏、挂起及 CSP 回退已验；Firefox 和 WebKit 也分别对照了本引擎的 Spot。Debian QEMU + Node 22.14.0 跑了 ARM64、ARMv7 与大端 s390x：前两者 Spot 62/67 格进入 SIMD，后者正常回退；三者分别通过 `test-imaging.cjs --quick`。仅功能模拟，不是 ARM 性能或 Safari 真机证据。未测 Apple Silicon 真机。
- [旧版说明](RESULTS.md)中的纯 JS 取舍仍适用：Spot 可选 Wasm 由 C 源构建，运行不需编译器；严格纯 JS 可取 `03cafe2` 和后续实拍、MTF 的 JS 提交，跳过 SIMD 及其专用测试。建议以各提交为单位审阅。

## 复核

在 gh-pages 目录运行 `python -X utf8 evidence/imaging/audit.py` 汇总已附数据。要重建页面，在有完整历史的克隆中依次运行 `python fixtures.py /path/to/lens-bench`、`python imaging.py /path/to/lens-bench`。测试副本沿用原实验的精简目录、去除访问计数和打赏图片，增加读取完成结果的观察点，选择内置标板，不更改计算公式。`index.html` 仅在本 fork 的 gh-pages 多了入口。

在含上游基线的性能分支根目录运行 `node tools/test-imaging.cjs`、`node tools/test-spot.cjs --raw --full --require-simd`、`node tools/build-spot-simd.mjs --check`（最后一项需要相同 LLVM 工具链）。另将 evidence/imaging 中的 `.cjs` 复制到**空目录**，用 Playwright 1.66.1 和对应浏览器；从性能分支根目录调用，日志按行追加，`PLAYWRIGHT_PATH` 可指向 Playwright 模块。

```sh
node ../run/catalog.cjs
node ../run/spot.cjs
node ../run/browser.cjs 5
node ../run/cpu.cjs
ROUNDS=4 FILE=multi.jsonl node ../run/speed-cpu.cjs
node ../run/gpu-control.cjs
node ../run/main.cjs
PAIRS=24 FILE=final-steady.jsonl node ../run/steady.cjs
node ../run/layout.cjs
ENGINE=firefox node ../run/layout.cjs
ENGINE=webkit node ../run/layout.cjs
POL=1 L=5 N=4096 IT=7 node ../run/slice.cjs
```

`camera` j=0/1 首拍与重拍，2/3 偏振与胸像，4 一次 CPU 附加检查。`multi` 单独做 CPU 成图计时，`cpu` 读取原始色值检查误差。`slices` 为固定切片（单位 ms，原版在前），不代表全流程。各脚本只读取自己的 Git 克隆和测试页面，无数据上报。旧的 GPU Shader 编译耗时及其原生单精度限制仍然存在。
