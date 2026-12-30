import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, ask } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./styles.css";

/** Vite 静态引入 pdf.js worker，避免运行时再去拉取 worker 导致离线失败 */
pdfjsLib.GlobalWorkerOptions.workerSrc = PdfWorker;

/** 浏览器预览环境没有 Tauri 运行时：窗口控制/拖拽等 Tauri API 仅真实 app 内启用 */
const hasTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/* ============================================================
   主题
   ============================================================ */
function applyTheme(dark: boolean): void {
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  $("winMoon").classList.toggle("hidden", !dark);
  $("winSun").classList.toggle("hidden", dark);
  localStorage.setItem("theme", dark ? "dark" : "light");
  if (hasTauri) {
    getCurrentWindow()
      .setBackgroundColor(dark ? "#17171AFF" : "#FFFFFFFF")
      .catch(() => {});
  }
}

function initTheme(): void {
  const saved = localStorage.getItem("theme");
  const dark = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(dark);
  $("btn-theme").addEventListener("click", () => {
    applyTheme(document.documentElement.getAttribute("data-theme") !== "dark");
  });
}

/* ============================================================
   开源项目清单（致谢）
   ============================================================ */
interface LicenseItem { n: string; a: string; l: string; u: string; }
interface LicenseText { id: string; title: string; text: string; }

// 与后端 get_licenses 同源，供浏览器演示模式展示
const DEMO_LICENSES: LicenseItem[] = [
  { n: "Tauri", a: "Tauri Contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/tauri-apps/tauri" },
  { n: "tauri-plugin-dialog", a: "Tauri Contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/tauri-apps/plugins-workspace" },
  { n: "tauri-plugin-opener", a: "Tauri Contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/tauri-apps/plugins-workspace" },
  { n: "serde", a: "David Tolnay", l: "MIT OR Apache-2.0", u: "https://github.com/serde-rs/serde" },
  { n: "serde_json", a: "David Tolnay", l: "MIT OR Apache-2.0", u: "https://github.com/serde-rs/json" },
  { n: "base64", a: "Marshall Pierce", l: "MIT OR Apache-2.0", u: "https://github.com/marshallpierce/rust-base64" },
  { n: "indexmap", a: "indexmap contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/indexmap-rs/indexmap" },
  { n: "windows-rs", a: "Microsoft Corporation", l: "MIT OR Apache-2.0", u: "https://github.com/microsoft/windows-rs" },
  { n: "@tauri-apps/api", a: "Tauri Contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/tauri-apps/tauri" },
  { n: "@tauri-apps/plugin-dialog", a: "Tauri Contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/tauri-apps/plugins-workspace" },
  { n: "@tauri-apps/plugin-opener", a: "Tauri Contributors", l: "Apache-2.0 OR MIT", u: "https://github.com/tauri-apps/plugins-workspace" },
  { n: "pdf.js", a: "Mozilla Foundation", l: "Apache-2.0", u: "https://github.com/mozilla/pdf.js" },
  { n: "ag-psd", a: "Agamnentzar", l: "MIT", u: "https://github.com/Agamnentzar/ag-psd" },
  { n: "UTIF", a: "Photopea", l: "MIT", u: "https://github.com/photopea/UTIF.js" },
  { n: "Inter", a: "The Inter Project Authors", l: "OFL-1.1", u: "https://github.com/rsms/inter" },
  { n: "Source Han Sans", a: "Adobe", l: "OFL-1.1", u: "https://github.com/adobe-fonts/source-han-sans" },
];

/* ============================================================
   版权弹窗
   ============================================================ */
/** 关闭「版权信息」弹窗（.show 移除后由 CSS 复位可见性与卡片过渡） */
function closeAbout(): void {
  $("aboutModal").classList.remove("show");
}

async function initAbout(): Promise<void> {
  const titleLogo = document.querySelector<HTMLElement>(".titlebar .logo");
  if (titleLogo) $("about-logo").innerHTML = titleLogo.innerHTML;
  try {
    const info = await invoke<Record<string, string>>("get_app_info");
    const shownKeys = new Set(["名称", "版本", "版权"]);
    $("about-body").innerHTML = Object.entries(info)
      .filter(([k]) => shownKeys.has(k))
      .map(([k, v]) => `<div class="about-row"><span class="k">${escapeHtml(k)}</span><span>${escapeHtml(v)}</span></div>`)
      .join("");
  } catch (e) {
    console.error(e);
  }
  // 开源项目致谢：真机从后端 get_licenses 拉取并动态渲染；浏览器演示模式用 DEMO_LICENSES
  const licUl = $("licList");
  const fillLicenses = (items: LicenseItem[]): void => {
    if (!licUl) return;
    licUl.innerHTML = "";
    items.forEach((t) => {
      const li = document.createElement("li");
      li.innerHTML =
        `<span class="li-main"><a class="lic-link" href="${escapeHtml(t.u)}" target="_blank" rel="noopener" title="在 GitHub 打开">${escapeHtml(t.n)}</a>` +
        `<i>${escapeHtml(t.a)}</i></span><span class="lic">${escapeHtml(t.l)}</span>`;
      licUl.appendChild(li);
    });
  };
  if (hasTauri) {
    invoke<LicenseItem[]>("get_licenses").then(fillLicenses).catch((e) => console.error("读取开源清单失败:", e));
  } else {
    fillLicenses(DEMO_LICENSES);
  }

  // 许可证全文：编译期嵌入 exe，离线可读；浏览器演示模式无此数据，隐藏该区块
  const fillLicenseTexts = (items: LicenseText[]): void => {
    const box = $("licTexts");
    box.innerHTML = "";
    items.forEach((t) => {
      const d = document.createElement("details");
      const sum = document.createElement("summary");
      sum.textContent = `${t.id} · ${t.title}`;
      const pre = document.createElement("pre");
      pre.textContent = t.text;
      d.append(sum, pre);
      box.appendChild(d);
    });
  };
  if (hasTauri) {
    invoke<LicenseText[]>("get_license_texts").then(fillLicenseTexts).catch((e) => console.error("读取许可证全文失败:", e));
  } else {
    $("licTexts").closest(".about-license-texts")?.setAttribute("hidden", "");
  }

  const openModal = () => $("aboutModal").classList.add("show");
  $("btn-about").addEventListener("click", openModal);
  $("btn-close-about").addEventListener("click", closeAbout);
  $("btn-close-about-ok").addEventListener("click", closeAbout);
  $("about-mask").addEventListener("click", closeAbout);
  $("aboutModal").addEventListener("click", (e) => {
    // 所有外链（开源项目 + 官网）统一经 opener 插件在系统默认浏览器打开：
    // WebView 内 target=_blank 会被拦截，且官网按钮已改为 <a>，需阻止默认跳转
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.lic-link, a.btn-about-site, #btn-about-site");
    if (!link) return;
    e.preventDefault();
    const url = link.getAttribute("href");
    if (url) openUrl(url).catch((err) => console.error("打开链接失败:", err));
  });
}

/* ============================================================
   自绘标题栏窗口控制（自由缩放：最小化 / 最大化 / 关闭）
   ============================================================ */
function initWindowControls(): void {
  const win = getCurrentWindow();
  $("btn-min").addEventListener("click", () => void win.minimize());
  $("btn-close").addEventListener("click", () => void win.close());

  let maximized = false;
  const syncMax = () => $("btn-max").classList.toggle("restore", maximized);
  /** 全屏态下点最大化：先退出全屏回到原窗口。
   *  Windows 下 maximize()/unmaximize() 对全屏窗口不生效（全屏优先级更高），
   *  若不加这个分支，全屏中点最大化会「点了没反应」，被困在全屏里。 */
  const exitFullscreenIfAny = async (): Promise<boolean> => {
    if (!(await win.isFullscreen().catch(() => false))) return false;
    await win.setFullscreen(false);
    return true;
  };
  $("btn-max").addEventListener("click", async () => {
    if (await exitFullscreenIfAny()) return;
    if (maximized) await win.unmaximize();
    else await win.maximize();
  });
  document.querySelector(".titlebar")?.addEventListener("dblclick", async (ev) => {
    // 双击标题栏按钮不应再触发最大化：事件会冒泡到 .titlebar，
    // 在「关闭」上快速双击会变成「关闭 + 一次最大化切换」
    if ((ev.target as HTMLElement | null)?.closest("button")) return;
    if (await exitFullscreenIfAny()) return;
    if (maximized) await win.unmaximize();
    else await win.maximize();
  });
  win
    .onResized(() => {
      win.isMaximized().then((m) => {
        maximized = m;
        syncMax();
      });
    })
    .catch(() => {});
  syncMax();
}

/* ============================================================
   Message（替换 alert）
   ============================================================ */
function escapeHtml(s: string): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return s.replace(/[&<>"']/g, (c) => map[c]);
}

/** 把异常转成简短可读文本——解析失败时提示里带上真实原因，否则只能看到一句"解析失败"难以排查 */
function errText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.length > 80 ? m.slice(0, 80) + "…" : m;
}

const MSG_ICONS: Record<string, string> = {
  success: '<svg viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  error: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
};

function showMsg(type: "success" | "info" | "error", text: string): void {
  const root = $("msgRoot");
  const el = document.createElement("div");
  el.className = `msg msg-${type}`;
  el.innerHTML = MSG_ICONS[type] || MSG_ICONS.info;
  const copy = document.createElement("span");
  copy.className = "msg-copy";
  copy.textContent = text;
  el.appendChild(copy);
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

function showLoading(on: boolean): void {
  $("renderLoading").classList.toggle("hidden", !on);
  // landing 阶段 viewer 还没显示（renderLoading 在 viewer 内部，不可见），
  // 大文件读取/解码可达数秒，必须让 landing 上也有加载反馈，否则像卡死
  $("landingLoading").classList.toggle("hidden", !on);
}
function openTip(name: string, ext: string): void {
  const safe = escapeHtml(name);
  // ext 为空 = 该文件没有扩展名：不能显示成「暂不支持 .未知 格式」，那是自造的假格式
  const title = ext
    ? `暂不支持 ${escapeHtml(ext)} 格式`
    : `该文件没有扩展名，无法确定格式`;
  $("tipBody").innerHTML =
    `<div class="tip-title">${title}</div>` +
    `<div>文件：${safe}</div>` +
    `<div class="tip-more">当前支持：AI / PSD / PDF / SVG / TIF 及常见图片格式（JPG / PNG / GIF / WEBP / BMP 等）。</div>`;
  $("tipModal").classList.add("show");
}
function closeTip(): void {
  $("tipModal").classList.remove("show");
}
function initTipModal(): void {
  $("btn-close-tip").addEventListener("click", closeTip);
  $("tip-ok").addEventListener("click", closeTip);
  $("tip-mask").addEventListener("click", closeTip);
}

/* ============================================================
   文件加载与预览渲染管线
   ============================================================ */
interface DocRenderer {
  pages: number;
  naturalWidth: number;
  naturalHeight: number;
  /** 在 1:1 自然分辨率下把第 page 页（1-based）绘制到 ctx */
  paint(ctx: CanvasRenderingContext2D, page: number): Promise<void>;
  /** 第 page 页（1-based）的自然尺寸。混排页尺寸的文档（PDF / TIFF 各页
   *  宽高可能不同）必须实现，否则画布与「适应」恒按第 1 页计算。
   *  单页格式可不实现，回退到 naturalWidth/Height。 */
  pageSize?(page: number): Promise<{ w: number; h: number }>;
  /** 释放解码出的像素资源（可选）。ImageBitmap 不主动 close 就不会及时回收，
   *  连续预览多张大图会累积到 GB 级；切换文档 / 回到首屏时必须调用。 */
  dispose?(): void;
}

interface DocState {
  path: string;
  name: string;
  ext: string;
  size: number;
  created: number;
  modified: number;
  renderer: DocRenderer | null;
  unsupported: boolean;
  unsupportedReason: string;
}

let doc: DocState | null = null;
let curPage = 1;
let zoom = 1;
let isFit = true;

/* ----- 画布平移（长按左键拖动，查看放大后超出视口的内容） ----- */
let panX = 0;
let panY = 0;
let panDrag: { id: number; startX: number; startY: number; baseX: number; baseY: number } | null = null;

/** 画布像素上限：超过则在保持比例下缩小渲染，避免数千 px 大图生成超大像素缓冲导致 OOM */
const MAX_CANVAS_DIM = 4096;
/** 渲染序号令牌：快速翻页时丢弃过期渲染，避免并发错页/闪烁 */
let renderSeq = 0;
/** 在途加载令牌：连续拖拽/选择时丢弃旧的加载结果，避免覆盖全局 doc */
let loadSeq = 0;
/** 当前 PDFDocumentProxy，切换/退出时销毁以释放 worker 与文档数据 */
let activePdf: any = null;

const IMG_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  bmp: "image/bmp", webp: "image/webp", gif: "image/gif",
};
/**
 * 只认自有属性：ext 来自文件扩展名，可能是 `__proto__` / `constructor` / `toString`
 * 等原型链属性名，直接 `IMG_MIME[ext]` 会命中 Object.prototype 上的同名成员返回真值，
 * 导致类型误判并把文件内容当图片喂给 <img>。
 */
function imgMime(ext: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(IMG_MIME, ext) ? IMG_MIME[ext] : undefined;
}
const EXT_NAME: Record<string, string> = {
  ai: "Adobe Illustrator（AI）", psd: "Adobe Photoshop（PSD）",
  tif: "TIFF 图像", tiff: "TIFF 图像", pdf: "PDF 文档", svg: "SVG 矢量图",
  jpg: "JPEG 图像", jpeg: "JPEG 图像", png: "PNG 图像", bmp: "BMP 图像", webp: "WebP 图像", gif: "GIF 图像",
};

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  // 分块 atob，避免超大 base64 字符串在主线程一次性解析造成长时间无响应
  const CHUNK = 65536 - (65536 % 4);
  const bytes = new Uint8Array(Math.ceil((b64.length / 4) * 3));
  let bi = 0;
  for (let i = 0; i < b64.length; i += CHUNK) {
    const bin = atob(b64.slice(i, i + CHUNK));
    for (let j = 0; j < bin.length; j++) bytes[bi++] = bin.charCodeAt(j);
  }
  return bi === bytes.length ? bytes : bytes.subarray(0, bi);
}
function bytesToBlobUrl(bytes: Uint8Array, mime: string): string {
  // 复制为 ArrayBuffer 支撑的数组，规避 TS5.7 对 BlobPart 的 SharedArrayBuffer 限制
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
}
function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片解码失败"));
    img.src = url;
  });
}
function isPdfHeader(bytes: Uint8Array): boolean {
  const sig = [0x25, 0x50, 0x44, 0x46];
  if (bytes.length < 4) return false;
  return sig.every((b, i) => bytes[i] === b);
}

/* ----- 各格式渲染器 ----- */
async function makePdfRenderer(bytes: Uint8Array, myLoad: number): Promise<DocRenderer> {
  if (bytes.length > 50 * 1024 * 1024) showMsg("info", "正在解码 PDF，文件较大请稍候…");
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  // 本次加载已被更新的加载取代：销毁刚解析的文档，返回占位渲染器
  //（调用方随后会因 loadSeq 不匹配而丢弃结果，不会使用它）
  if (myLoad !== loadSeq) {
    try { await pdf.destroy(); } catch { /* 忽略销毁失败 */ }
    return { pages: 1, naturalWidth: 1, naturalHeight: 1, async paint() {} };
  }
  // 新文档就绪后再销毁旧的：入口即销毁会让快速连开两个文件时
  // 仍在途的旧渲染抛 "document destroyed" 误报；迟到的旧加载由上面的
  // loadSeq 守卫放弃写入，不会被登记为 activePdf
  const old = activePdf;
  activePdf = pdf;
  if (old) { try { await old.destroy(); } catch { /* 忽略销毁失败 */ } }
  const first = await pdf.getPage(1);
  const vp = first.getViewport({ scale: 1 });
  return {
    pages: pdf.numPages,
    naturalWidth: vp.width,
    naturalHeight: vp.height,
    async pageSize(page) {
      const p = await pdf.getPage(page);
      const v = p.getViewport({ scale: 1 });
      return { w: v.width, h: v.height };
    },
    async paint(ctx, page) {
      const p = await pdf.getPage(page);
      try {
        const base = p.getViewport({ scale: 1 });
        const scale = ctx.canvas.width / base.width;
        const viewport = p.getViewport({ scale });
        ctx.canvas.width = Math.max(1, Math.ceil(viewport.width));
        ctx.canvas.height = Math.max(1, Math.ceil(viewport.height));
        await p.render({ canvasContext: ctx, viewport }).promise;
      } finally {
        // 归还该页的 operatorList / 字体 / 图片缓存：不 cleanup 时翻页越多内存越高，
        // 长时间连续翻阅大 PDF 会持续膨胀
        p.cleanup();
      }
    },
  };
}
/** WebCodecs ImageDecoder 的最小结构（TS lib.dom 尚未收录 ImageDecoder）。
 *  实测（Edge 154 / Chromium 内核，与 WebView2 一致）：
 *  - tracks.selectedTrack 在 tracks.ready 兑现前恒为 null；
 *  - decode() 兑现 ImageDecodeResult{complete, image: VideoFrame}，不是 ImageBitmap；
 *  - desiredWidth/desiredHeight 只属于构造 init，放 decode() 里被忽略，且对 PNG 即便在构造里也不生效。
 *  因此限幅不走 desiredWidth，改为「元数据预检 + createImageBitmap 二次限幅」。 */
interface ImageDecoderLike {
  tracks: {
    ready: Promise<void>;
    selectedTrack?: { displayWidth: number; displayHeight: number };
  };
  decode(init: { frameIndex: number; completeFramesOnly?: boolean }): Promise<{
    complete: boolean;
    image: VideoFrame;
  }>;
  close(): void;
}

/**
 * 读图片原始尺寸（只解元数据，**不解码像素**，开销几 KB）。
 * 返回 null 表示拿不到（无 ImageDecoder / SVG / 解析失败），调用方按未知尺寸处理。
 */
async function readImageSize(
  bytes: Uint8Array,
  mime: string,
): Promise<{ w: number; h: number } | null> {
  const Ctor = (globalThis as unknown as {
    ImageDecoder?: new (init: { data: Uint8Array; type: string }) => ImageDecoderLike;
  }).ImageDecoder;
  if (!Ctor || mime === "image/svg+xml") return null;
  // 构造本身也可能抛（格式不被 ImageDecoder 支持、内存不足等）。
  // 这里必须兜住：一旦抛出，decodeImageLimited 会连带失败，整张图都打不开。
  let dec: ImageDecoderLike;
  try {
    dec = new Ctor({ data: bytes, type: mime });
  } catch {
    return null;
  }
  try {
    // 必须 await tracks.ready：selectedTrack 在 ready 兑现前恒为 null，
    // 同步读只会拿到空值，让尺寸预检形同虚设
    await dec.tracks.ready;
    const t = dec.tracks.selectedTrack;
    if (t && t.displayWidth > 0 && t.displayHeight > 0) {
      return { w: t.displayWidth, h: t.displayHeight };
    }
    return null;
  } catch {
    return null;
  } finally {
    dec.close();
  }
}

/**
 * 限幅解码位图。
 * 原实现用 `new Image()` 完整解码，而 Rust 侧 `max_read_size` 卡的是**压缩后体积**
 * （位图档 50MB）—— 一张 50MB 的高压缩比 PNG（JPEG 同理）能解出数十亿像素、
 * 约 9GB 位图，WebView2 渲染进程直接 OOM 白屏，而 MAX_CANVAS_DIM 对解码过程毫无约束。
 *
 * 因此这里改为：先只用元数据读尺寸做像素预算预检（**不解码**），超限直接拒绝；
 * 通过后再 decoded 到限幅尺寸。ImageDecoder 不支持 SVG，走 createImageBitmap 回退。
 *
 * 解码走 createImageBitmap(blob) 而不是 ImageDecoder 取帧，顺带解决两件事：
 *  - 自带 EXIF 方向校正（imageOrientation:"from-image"），否则手机竖拍照片横躺；
 *  - 不必处理 VideoFrame 的手动释放，返回的 ImageBitmap 由调用方统一 close()。
 */
async function decodeImageLimited(bytes: Uint8Array, mime: string): Promise<ImageBitmap> {
  const dim = await readImageSize(bytes, mime);
  if (dim && dim.w * dim.h > MAX_DECODE_PIXELS) {
    throw new Error(
      `图片尺寸过大（${dim.w}×${dim.h}，约 ${Math.round((dim.w * dim.h) / 1_000_000)} 百万像素），为避免内存耗尽已阻止预览`,
    );
  }
  // 显式断言：部分 lib.dom 定义的 ImageOrientation 尚未收录 "from-image"
  const opts = { imageOrientation: "from-image" } as ImageBitmapOptions;
  // 必须直接把 Blob 交给 createImageBitmap，**不能**走 fetch(blobUrl)：
  // Tauri 的 CSP 里 connect-src 只有 `ipc: http://ipc.localhost`，不含 `blob:`，
  // fetch 会被浏览器拦掉并抛「TypeError: Failed to fetch」，
  // 表现为所有 PNG/JPG/WEBP/GIF/BMP/ICO 一律「读取文件失败」（已用同款 CSP 实测复现）。
  let bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }), opts);
  // 显示层二次限幅：预算内的大图（如 10000×10000）也没必要按原尺寸建画布
  try {
    const scale = Math.min(1, MAX_CANVAS_DIM / Math.max(bmp.width, bmp.height));
    if (scale < 1) {
      const small = await createImageBitmap(bmp, {
        resizeWidth: Math.max(1, Math.round(bmp.width * scale)),
        resizeHeight: Math.max(1, Math.round(bmp.height * scale)),
        resizeQuality: "high",
      });
      bmp.close();
      bmp = small;
    }
  } catch {
    /* 二次缩放失败就用原尺寸，不影响查看 */
  }
  return bmp;
}

/**
 * 位图渲染器。SVG 走 `<img>`（ImageDecoder 不支持 SVG，且 SVG 无固有尺寸时
 * 需要 loadImage 的回退值），其余位图一律限幅解码。
 * dispose() 释放解码出的像素：ImageBitmap 不 close 不会及时回收。
 */
async function makeImageRenderer(bytes: Uint8Array, mime: string): Promise<DocRenderer> {
  let drawable: CanvasImageSource;
  let w = 0;
  let h = 0;
  let release: (() => void) | null = null;
  if (mime === "image/svg+xml") {
    const url = bytesToBlobUrl(bytes, mime);
    let img: HTMLImageElement;
    try {
      img = await loadImage(url);
    } finally {
      // 必须在 finally 里释放：图片损坏 / 0 字节时 loadImage 会 reject，
      // 若只在成功路径释放，Blob URL 与整份字节会一直挂着，反复打开持续累积
      URL.revokeObjectURL(url);
    }
    drawable = img;
    // 无固有尺寸（多见于未标 width/height 的 SVG）时回退到固定值
    w = img.naturalWidth;
    h = img.naturalHeight;
    // 断开载体而非置空 data URL：后者仍是一份完整 URL 字符串，释放不掉内存
    release = () => {
      img.src = "";
    };
  } else {
    const bmp = await decodeImageLimited(bytes, mime);
    drawable = bmp;
    w = bmp.width;
    h = bmp.height;
    release = () => bmp.close();
  }
  return {
    pages: 1,
    naturalWidth: w || 800,
    naturalHeight: h || 600,
    async paint(ctx) { ctx.drawImage(drawable, 0, 0, ctx.canvas.width, ctx.canvas.height); },
    dispose() { release?.(); release = null; },
  };
}
async function makeSvgRenderer(text: string): Promise<DocRenderer> {
  return makeImageRenderer(new TextEncoder().encode(text), "image/svg+xml");
}
/**
 * 把整幅 ImageData 画进一块「限幅」画布：源尺寸超过 MAX_CANVAS_DIM 时等比缩小，
 * 避免 TIFF / PSD 按原始宽高分配数 GB 像素缓冲导致 OOM（解码出的像素本身已占一份内存）。
 * 重采样交给 createImageBitmap 的 resize，中间画布只按限幅后的尺寸分配。
 */
async function fitImageDataToCanvas(src: ImageData): Promise<HTMLCanvasElement> {
  const scale = Math.min(1, MAX_CANVAS_DIM / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const bitmap = await createImageBitmap(src, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
  try {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const cctx = c.getContext("2d");
    if (!cctx) throw new Error("无法创建画布上下文");
    cctx.drawImage(bitmap, 0, 0);
    return c;
  } finally {
    bitmap.close();
  }
}

/** TIFF / PSD 的解码像素预算上限（约 8000 万像素，RGBA 约 320MB）。
 *  这两种格式只能全分辨率解码 —— fitImageDataToCanvas 的限幅发生在解码「之后」，
 *  而 Rust 侧 max_read_size 卡的是压缩后体积（100MB），一份高压缩比的 TIFF/PSD
 *  完全能声明出几十 GB 像素，解码时直接把 WebView2 渲染进程撑爆。 */
const MAX_DECODE_PIXELS = 80_000_000;

/** PSD 文件头（Adobe 规范）偏移 14 起是画布高、宽、通道数，各 4 字节大端。
 *  必须在 readPsd 之前读 —— readPsd 会直接分配合成图的 imageData，事后再判断就晚了。 */
function readPsdSize(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length < 26) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { h: dv.getUint32(14, false), w: dv.getUint32(18, false) };
}

async function makeTifRenderer(bytes: Uint8Array): Promise<DocRenderer> {
  const UTIF = await import("utif2");
  if (bytes.length > 50 * 1024 * 1024) showMsg("info", "正在解码 TIFF，文件较大请稍候…");
  const ifds = UTIF.decode(bytes);
  if (!ifds.length) throw new Error("TIFF 无可用页面");
  // 各页尺寸都在 IFD 里，解码像素之前即可拿到：先做预算检查再翻页
  const totalPixels = ifds.reduce(
    (s: number, ifd: { width?: number; height?: number }) => s + (ifd.width || 0) * (ifd.height || 0),
    0,
  );
  if (totalPixels > MAX_DECODE_PIXELS) {
    throw new Error(
      `TIFF 共 ${ifds.length} 页、解码后约 ${(totalPixels / 1e6).toFixed(0)} 百万像素，` +
        `超过 ${(MAX_DECODE_PIXELS / 1e6).toFixed(0)} 百万像素上限，已拒绝打开（否则会耗尽内存）`,
    );
  }
  return {
    pages: ifds.length,
    naturalWidth: ifds[0].width,
    naturalHeight: ifds[0].height,
    async pageSize(page) {
      const ifd = ifds[page - 1];
      return { w: ifd?.width || 0, h: ifd?.height || 0 };
    },
    async paint(ctx, page) {
      const idx = page - 1;
      UTIF.decodeImage(bytes, ifds[idx]);
      const rgba = UTIF.toRGBA8(ifds[idx]);
      const w = ifds[idx].width, h = ifds[idx].height;
      const tmp = await fitImageDataToCanvas(new ImageData(new Uint8ClampedArray(rgba), w, h));
      // 按当前页尺寸重设画布：扫描件常见「混尺寸多页」（A4 / Letter 混排、
      // 彩色页与黑白页分辨率不同），沿用首页画布会把后续页强制拉伸变形
      const ts = Math.min(1, MAX_CANVAS_DIM / Math.max(w, h));
      ctx.canvas.width = Math.max(1, Math.round(w * ts));
      ctx.canvas.height = Math.max(1, Math.round(h * ts));
      ctx.drawImage(tmp, 0, 0, ctx.canvas.width, ctx.canvas.height);
    },
  };
}
/**
 * ag-psd 的入口（package.json 的 main/module/browser 均指向 dist/index.js）里，
 * createCanvas / createImageData 的默认实现是「直接抛 Canvas not initialized」——
 * 必须先调用 initializeCanvas() 注入浏览器 canvas 实现，否则**任何** PSD 都解析失败
 * （表现为"无法预览"，真实原因被 catch 吞掉）。只需初始化一次。
 * 常规 PSD 走 imageData 分支用不到 canvas，注入是为 CMYK 等特殊路径兜底。
 */
let psdCanvasReady = false;
async function ensurePsdCanvas(): Promise<void> {
  if (psdCanvasReady) return;
  const mod = await import("ag-psd");
  mod.initializeCanvas(
    (w: number, h: number) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    },
    (data: Uint8Array) => {
      // 显式标成 ArrayBuffer 视图：TS 5.7 起 Uint8ClampedArray 带 buffer 泛型，
      // 默认的 ArrayBufferLike 不满足 ImageData 构造签名
      const img = data as unknown as { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const cct = c.getContext("2d");
      if (!cct) throw new Error("无法创建画布上下文");
      cct.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
      return c;
    },
    // 直接给原生实现：不经过 canvas，避免 tempCanvas 依赖
    (w: number, h: number) => new ImageData(w, h)
  );
  psdCanvasReady = true;
}

async function makePsdRenderer(bytes: Uint8Array<ArrayBuffer>): Promise<DocRenderer> {
  const { readPsd } = await import("ag-psd");
  await ensurePsdCanvas();
  if (bytes.length > 50 * 1024 * 1024) showMsg("info", "正在解码 PSD，文件较大请稍候…");
  // 先按文件头尺寸做预算检查：readPsd 会直接分配合成图像素，事后再判断就晚了
  const sz = readPsdSize(bytes);
  if (sz && sz.w > 0 && sz.h > 0 && sz.w * sz.h > MAX_DECODE_PIXELS) {
    throw new Error(
      `PSD 为 ${sz.w}×${sz.h}（约 ${((sz.w * sz.h) / 1e6).toFixed(0)} 百万像素），` +
        `超过 ${(MAX_DECODE_PIXELS / 1e6).toFixed(0)} 百万像素上限，已拒绝打开（否则会耗尽内存）`,
    );
  }
  // ag-psd 同时接受 Uint8Array 与 ArrayBuffer；直接传原数组，避免大文件再复制一份内存。
  // useImageData:true 是关键——不传时合成图只写进 psd.canvas，psd.imageData 恒为 undefined，
  // 下面读 id.width 会直接抛错（这是本功能"无法预览"的另一个真因）。
  const psd = readPsd(bytes, {
    skipCompositeImageData: false,
    skipLayerImageData: true,
    skipThumbnail: true,
    useImageData: true,
  });
  const id = psd.imageData as unknown as { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } | undefined;
  if (!id) throw new Error("未能取得 PSD 合成图像");
  const w = id.width, h = id.height;
  return {
    pages: 1,
    naturalWidth: w,
    naturalHeight: h,
    async paint(ctx) {
      // 直接用 id.data：此前多复制一份 Uint8ClampedArray，对大 PSD 是成倍的内存开销
      const tmp = await fitImageDataToCanvas(new ImageData(id.data, w, h));
      ctx.drawImage(tmp, 0, 0, ctx.canvas.width, ctx.canvas.height);
    },
  };
}

/* ----- 加载主流程 ----- */
async function loadFile(path: string): Promise<void> {
  const myLoad = ++loadSeq;
  showLoading(true);
  try {
    const meta = await invoke<{ name: string; ext: string; size: number; created: number; modified: number }>("get_file_meta", { path });
    if (myLoad !== loadSeq) return; // 已有更新的加载在途，丢弃本次结果
    const ext = (meta.ext || "").toLowerCase();

    // 先判定是否支持，不支持则直接提示并不整文件读入内存
    const supported =
      ext === "pdf" || ext === "ai" || imgMime(ext) || ext === "svg" ||
      ext === "tif" || ext === "tiff" || ext === "psd";
    if (!supported) {
      // 必须先清掉上一个文档的上下文：否则界面仍停在旧文档上，
      // 此时点「删除」会误删上一个文件
      exitToLanding();
      openTip(meta.name, ext ? "." + ext.toUpperCase() : "");
      return;
    }

    const b64 = await invoke<string>("read_file_base64", { path });
    if (myLoad !== loadSeq) return;
    const bytes = b64ToBytes(b64);

    let renderer: DocRenderer | null = null;
    let unsupportedReason = "";
    const mime = imgMime(ext);

    if (ext === "pdf" || (ext === "ai" && isPdfHeader(bytes))) {
      renderer = await makePdfRenderer(bytes, myLoad);
    } else if (mime) {
      renderer = await makeImageRenderer(bytes, mime);
    } else if (ext === "svg") {
      renderer = await makeSvgRenderer(decodeSvgText(bytes));
    } else if (ext === "tif" || ext === "tiff") {
      try { renderer = await makeTifRenderer(bytes); }
      catch (e) { unsupportedReason = "TIFF 解析失败：" + errText(e); }
    } else if (ext === "psd") {
      try { renderer = await makePsdRenderer(bytes); }
      catch (e) { unsupportedReason = "PSD 解析失败：" + errText(e); }
    }

    if (myLoad !== loadSeq) return;
    // 换文档前释放上一个文档解码出的资源，避免连开多图时旧 ImageBitmap 一直挂着
    doc?.renderer?.dispose?.();
    doc = { path, name: meta.name, ext, size: meta.size, created: meta.created, modified: meta.modified, renderer, unsupported: !renderer, unsupportedReason };
    curPage = 1;

    $("landing").classList.add("hidden");
    // .viewer 基础态是 display:none，靠 .active 才显示（与 demo 基座一致）；
    // 只移除 .hidden 不够，必须同时加上 .active
    $("viewer").classList.add("active");
    $("viewer").classList.remove("hidden");
    $("docName").textContent = meta.name;
    $("docFmt").textContent = (ext || "—").toUpperCase();

    if (renderer) {
      // doc 赋值后的多次 await 期间可能有新载入请求进来：不再复查 loadSeq 的话，
      // 旧文档的 applyFit 会用旧页尺寸覆盖新文档刚算好的 fit（标签却显示「适应」）
      if (myLoad !== loadSeq) return;
      await applyFit();
      await renderCurrent();
    } else {
      showPlaceholder(unsupportedReason || "该格式暂不支持预览");
    }
    if (myLoad !== loadSeq) return;
    fillInfo();
    updatePageUI();
  } catch (e) {
    // 加密 PDF（pdf.js 抛 PasswordException）给出专门文案，其余保持通用错误
    if ((e as { name?: string })?.name === "PasswordException") {
      showMsg("error", "该 PDF 已加密，暂不支持打开加密文件");
    } else {
      showMsg("error", "读取文件失败：" + String(e));
    }
    console.error(e);
  } finally {
    if (myLoad === loadSeq) showLoading(false);
  }
}

function ensureCanvas(): HTMLCanvasElement {
  const host = $("renderHost");
  let c = host.querySelector<HTMLCanvasElement>("#renderCanvas");
  if (!c) {
    host.innerHTML = "";
    c = document.createElement("canvas");
    c.id = "renderCanvas";
    host.appendChild(c);
  }
  return c;
}
function showPlaceholder(msg: string): void {
  $("renderHost").innerHTML =
    `<div class="unsupported"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>` +
    `<b>${escapeHtml(msg)}</b><span>该文件仍可在右侧信息面板查看基础属性，或用对应软件打开。</span></div>`;
}
/** 第 page 页（1-based）的自然尺寸：优先用 renderer.pageSize（混排页尺寸文档），
 *  未实现或取失败时回退到 naturalWidth/Height（首页尺寸）。 */
async function pageSizeOf(page: number): Promise<{ w: number; h: number }> {
  const r = doc?.renderer;
  if (!r) return { w: 0, h: 0 };
  if (r.pageSize) {
    try { return await r.pageSize(page); } catch { /* 回退到首页尺寸 */ }
  }
  return { w: r.naturalWidth, h: r.naturalHeight };
}

/**
 * 第 page 页的画布像素尺寸。与 doRenderCurrent 的限幅规则同源，必须只有这一处实现。
 * 显示宽度必须以它为基准：canvas.style.width 此前用 naturalWidth 乘 zoom，
 * 而画布像素只有 naturalWidth×限幅系数 —— 用户放大到 100% 以上时，
 * CSS 尺寸会超过真实像素宽（例如 8000px 的图限幅后 4096px，放大后按 8000 显示），
 * 等于把已限幅的像素硬放大 → 画面发糊。
 */
async function pixelSize(page: number = curPage): Promise<{ w: number; h: number }> {
  const { w: nw, h: nh } = await pageSizeOf(page);
  if (nw <= 0 || nh <= 0) return { w: 1, h: 1 };
  const s = Math.min(1, MAX_CANVAS_DIM / Math.max(nw, nh));
  return { w: Math.max(1, Math.round(nw * s)), h: Math.max(1, Math.round(nh * s)) };
}

async function computeFit(page: number = curPage): Promise<number> {
  const el = $("canvas");
  if (!el || !doc?.renderer) return 1;
  // 四周留白，与平移边界同一量级：保证「适应」后四周都有呼吸空间而不是贴边
  const PAD = 36;
  const availW = el.clientWidth - PAD;
  const availH = el.clientHeight - PAD;
  if (availW <= 0 || availH <= 0) return 1;
  const { w, h } = await pixelSize(page);
  // 宽高同时约束：此前只看宽度，竖图按宽度适配后高度超出视口下半屏，
  // 用户看到的是「适应了但还得往下拖/再缩一次」
  return Math.min(1, availW / w, availH / h);
}
/** 把平移偏移限制在「内容超出视口」的范围内。
 *  内容在可视区双向居中（.render-host 是 justify-content:center + align-items:center），
 *  溢出时左右/上下各露出一半，拖拽范围按「溢出量的一半」计算。 */
function clampPan(): void {
  const canvasEl = $("canvas");
  const img = canvasEl.querySelector<HTMLElement>("#renderCanvas");
  if (!img) { panX = 0; panY = 0; }
  else {
    // 内容在可视区居中（CSS align-items:center），因此上下左右都是对称的双向余量：
    // 溢出时各露出一半，拖拽范围按「溢出量的一半」算，与 maxX 同一套逻辑
    const maxX = Math.max(0, (img.offsetWidth - canvasEl.clientWidth) / 2);
    const maxY = Math.max(0, (img.offsetHeight - canvasEl.clientHeight) / 2);
    panX = Math.min(maxX, Math.max(-maxX, panX));
    panY = Math.min(maxY, Math.max(-maxY, panY));
  }
  const host = $("renderHost");
  host.style.transform = panX || panY ? `translate(${panX}px, ${panY}px)` : "";
}
/** 「适应」= 按当前页尺寸重算缩放并复位平移。混排页尺寸文档翻页后
 *  各页尺寸不同，必须每次按页重算，不能沿用首页结果。 */
async function applyFit(): Promise<void> {
  zoom = await computeFit();
  isFit = true;
  /* 「适应」即内容完整可见，平移无意义：重置偏移 */
  panX = 0;
  panY = 0;
  applyZoom();
}
/** 渲染串行链。pdf.js 不允许同一 canvas 并发 render（抛
 *  "Cannot use the same canvas during multiple render() operations"），
 *  且 renderCurrent 里的 canvas.width 赋值会擦掉上一次已渲染的内容。
 *  原实现只靠 renderSeq 在 paint「之后」丢弃过期结果 —— 拦不住过期的 paint 启动，
 *  而 paint 第一条语句就是 await pdf.getPage()，按住方向键快速翻页时
 *  两个 render 必然并发在同一个 canvas 上（报错 + 画布留白）。
 *  这里改为排队执行，并把过期判断前移到 paint 之前。 */
let renderChain: Promise<void> = Promise.resolve();

function renderCurrent(forceSeq?: number): Promise<void> {
  const seq = forceSeq ?? ++renderSeq;
  renderChain = renderChain
    .then(() => {
      if (seq !== renderSeq) return; // 排队期间已有更新请求，过期的不再启动
      return doRenderCurrent(seq);
    })
    .catch(() => {});
  return renderChain;
}

async function doRenderCurrent(seq: number): Promise<void> {
  if (!doc || !doc.renderer) return;
  const canvas = ensureCanvas();
  const ctx = canvas.getContext("2d");
  // 判空而非断言：极少数情况（上下文创建失败/被占用）返回 null，
  // 用 ! 会让后续 clearRect 抛 TypeError 逸出 try，变成未处理的 rejection
  if (!ctx) { showMsg("error", "无法创建画布上下文，渲染中止"); return; }
  // 画布尺寸按当前页自然尺寸与上限（保持比例）缩放，避免超大像素缓冲仅用于缩小显示而 OOM
  const { w: nw, h: nh } = await pixelSize(curPage);
  canvas.width = nw;
  canvas.height = nh;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  try {
    await doc.renderer.paint(ctx, curPage);
  } catch (e) {
    showMsg("error", "渲染当前页失败：" + String(e));
  }
  if (seq !== renderSeq) return; // paint 期间又来了新请求，丢弃过期结果
  applyZoom();
}
function applyZoom(): void {
  // 倍率文字必须无条件更新：占位态（无渲染画布）下早退曾让 zoomVal
  // 停留旧值，缩放状态与 UI 脱节
  $("zoomVal").textContent = isFit ? "适应" : Math.round(zoom * 100) + "%";
  const canvas = $("renderHost").querySelector<HTMLCanvasElement>("#renderCanvas");
  if (!canvas || !doc?.renderer) return;
  // 显示宽度以画布真实像素宽为基准：zoom 语义统一为「相对限幅后的 100%」，
  // applyFit / zoomBy / 拖拽边界用的是同一套尺寸，三者不再互相打架
  canvas.style.width = Math.max(1, Math.round(canvas.width * zoom)) + "px";
  canvas.style.height = "auto";
  /* 缩放后内容尺寸变了：把既有平移夹回合法范围（clampPan 内部完成归零/应用） */
  clampPan();
}
function zoomBy(factor: number): void {
  isFit = false;
  zoom = Math.min(8, Math.max(0.05, zoom * factor));
  applyZoom();
}

/* ----- 信息面板 / 工具栏 ----- */
function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + " MB";
  return (bytes / 1024 / 1024 / 1024).toFixed(2) + " GB";
}
function formatTime(sec: number): string {
  if (!sec) return "—";
  const d = new Date(sec * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
let fillInfoSeq = 0;
async function fillInfo(): Promise<void> {
  if (!doc) return;
  const my = ++fillInfoSeq;
  const ps = await pageSizeOf(curPage);
  // await 期间已翻页：丢弃过期结果。并发两个 fillInfo 时完成顺序不保证，
  // 后启动的先完成、旧页结果后到会覆盖信息面板（「页面尺寸」停在旧页）
  if (my !== fillInfoSeq) return;
  // PDF 的 viewport 尺寸单位是 pt（1/72 英寸），标 px 会误导；AI 本质也是 PDF
  const unit = doc.ext === "pdf" || doc.ext === "ai" ? "pt" : "px";
  const sizeText = ps.w > 0 && ps.h > 0 ? `${Math.round(ps.w)} × ${Math.round(ps.h)} ${unit}` : "—";
  const rows: [string, string][] = [
    ["文件名称", doc.name],
    ["文件格式", EXT_NAME[doc.ext] || (doc.ext ? doc.ext.toUpperCase() + " 文件" : "未知")],
    ["文件大小", formatSize(doc.size)],
    ["页面尺寸", sizeText],
    ["页数", String(doc.renderer?.pages ?? 1)],
    ["创建时间", formatTime(doc.created)],
    ["修改时间", formatTime(doc.modified)],
  ];
  if (doc.unsupported && doc.unsupportedReason) rows.push(["说明", doc.unsupportedReason]);
  $("infoBody").innerHTML = rows
    .map(([k, v]) => `<div class="i-row"><span class="k">${escapeHtml(k)}</span><span class="v">${escapeHtml(v)}</span></div>`)
    .join("");
  const tName = $("tName");
  (tName.querySelector("b") as HTMLElement).textContent = doc.name;
  tName.setAttribute("title", doc.name);
  (tName.querySelector(".t-size") as HTMLElement).textContent = formatSize(doc.size);
}
function updatePageUI(): void {
  const pages = doc?.renderer?.pages ?? 1;
  $("totalPage").textContent = String(pages);
  $("curPage").textContent = String(curPage);
  const multi = pages > 1;
  $("tCenter").classList.toggle("hidden", !multi);
  ($("btnPrev") as HTMLButtonElement).disabled = !multi || curPage <= 1;
  ($("btnNext") as HTMLButtonElement).disabled = !multi || curPage >= pages;
}
function toggleInfo(force?: boolean): void {
  const panel = $("infoPanel");
  const show = force ?? !panel.classList.contains("open");
  // 与 demo 对齐的 .open + transform 过渡：滑入/滑出均有动画；
  // inert 保证关闭（含动画期间）面板不接受焦点与指针事件
  panel.classList.toggle("open", show);
  (panel as HTMLElement & { inert: boolean }).inert = !show;
  panel.setAttribute("aria-hidden", String(!show));
  // 注：面板是绝对定位浮层，不占布局、不改变画布可用宽度，
  // 开合无需重算 fit 缩放（旧实现 toggle .no-info + fitZoom 属无效逻辑，已移除）
}
function flipPage(delta: number): void {
  const pages = doc?.renderer?.pages ?? 1;
  if (pages <= 1) return;
  curPage = Math.min(pages, Math.max(1, curPage + delta));
  const seq = ++renderSeq;
  // 「适应」模式翻页必须按新页重算 fit（applyFit 的注释与 loadFile/resize 均如此约定，
  // 此前唯独漏了翻页链路）：混排页尺寸文档沿用旧倍率会大页溢出、小页偏小，
  // 而缩放标签仍显示「适应」。applyFit 内部最后会 applyZoom，与渲染链收敛一致
  if (isFit) void applyFit();
  void renderCurrent(seq);
  updatePageUI();
  // 信息面板的「页面尺寸」随页刷新：混排页尺寸文档此前恒显示第 1 页的尺寸
  void fillInfo();
}
function exitToLanding(): void {
  if (activePdf) { activePdf.destroy().catch(() => {}); activePdf = null; }
  // 释放上一个文档的解码得到的资源：ImageBitmap 不主动 close 就不会及时回收，
  // 连续预览多张大图会累积到 GB 级直至 OOM 白屏
  doc?.renderer?.dispose?.();
  doc = null;
  // 复位缩放状态：否则上一个文件的倍率 / 适应标记会残留到下一个打开的文件
  zoom = 1;
  isFit = true;
  $("viewer").classList.add("hidden");
  $("viewer").classList.remove("active");
  $("landing").classList.remove("hidden");
  $("renderHost").innerHTML = "";
  /* 复位平移：上一份文档的偏移量与 transform 不能带到下一份 */
  panX = 0;
  panY = 0;
  panDrag = null;
  $("renderHost").style.transform = "";
}

/* ----- 交互绑定 ----- */
/** 解码 SVG 文本：默认 UTF-8；若 XML 声明声明了其他编码（GBK/GB2312，
 *  国内设计工具导出的 SVG 并不罕见），按声明编码解码 —— 硬按 UTF-8 解会把
 *  非 UTF-8 字节静默替换成 U+FFFD，文字全部变「�」 */
function decodeSvgText(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const m = head.match(/<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i);
  if (m) {
    try {
      return new TextDecoder(m[1]).decode(bytes);
    } catch {
      /* 编码名不受支持时回退 UTF-8 */
    }
  }
  return new TextDecoder().decode(bytes);
}

async function pickFiles(): Promise<void> {
  try {
    const picked = await open({
      multiple: true,
      directory: false,
      filters: [{
        name: "支持的文档",
        extensions: ["ai", "psd", "tif", "tiff", "pdf", "svg", "jpg", "jpeg", "png", "bmp", "webp", "gif"],
      }],
    });
    if (!picked) return;
    const paths = Array.isArray(picked) ? picked : [picked];
    if (paths.length > 1) showMsg("info", "已忽略其余文件，仅打开第一个");
    await loadFile(paths[0]);
  } catch (e) {
    showMsg("error", "选择文件失败：" + String(e));
  }
}

async function initDragDrop(): Promise<void> {
  const dropzoneEl = $("dropzone");
  const canvasEl = $("canvas");
  await getCurrentWebview().onDragDropEvent((event) => {
    const t = event.payload.type;
    // 已打开文档时 landing 被隐藏，高亮加在隐藏的 dropzone 上用户完全看不到：
    // 此时改高亮可视的预览画布，提示「可直接拖入新文件替换」
    const hl = doc ? canvasEl : dropzoneEl;
    if (t === "over") hl.classList.add("drag-over");
    else if (t === "leave") hl.classList.remove("drag-over");
    else if (t === "drop") {
      hl.classList.remove("drag-over");
      const paths = event.payload.paths;
      if (paths.length) {
        if (paths.length > 1) showMsg("info", "已忽略其余文件，仅打开第一个");
        void loadFile(paths[0]);
      } else showMsg("info", "未获取到文件");
    }
  });
}

async function onDelete(): Promise<void> {
  if (!doc) return;
  if (!hasTauri) { showMsg("info", "删除仅在应用内可用"); return; }
  // 确认框弹出前先快照目标：对话框存续期间 doc 可能被其他加载调包，
  // 否则会删掉用户没有确认的那个文件
  const target = { path: doc.path, name: doc.name };
  const ok = await ask(`确定要将「${target.name}」移入回收站吗？`, { title: "删除文件", kind: "warning" });
  if (!ok) return;
  try {
    await invoke("delete_file", { path: target.path });
    // 如实提示：U 盘 / 移动硬盘 / 网络盘 / 回收站已满或被关闭时，Windows 会直接
    // 永久删除。此时笼统说「已移入回收站」会让用户以为还能还原而不做备份。
    showMsg("success", "已删除。若所在磁盘不支持回收站则为永久删除，请确认已备份。");
    // 确认框存续期间可能已经打开了新文档：那时无条件清屏会把新文档一并关掉
    if (doc?.path === target.path) exitToLanding();
  } catch (e) {
    showMsg("error", "删除失败：" + String(e));
  }
}

let fsBusy = false;
async function onFullscreen(): Promise<void> {
  if (!hasTauri) { showMsg("info", "全屏仅在应用内可用"); return; }
  // 切换进行中忽略新点击：连点两次会在过渡期读到同一状态而相互抵消，
  // 表现为「点了没反应」；同时避免上一次 setFullscreen 尚未完成时的竞态
  if (fsBusy) return;
  fsBusy = true;
  try {
    const win = getCurrentWindow();
    const target = !(await win.isFullscreen());
    await win.setFullscreen(target);
  } catch (e) {
    showMsg("error", "切换全屏失败：" + errText(e));
  } finally {
    // 略晚于窗口过渡释放，既防抖又不影响正常再次点击
    setTimeout(() => { fsBusy = false; }, 300);
  }
}

async function onPrint(): Promise<void> {
  const canvas = $("renderHost").querySelector<HTMLCanvasElement>("#renderCanvas");
  if (!canvas) { showMsg("info", "当前格式不支持打印预览"); return; }
  let url = "";
  try {
    // toBlob 而非 toDataURL：大画布转 base64 字符串会瞬时产生数十 MB
    // 内存尖峰（base64 还要再膨胀 33%），toBlob 异步编码且直出二进制
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("画布编码失败");
    url = URL.createObjectURL(blob);
  } catch (e) {
    showMsg("error", "生成打印内容失败：" + errText(e));
    return;
  }

  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:none;";
  document.body.appendChild(iframe);
  const w = iframe.contentWindow;
  const idoc = iframe.contentDocument;
  if (!w || !idoc) { iframe.remove(); URL.revokeObjectURL(url); showMsg("info", "打印不可用"); return; }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
    URL.revokeObjectURL(url);
  };

  try {
    idoc.open();
    /* 关键：不能用 <img onload="window.print()"> 这样的内联事件属性。
       Tauri 注入的 CSP（script-src 'self'）会拦截内联事件处理器，
       图片加载完成后 print 永不触发、且控制台外无任何提示 —— 表现为「点了没反应」。
       事件一律用 addEventListener 绑定；样式同理改为 <style> 元素而非 style 属性。 */
    idoc.write(
      '<!doctype html><html><head><meta charset="utf-8"><title>打印</title>' +
      "<style>html,body{margin:0;padding:0;background:#fff;}img{display:block;max-width:100%;}</style>" +
      '</head><body><img id="lv-print-img" alt=""></body></html>'
    );
    idoc.close();
  } catch (e) {
    cleanup();
    showMsg("error", "打印初始化失败：" + errText(e));
    return;
  }

  const img = idoc.getElementById("lv-print-img") as HTMLImageElement | null;
  if (!img) { cleanup(); showMsg("error", "打印初始化失败"); return; }

  img.addEventListener("load", () => {
    try {
      w.print();
    } catch (e) {
      cleanup();
      showMsg("error", "调起打印失败：" + errText(e));
      return;
    }
    // 打印对话框关闭后清理；afterprint 在部分环境不触发，用超时兜底
    setTimeout(cleanup, 1500);
  });
  img.addEventListener("error", () => {
    cleanup();
    showMsg("error", "打印内容加载失败");
  });
  w.addEventListener("afterprint", cleanup);
  img.src = url;
  // 终极兜底：图片始终没触发 load / error 时不至于残留隐藏 iframe
  setTimeout(cleanup, 15000);
}

function initViewerInteractions(): void {
  $("btnPrev").addEventListener("click", () => flipPage(-1));
  $("btnNext").addEventListener("click", () => flipPage(1));
  $("btnZoomIn").addEventListener("click", () => zoomBy(1.25));
  $("btnZoomOut").addEventListener("click", () => zoomBy(1 / 1.25));
  $("zoomReset").addEventListener("click", () => void applyFit());
  $("btnInfo").addEventListener("click", () => toggleInfo());
  $("btn-info-close").addEventListener("click", () => toggleInfo(false));
  $("btnOpenFile").addEventListener("click", () => void pickFiles());
  $("btnFullscreen").addEventListener("click", () => void onFullscreen());
  $("btnDelete").addEventListener("click", () => void onDelete());
  $("btnPrint").addEventListener("click", onPrint);
  window.addEventListener("keydown", (e) => {
    // Esc 优先级：版权弹窗 → 暂不支持弹窗 → 退出全屏 → （无文档时到此为止）
    if (e.key === "Escape") {
      if ($("aboutModal").classList.contains("show")) { closeAbout(); return; }
      if ($("tipModal").classList.contains("show")) { closeTip(); return; }
      // 全屏退出必须在 !doc 守卫之前：全屏态删除文件回到 landing 后 doc=null，
      // 若放后面用户会被困在全屏里无法退出
      if (hasTauri) {
        getCurrentWindow().isFullscreen()
          .then((fs) => { if (fs) void onFullscreen(); })
          .catch(() => {});
      }
      return;
    }
    // 弹窗打开时不响应快捷键（含 Ctrl+O）：遮罩期间按键只应属于弹窗本身
    if ($("aboutModal").classList.contains("show") || $("tipModal").classList.contains("show")) return;
    // Ctrl+O 打开文件：landing 与 viewer 态都要可用 —— 此前 viewer 态换文件只剩拖放一条路
    if ((e.ctrlKey || e.metaKey) && (e.key === "o" || e.key === "O")) {
      e.preventDefault();
      void pickFiles();
      return;
    }
    if (!doc || $("viewer").classList.contains("hidden")) return;
    if (e.key === "ArrowLeft") flipPage(-1);
    else if (e.key === "ArrowRight") flipPage(1);
  });
  const canvasEl = $("canvas");
  canvasEl.addEventListener("wheel", (e) => {
    // 占位态（无 renderer / 无画布）不缩放：此前静默改 zoom/isFit，
    // 等打开下一个文件时残留的倍率会突然生效
    if (!doc || !doc.renderer || $("viewer").classList.contains("hidden")) return;
    e.preventDefault();
    // 触控板双指横扫（deltaX≠0、deltaY=0）是平移手势：此前 deltaY<0 恒为假，
    // 每个事件都被当成「缩小」，一次横扫就把倍率打到 0.05 下限
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  }, { passive: false });
  /* ----- 长按左键拖动平移：滚轮放大超出视口后，按住拖动查看隐藏部分。
     Pointer Events 统一鼠标/触屏；setPointerCapture 保证移出画布也持续跟踪。
     内容未超出视口时 clampPan 会把偏移压回 0，表现为拖不动（符合预期）。 ----- */
  canvasEl.addEventListener("pointerdown", (e) => {
    // 缩放胶囊等按钮嵌在 #canvas 内部：按钮上的按下事件会冒泡到这里，
    // 而 setPointerCapture 会把后续 pointerup/click 重定向到画布，
    // 按钮自身的 click 监听将永远不触发（表现为所有胶囊按钮「单击失效，
    // 双击才走画布的 dblclick 适应」）。命中按钮时绝不启动捕获。
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    if (e.button !== 0) return;
    if (!doc || !doc.renderer || $("viewer").classList.contains("hidden")) return;
    if (!canvasEl.querySelector("#renderCanvas")) return; // 占位态无内容可拖
    panDrag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, baseX: panX, baseY: panY };
    canvasEl.setPointerCapture(e.pointerId);
    canvasEl.classList.add("dragging");
  });
  canvasEl.addEventListener("pointermove", (e) => {
    if (!panDrag || e.pointerId !== panDrag.id) return;
    panX = panDrag.baseX + (e.clientX - panDrag.startX);
    panY = panDrag.baseY + (e.clientY - panDrag.startY);
    clampPan();
  });
  const endPanDrag = (e: PointerEvent): void => {
    if (!panDrag || e.pointerId !== panDrag.id) return;
    panDrag = null;
    canvasEl.classList.remove("dragging");
    try { canvasEl.releasePointerCapture(e.pointerId); } catch { /* 已释放 */ }
  };
  canvasEl.addEventListener("pointerup", endPanDrag);
  canvasEl.addEventListener("pointercancel", endPanDrag);
  canvasEl.addEventListener("dblclick", () => void applyFit());
  // 窗口缩放 / 最大化 / 全屏：可用宽度变了，「适应」模式需按新宽度重算，
  // 手动倍率则原样保留（用户主动放大后不该被 resize 打回），
  // 但平移范围要重新钳制：否则缩小窗口后内容可能整个滑出可视区
  window.addEventListener("resize", () => {
    if (!doc || $("viewer").classList.contains("hidden")) return;
    if (isFit) void applyFit();
    else clampPan();
  });
}

/* ============================================================
   启动
   ============================================================ */
initTheme();
void initAbout();
if (hasTauri) {
  initWindowControls();
  void initDragDrop();
}
$("dropzone").addEventListener("click", () => void pickFiles());
initViewerInteractions();
initTipModal();

/* ===== 原生软件感：禁右键菜单（输入框保留，便于粘贴） ===== */
document.addEventListener("contextmenu", (e) => {
  const t = e.target;
  if (t instanceof HTMLElement && t.closest("input, textarea, [contenteditable]")) return;
  e.preventDefault();
});
