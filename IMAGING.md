# Lens Bench · 性能分支复核（2026-12-27）

[交互演示](https://shoval-dev.github.io/lens-bench/runs/preview.html) · [实拍 / MTF 六组对照](https://shoval-dev.github.io/lens-bench/imaging.html) · [点列图三版对照（保留 V1）](https://shoval-dev.github.io/lens-bench/) · [原始记录和脚本](evidence/review/) · [性能分支](https://github.com/shoval-dev/lens-bench/tree/spot-performance)

比较 `anvcor/lens-bench@acf1510` 与 `shoval-dev/lens-bench@f376b1b`。**最稳定的提升是 CPU 点列图、WebGPU 实拍成图，以及只改显示时避免重复计算 MTF。** 不承诺每种设备、每项任务都更快，也不保证所有 CPU 多线程渲染逐像素相同。

- 交互演示直接加载分支的 JS，不加测量代码。演示副本仅提供唯卓仕 35mm F1.2 LAB 和索尼 12–24mm F2.8 GM 两款镜头及内置标板，移除外部计数器和打赏图片。不是官方站点。
- 对照页加载两份带只读观察点的测量副本，交替测试，核对参数和实际后端。下载的 JSON 含完整版本号、耗时、摘要及 CPU 全图误差。移动端建议从几何 MTF 开始，4K 需要较多内存。隐藏或离开标签会中止本轮。
- 存档：[V1 点列图报告](RESULTS.md)（`spot-performance-v1` / `2f93439`） · [上一轮实拍和 MTF 报告](https://github.com/shoval-dev/lens-bench/blob/058e9afc200a1226c295811ec42b4b9708be8ee4/IMAGING.md)（`d7e1ad8`） · [上一轮原始数据](evidence/imaging/)。旧数据没有混入下表。

## 本轮配对数据

Windows x64 / Ryzen 7 8845H / Chromium 161.0.8219.4 headless / WebGPU Lovelace。唯卓仕 35mm，Z1，F/1.26。原版与分支轮换先后；时间为中位数（ms），比值为两组中位数之比，最后一列是分支用时更短的配对数。系统负载和热状态会起伏，请勿跨轮直接比较绝对时间。

|任务|原版 → 分支（ms）|比值|更快 / 配对|
|---|---:|---:|---:|
|CPU 点列图，3 m，9,008,766 条，首次|2203.5 → 1327.5|1.66×|4/4|
|同页再次生成|2089 → 914|2.29×|4/4|
|WebGPU，3840×2560，16×，首拍|2790.2 → 2133.7|1.31×|5/5|
|同上重拍|1629.2 → 738|2.21×|5/5|
|多核 CPU，1080×720，4×，首拍，种子 1|3690 → 3248.05|1.14×|3/4|
|多核 CPU，同种子再渲染|2889.95 → 2786.55|1.04×|3/4|
|几何 MTF 全算，32² × 6|26.70 → 26.40|1.01×|13/24|
|几何 MTF 全算，48² × 31|105.65 → 110.35|0.96×|8/24|
|衍射 MTF 全算，48² × 31|152.75 → 149.05|1.02×|17/24|
|48² × 31 只改光路着色，几何|113.10 → 22.25|5.08×|12/12|
|48² × 31 只改光路着色，衍射|177.80 → 22.75|7.82×|12/12|

**全算不是复用。** 此轮大网格几何全算约慢 4.4%，衍射差距也很小。不能把仅改着色时的收益说成数学内核加速。CPU 实拍收益也不稳定，上一轮首拍基本持平。上述 CPU 实拍种子 1 的画布匹配，线性 RGB 有末位波动；种子 2 的反例单列在下方。

计时口径：点列图 15 个子线程，从点击至 Worker done；实拍 2 m 对焦、圆形光阑、偏振关、内置三层标板，CPU 12 线程。实拍 `wall` 从 `startRender` 至最终画布同步绘制完成，不含之后的 PNG 编码和屏幕合成；`ms` 为含渐进预览的后端耗时，均非纯 GPU kernel 计时。MTF 用页面计时（含光路、像差等），20/40/80 cyc/mm，6 或 15 个 Worker。全算先预热 6 对，着色取 `layout-chromium` 的 k=4…15。在线对照每轮新开两份副本，预热更短，用于核查自己设备，不预期复现相同毫秒数。

## 复审发现与精度边界

1. **实拍 WebGPU。** UI 对中间预览回读限频，首末帧、每轮计数、逐层累加和所有采样保留，不再为末帧做两次 ISP。中间预览可能更稀疏，不降低分辨率或采样数，不改变 WGSL 和 GPU 原有单精度，也没有消除首次编译成本。修订版遇到单边映射失败会清理另一缓冲，取消在只读计数的轮次不再返回与进度不符的旧图。测试注入两种映射失败并复用同一后端重试；单轮、逐轮回读、限频、取消重启均通过。4K 两个种子共 10 对，发射、命中、线性 RGB 和最终 RGBA 全部相同；另测偏振和胸像。
2. **CPU 实拍反例。** `camera` 的 j=4、种子 2，发射 13,271,691、命中 6,490,641 都相同，最终 RGBA 摘要不同。仅用**原版**的 3 轮 × 12 份切片，不改追迹，只改变各轮 Float32 加法顺序，就复现了这两个摘要：[回放记录](evidence/review/replay.jsonl)。全图 3,110,400 个通道值中有 4 个相差 1/255。这两种顺序的线性 RGB 最大绝对差是 1.49e-8；这不是所有输入的误差上界。种子 1 的原版自比和跨版本比较也都出现 1.49e-8 的末位波动。种子 2 在**测试副本**按 Worker 编号固定顺序后，两版各两次，线性 RGB 与 RGBA 全部逐位一致。实际分支未改变原版归并调度；不保证线程完成顺序。CPU 快路径仅针对普通、非偏振折射球面，12 个固定切片、147,456 条发射光线的累积缓冲逐字节相同；24,579 次单光线检查含离轴与内遮挡，其中 6,832 条成功，2,466 条为成功离轴光线。
3. **MTF。** 撤回上一版的落点原地压紧与波前索引重排，恢复原版数值归约。Node 24 同一进程先几何后衍射，48² × 4，9 次中位数（原版 / 上一版 / 本版）：唯卓仕衍射 144.14 / 162.41 / 143.58 ms，索尼衍射 162.58 / 208.54 / 168.33 ms。代价是放弃部分几何模式收益，详细数据见 [mixed](evidence/review/mixed.jsonl)。保留一个内部只读网格和上次已完成的主页面结果；只有显示参数变化且其余输入快照相同才复用，初次同步计算和无 Worker 情况也覆盖。显式重算、对比页、光学变化和无法生成快照时不命中。18 组配置的 167 行、501 个视场/频率组合，MTF、光路、像差、扇形图、照度和对应 DOM 匹配。Chromium / Firefox 162 / WebKit 27.2 共 140 对显示与失效检查，另 16 对首次显示和无 Worker 检查，均匹配。
4. **点列图。** 5 组场景、32 次完整生成、528 面板的统计和 RGBA 匹配。高密度原始落点测试 67 格、6,015,753 条光线，62 格进入 SIMD；不支持或不适用时用 JS。Wasm 请求挂起时只在首次请求最多额外等 100 ms，迟到的模块可用于后续。无 Wasm、404、损坏、挂起、CSP 均连续测两次，另测取消、闲置释放和重启。Linux QEMU + Node 22.14.0：ARM64、ARMv7 各 62/67 格进入 SIMD，大端 s390x 回退，三个环境都通过实拍快速检查。这是功能模拟，不是 ARM 真机、Safari 或 Apple Silicon 性能证据。上一轮 1,097 处方 / 5,018 结构的低密度扫描单独保留，不当作本轮重跑。

这些是对原版的回归对照，不是对光学物理模型的认证，也不代表 CPU 与 WebGPU 跨后端、跨硬件逐位相同。性能分支不改原主页 HTML、单文件版、镜头库或着色器。可选 2,650 字节 `f64x2` 由 C 源构建，仅用于 CPU 点列图；作者若要严格纯 JS，可只采纳相应 JS 部分。仓库是发布产物，合入须同步生成源和 `vigSig` 策略。

## 如何复查

在 gh-pages 根目录用 `python -X utf8 evidence/review/audit.py` 汇总存档（脚本会显式打印种子 2 的 CPU 差异）。重建页面：`python fixtures.py /path/to/lens-bench` 后 `python imaging.py /path/to/lens-bench`。需带完整 Git 历史。性能分支根目录可运行 `node tools/test-imaging.cjs`、`node tools/test-spot.cjs --raw --full --require-simd`、`node --jitless tools/test-spot.cjs --require-fallback`、`node tools/build-spot-simd.mjs --check`（需相同 LLVM 工具链）。

复跑浏览器：在 `f376b1b` 检出根目录，用 Playwright 1.66.1 及其浏览器，`PLAYWRIGHT_PATH` 可指向模块。先将 [evidence/review](evidence/review/) 的 `.cjs` 复制到相邻的**空目录** `../run/`，日志按行追加。不要把不同轮次合并，也不要并行跑性能测试。

```sh
node tools/bench-spot.cjs --faults
node tools/bench-spot.cjs --lifecycle
node ../run/spot.cjs
node ../run/gpu-control.cjs
node ../run/browser.cjs 5
ROUNDS=4 FILE=multi.jsonl node ../run/speed-cpu.cjs
node ../run/cpu.cjs
CPU_ORDER=native node ../run/order.cjs
CPU_ORDER=fixed node ../run/order.cjs
node ../run/replay.cjs
L=2 IT=9 node ../run/mixed.cjs
PAIRS=24 FILE=final-steady.jsonl node ../run/steady.cjs
node ../run/layout.cjs
ENGINE=firefox node ../run/layout.cjs
ENGINE=webkit node ../run/layout.cjs
node ../run/first-view.cjs
node ../run/main.cjs
```

`replay.cjs` 诊断专用，需要约 340 MB 切片副本和额外工作内存；它核对这台机器上观察到的两个指定摘要，不是其他平台的通用通过条件。`order-browser.cjs` 只给内存中的测试副本设种子、记录顺序或改变归并次序。`camera` j=0/1 为 4K 首拍/重拍，2/3 为偏振/胸像，4 为 CPU 附加检查。所有在线对照和测试脚本均不上传测量数据。
