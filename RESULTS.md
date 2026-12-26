# Spot CPU 加速 · 作者审阅说明

**基线** `acf1510bf7773b54cdc80e9a75913db7cd4389d6`，测试日期 2026-12-27。只改静态站的 Spot CPU 分支。`index.html`、`standalone.html`、README、GPU 着色器、WebGPU 路径、处方和其他光学功能不在补丁里。默认选项仍是 JavaScript。当前仓库是发布产物，合并前应把对应改动移植到作者的构建源，并随静态站发布 `js/spot-simd.wasm`；原单文件版保持原样。

## JS 实现与可选模块的边界

[在自己的浏览器中复测](https://shoval-dev.github.io/lens-bench/) · [性能分支](https://github.com/shoval-dev/lens-bench/tree/spot-performance) · [原始记录](./evidence/)

上游 README 的“全部计算在本机 JS 完成，没有后端”对第一个提交仍然成立。完整候选仍然全部在本机运行，不需要后端、扩展、原生程序或用户安装编译器，但它**不是纯 JS**：选择 JavaScript 生成点列图时会自动尝试同源 Wasm，支持的光线使用两路双精度追迹。没有另加界面开关。若需要保持严格纯 JS，可以只采纳第一个提交。不要只删 C 却保留不可审阅的二进制。

这个仓库按上游 PUBLISH.md 是站点产物。合入源构建时，除复制模块外还要留意 README 所述的 `vigSig` 依赖 `src/optics.js` 哈希；本次未重生成任何镜头 JSON。若接受完整方案，建议作者将说明改为“计算在本机浏览器完成，无后端。CPU 点列图使用 JS 多线程，可选 Wasm SIMD 双精度加速，无法使用时回退 JS。”

## 建议按顺序审阅

1. [03cafe2](https://github.com/shoval-dev/lens-bench/commit/03cafe2)：仅 `js/app.js`，+12/−7。每轮每个子线程只送一次处方；已有 CPU 线程池短期复用，15 秒空闲释放，停止仍立即终止；用 Float64Array 数值排序和颜色端点短路，保持原分位及颜色。可单独采用，不依赖 Wasm。
2. [32e4c03](https://github.com/shoval-dev/lens-bench/commit/32e4c03)：基于首个提交。在生成 CPU 点列图时才开始获取 2,650 字节的标准 SIMD 模块，下载与光学准备重叠；准备结束后最多额外等 100 ms 的定时预算，超时本轮回原 JS。每个 Worker 本地编译、实例化，不用共享内存。成功执行后才在完成信息附加 `+ Wasm SIMD`。先审 `tools/spot-simd.c`，再看 `js/optics.js` 中的 `spotSIMD` 和 `spotTrace`。生成的 `.wasm` 可复建验证。
3. [2f93439](https://github.com/shoval-dev/lens-bench/commit/2f93439)：仅两个测试工具。独立网页和报告仅在 fork 的 `gh-pages` 分支，不进入性能分支。

## 本机三版本同场复测

使用上方独立测试页的本地 HTTP 副本、标准场景、自动检测、6 轮，**直接使用浏览器报告的 16 个逻辑核，15 个追迹子线程**。Windows x64，Ryzen 7 8845H，Playwright Chromium 161.0.8219.4 headless。每轮按三版的不同排列串行执行，六种排列各一次；每版使用新 iframe，页面就绪后首次、重复各点一次。没有清浏览器缓存。每版每列 6 个样本。每次 Viltrox AF 35mm F1.2 LAB、无限远、600 µm、6 视场、5 波长、每格每波长 10 万、400 px，共 6,005,832 条追迹。

|版本|首次中位数|相对原版|重复中位数|相对原版|比原版快（首次 / 重复）|
|---|---:|---:|---:|---:|---:|
|上游 acf1510|2,352.3 ms|1.00×|2,356.5 ms|1.00×|—|
|仅 JS 03cafe2|2,306.8 ms|1.02×|1,731.8 ms|1.36×|5/6 · 6/6|
|完整候选 2f93439|1,204.4 ms|1.95×|997.3 ms|2.36×|6/6 · 6/6|

[逐次原始 JSON](evidence/three-way.json) 含完整提交号、实际引擎、顺序、时长、统计和每格 RGBA 摘要。36 次生成、432 格与第一次原版输出一致；第三版 12/12 次实际执行过 SIMD。纯 JS 首次仅约 2% 的差异小于运行波动，不应解读为稳定收益；重复生成受益于线程复用。独立测试页加载真实静态资源，模块请求慢时有可能回退，不能把回退成绩算成 SIMD 的成绩。以下另一组测试使用 7 个子线程，不与本表混算。

## 独立 Playwright 对照：从点击到计算完成，单位 ms

Windows x64，AMD Ryzen 7 8845H，Playwright 1.66.1，Chromium 161.0.8219.4 headless。页面报告 8 个逻辑核以复现 7 个 CPU 子 Worker；单线程例报告 1 核。这不是操作系统绑核。静态文件由本地请求拦截提供，不含公网延迟。每一轮每个版本均在新页面、独立浏览器上下文执行，轮次反转顺序；同轮同点击次序配对。**首次**指页面就绪后第一次点击，不是冷启动整个浏览器；重复指同页紧接的点击。计至 `done` 到达，包含页面先前所有格子的绘制，不含之后的屏幕合成和验证时间。

标准场景为 Viltrox AF 35mm F1.2 LAB，无限远，目标 600 µm，2 行 × 6 视场 × 5 波长 × 10 万，400 px。每版本 6 个首次、12 个重复；另四例各 4 个首次、4 个重复。表中为各组中位数；加速比为中位数之比，末列为候选更快的配对次数。保留全部样本，未筛掉慢轮。

| 测试 | 追迹数 | 首次：原版 → 候选 | 加速 | 重复：原版 → 候选 | 加速 | 更快 |
|---|---:|---:|---:|---:|---:|---:|
| Viltrox，标准参数 | 6,005,832 | 2914.5 → 1490 | 1.96× | 2895 → 1278 | 2.27× | 18/18 |
| Viltrox，1 m，主波长，4 视场 × 2 万 | 241,265 | 721.5 → 593 | 1.22× | 734 → 456 | 1.61× | 8/8 |
| Sony FE 12–24mm F2.8 GM，6 视场 × 10 万 | 6,005,832 | 2352.5 → 1513.5 | 1.55× | 2233.5 → 1312 | 1.70× | 8/8 |
| Viltrox，单线程，主波长，4 视场 × 2 万 | 160,872 | 429.5 → 299 | 1.44× | 442.5 → 227.5 | 1.95× | 8/8 |
| Viltrox，8 视场 × 30 万，500 px | 23,996,856 | 5284.5 → 2494.5 | 2.12× | 5118 → 2352.5 | 2.18× | 8/8 |

标准场景首次第一格数据到达时间从 1,677 ms 降到 902.5 ms。关闭页面的 WebAssembly 后，同一候选的首次 / 重复为 2,739.5 / 2,426.5 ms；启用 SIMD 为 1,490 / 1,278 ms。关闭 Wasm 是剥离内核收益的对照，并非首个提交的跑分。原版首次样本范围 1,947–3,108 ms，候选 964–1,577 ms；负载和功耗有波动，不能把倍数承诺给其他设备。`evidence/main.jsonl`、`matrix.jsonl` 含每轮时长、原版统计、每格画布 SHA-256；每次运行都断言与参考完全相同，有差异即失败。

另对真正只应用首个提交的 `app.js` 做了 2 轮 × 2 次独立复核（`evidence/only01.jsonl`）。首次中位数 2,426.5 → 2,209 ms，重复 2,372 → 2,285.5 ms，4 次配对中 3 次更快，1 次重复点击更慢。**纯 JS 有收益但波动较大，主加速来自 Wasm**。本次也试过在调度线程提前打包全部光学系统和瞄准表分发给子线程，截图负载未表现出稳定优势，未保留该改写。

### 其他浏览器：Windows x64 下的补充验证

同样的标准参数，Playwright Firefox 和 WebKit 各 2 轮、每轮 2 次，顺序反转。每种引擎分别对照该引擎中原版的统计和像素；不同浏览器之间不比较字体或像素。样本量小，仅做兼容性和速度方向检查，不代表 Safari、手机或 Mac 真机表现。

| 浏览器 | 追迹数 | 首次：原版 → 候选 | 加速 | 重复：原版 → 候选 | 加速 | 更快 |
|---|---:|---:|---:|---:|---:|---:|
| Firefox 162.0.1 | 6,005,832 | 3641.5 → 1650.5 | 2.21× | 3613 → 1423 | 2.54× | 4/4 |
| WebKit 27.2 | 6,005,832 | 2575.5 → 1545.5 | 1.67× | 2629 → 1332.5 | 1.97× | 4/4 |

## 正确性与边界

- 基准不是改过的 JS：从 Git 取原版 `app.js`、`optics.js`、`index.html` 做浏览器 A/B；数值测试另从同一提交载入原版光学库和玻璃库。采样、种子、瞄准、物距、RMS、透过率和 Float32 落点存储约定不变。追迹为两路 Float64，并关闭乘加收缩和 fast-math。`--raw` 仅在测试进程给两版写入 Float32 前插同一观察点，逐批比较命中掩码及有序有效落点的 Float64 字节。它不参与计时。
- 标准场景：60/60 格实际执行 SIMD，6,005,832 条追迹、4,231,784 个有效点。新旧的命中、有效点顺序、舍入前与存储后坐标、`n`、`nIn` 和各格统计均相同。焦前物距 1577.498167018512 mm，轴上外径 600.000291863236 µm。Chromium 主测试和矩阵共 118 次生成、1,416 格画布；逐次比较未格式化的直径、RMS、透过率、主光线中心、比例尺、物距、总光线数，以及带文字的 RGBA 摘要。
- 目录样本：1,097 份镜头 JSON，各取默认处方、主波长、两视场、每格约 311 点；另测有限物距、关闭瞄准、超广角、坏模块、内存增长失败及运行时异常。累计 2,261 格，其中 2,119 格执行了 SIMD；6,704,537 条追迹、4,866,477 个有效点。其中目录本身为 2,194 格，2,057 格启用 SIMD。不是穷举所有变焦挡位、孔径或自定义处方，也不是物理实测精度证明。
- 仅常规平面、球面、圆锥面和偶次非球面进入内核。奇次项、衍射面、不适用的视场与物面位置仍走 JS；特殊求交或非球面牛顿迭代未收敛时，单条光线交给原版 `launchAp` 重追。这里的 SIMD 格数指运行了内核的格子，不表示格内每条光线都由 SIMD 独立完成。未覆盖任意损坏但仍可执行的第三方 Wasm；应随站点部署本仓库对应版本的产物。
- 同一个二进制、同一测试脚本：x64 实机；另用 Debian QEMU user-mode 下 Node 22.14.0 的 ARM64、ARMv7 和 s390x 构建。ARM 两种运行时在缩小样本中各 62/67 格实际执行 SIMD，s390x 大端和 `node --jitless` 均为 0/67，回原 JS。分别与同一架构上的原版比对，不是不同架构之间的位级保证；模拟结果不作 ARM 性能声明。浏览器故障注入另测 404、无效内容、请求挂起、CSP 禁止编译、页面没有 WebAssembly。

Chromium 另验证复用 Worker 时更改参数、停止后重新计算、空闲销毁后重建，以及 CPU → WebGPU → CPU 切换。两次 CPU 的物距和统计一致；这里只验证切换，不把单精度 GPU 当作准确性基准。

`evidence/` 保存基线、原始时长和对照结果。`x64.txt` 含插桩诊断，`uninstrumented.txt` 是未插桩的标准参数复测。`arm64.txt`、`armv7l.txt`、`s390x.txt`、`jitless.txt` 记录架构与降级检查；`faults.jsonl`、`lifecycle.txt`、`switch.txt` 记录故障注入与交互检查。`main.jsonl` / `matrix.jsonl` 采集后仅补充了测试驱动的多浏览器选择、Blob URL 放行和错误提示；运行时代码未改，`chromium-smoke.jsonl` 为最终测试驱动复核。

## 复测（仓库根目录，PowerShell）

```powershell
git clone --branch spot-performance https://github.com/shoval-dev/lens-bench.git
cd lens-bench
git checkout 2f93439
# Node 24.20.0；复建用 LLVM 23.1.7 + wasm-ld。
node tools/build-spot-simd.mjs --check
node tools/test-spot.cjs --full --all --raw --require-simd
node --jitless tools/test-spot.cjs --raw --require-fallback
# 依赖仅装到仓库外的测试目录。若已有 Playwright 可直接设置 PLAYWRIGHT_PATH。
$deps = Join-Path $env:TEMP 'lens-spot-playwright'
npm install --prefix $deps playwright@1.66.1
$env:PLAYWRIGHT_PATH = Join-Path $deps 'node_modules/playwright'
node "$env:PLAYWRIGHT_PATH/cli.js" install chromium
$env:SPOT_ROUNDS='6'; $env:SPOT_REPEAT='3'; node tools/bench-spot.cjs --ablate
$env:SPOT_ROUNDS='4'; $env:SPOT_REPEAT='2'; node tools/bench-spot.cjs --matrix
node tools/bench-spot.cjs --faults
node tools/bench-spot.cjs --lifecycle
# 可选的跨浏览器检查
node "$env:PLAYWRIGHT_PATH/cli.js" install firefox webkit
$env:SPOT_ROUNDS='2'; $env:SPOT_REPEAT='2'
$env:SPOT_BROWSER='firefox'; node tools/bench-spot.cjs
$env:SPOT_BROWSER='webkit'; node tools/bench-spot.cjs
Remove-Item Env:SPOT_BROWSER
```

若已有对应架构的 Node，在该机器运行 `node tools/test-spot.cjs --raw --require-simd`；大端机器改用 `--require-fallback`。本次在 WSL Debian 13 用 QEMU user-mode 10.0.13 与 Node 22.14.0 官方 Linux 包，命令形式为 `qemu-aarch64 -L /path/to/arm64-sysroot /path/to/arm64/node tools/test-spot.cjs --raw --require-simd`，ARMv7、s390x 分别换用 `qemu-arm`、`qemu-s390x` 及对应运行库。

不带 `--check` 的构建命令会重新生成 `.wasm`，不同 LLVM 版本的二进制不一定相同。基线提交需在本地可见；换基线可使用 `SPOT_BASE`。`--require-simd` 防止把静默回退误认为加速成功。加速仅针对 CPU；本轮没有改变原版 WebGPU 的着色器耗时或单精度误差。
