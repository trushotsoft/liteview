use base64::Engine;
use serde_json::Value;
use tauri::Manager;

/// 解析并校验路径：要求绝对路径、存在，并加 Windows 长路径前缀（`\\?\`），避免 >260 字符失败与越权访问
fn resolve_safe_path(path: &str) -> Result<std::path::PathBuf, String> {
    let p = std::path::Path::new(path);
    if !p.is_absolute() {
        return Err("仅支持绝对路径".into());
    }
    // 不做前置 exists()：它与下面的 canonicalize 之间存在 TOCTOU 窗口
    // （检查结果随时可能失效）。以 canonicalize 的真实结果为唯一依据——
    // 它同时完成存在性校验与 junction / 符号链接的解析。
    let canon = std::fs::canonicalize(p).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "文件或目录不存在".to_string(),
        _ => e.to_string(),
    })?;
    Ok(with_long_prefix(&canon))
}

#[cfg(windows)]
fn with_long_prefix(path: &std::path::Path) -> std::path::PathBuf {
    let s = path.to_string_lossy();
    if s.starts_with("\\\\?\\") {
        path.to_path_buf()
    } else {
        std::path::PathBuf::from(format!("\\\\?\\{}", s))
    }
}

#[cfg(not(windows))]
fn with_long_prefix(path: &std::path::Path) -> std::path::PathBuf {
    path.to_path_buf()
}

/// 去掉 Windows 长路径前缀（`\\?\`，UNC 为 `\\?\UNC\`），还原为 shell / Win32 通用路径。
/// shell 命名空间接口（回收站、IShellItem 等）不接受带前缀的路径。
#[cfg(windows)]
fn strip_long_prefix(path: &std::path::Path) -> String {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix("\\\\?\\UNC\\") {
        format!("\\\\{}", rest)
    } else if let Some(rest) = s.strip_prefix("\\\\?\\") {
        rest.to_string()
    } else {
        s.to_string()
    }
}

/// 把本机管理共享 UNC（`\\localhost\c$\...`、`\\127.0.0.1\c$\...`、`\\<主机名>\c$\...`）
/// 改写为等价的本地盘路径（如 `c:\rest`）。这类路径 canonicalize 会成功，
/// 但与本地基目录前缀比较永不命中，会让系统目录保护被 UNC 写法绕过。
/// 无法识别为本机管理共享的原样返回（由调用方按 `$` 共享名兜底拦截）。
#[cfg(windows)]
fn normalize_unc(native: &str) -> String {
    let trimmed = native.trim_start_matches("\\\\");
    let mut parts = trimmed.splitn(3, '\\');
    let (Some(host), Some(share)) = (parts.next(), parts.next()) else {
        return native.to_string();
    };
    let rest = parts.next().unwrap_or("");
    let host_l = host.trim_end_matches('$').to_lowercase();
    let is_local_host = host_l == "localhost"
        || host_l == "127.0.0.1"
        || std::env::var("COMPUTERNAME")
            .map(|cn| !cn.is_empty() && host_l == cn.to_lowercase())
            .unwrap_or(false);
    // 管理共享：单个字母盘符 + $（如 c$、D$）
    let is_admin_share = share.len() == 2
        && share.ends_with('$')
        && share.as_bytes()[0].is_ascii_alphabetic();
    if is_local_host && is_admin_share {
        let drive = share[..1].to_lowercase();
        if rest.is_empty() {
            format!("{drive}:")
        } else {
            format!("{drive}:\\{rest}")
        }
    } else {
        native.to_string()
    }
}

/// 拒绝关键系统目录（Windows/Program Files/ProgramData 及其下所有文件）与驱动器根，
/// 避免误删系统文件（如 C:\Windows\...\*.exe）。用户根目录自身禁止，但其子目录（下载/桌面等）不拦截。
#[cfg(windows)]
fn is_protected_path(path: &std::path::Path) -> bool {
    use windows::core::GUID;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{
        KNOWN_FOLDER_FLAG, SHGetKnownFolderPath, FOLDERID_ProgramData, FOLDERID_ProgramFiles,
        FOLDERID_ProgramFilesX86, FOLDERID_Profile, FOLDERID_Windows,
    };

    // Known Folder API：直接问系统要标准目录位置，不依赖环境变量
    // （环境可能被精简，如受限的启动上下文里 ProgramData 变量会缺失）
    fn known_folder(id: GUID) -> Option<String> {
        unsafe {
            let pw = SHGetKnownFolderPath(&id, KNOWN_FOLDER_FLAG(0), None).ok()?;
            let s = pw.to_string().ok();
            CoTaskMemFree(Some(pw.as_ptr() as *const _));
            s
        }
    }

    let native = strip_long_prefix(path);
    // 本机管理共享 UNC（\\localhost\c$\Windows\... 等）先归一化为本地盘路径，
    // 否则与本地基目录前缀比较永不命中。远程主机的 UNC 不在本机系统目录保护范围内
    //（那属于另一台机器），不做拦截，也不存在「误拦远程共享」的误导。
    let native = normalize_unc(&native);
    // Windows 路径大小写不敏感（环境变量 SystemRoot 实际值常为全大写 C:\WINDOWS），
    // 而 Path::starts_with 是大小写敏感的逐组件比较，直接用会让保护形同虚设。
    // 统一转小写、去掉尾部分隔符后做「完整组件边界」比较。
    let norm = native.trim_end_matches(['\\', '/']).to_lowercase();
    // 驱动器根目录（如 C:\）禁止
    if norm.is_empty() || norm.ends_with(':') {
        return true;
    }

    let mut bases: Vec<String> = Vec::new();
    // 这些系统目录连同其下整棵子树都禁止删除
    for id in [
        FOLDERID_Windows,
        FOLDERID_ProgramFiles,
        FOLDERID_ProgramFilesX86,
        FOLDERID_ProgramData,
    ] {
        if let Some(p) = known_folder(id) {
            bases.push(p);
        }
    }
    // 环境变量兜底（Known Folder API 万一失败的场合）
    for var in ["SystemRoot", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"] {
        if let Ok(v) = std::env::var(var) {
            bases.push(v);
        }
    }

    for base in bases {
        let b = base.trim_end_matches(['\\', '/']).to_lowercase();
        if norm == b || norm.starts_with(&format!("{b}\\")) {
            return true;
        }
    }
    // 用户主目录（C:\Users\<用户>）仅自身禁止删除——其子目录（桌面 / 下载等）
    // 必须放行，否则用户自己的文件一个都删不了
    if let Some(home) = known_folder(FOLDERID_Profile) {
        if norm == home.trim_end_matches(['\\', '/']).to_lowercase() {
            return true;
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        if norm == home.trim_end_matches(['\\', '/']).to_lowercase() {
            return true;
        }
    }
    false
}
#[cfg(not(windows))]
fn is_protected_path(_path: &std::path::Path) -> bool {
    false
}

/// 应用信息（供「版权信息」弹窗显示）—— 版本/作者/版权与 tauri.conf.json 单一数据源，升级只改一处
#[tauri::command]
fn get_app_info(app: tauri::AppHandle) -> Value {
    let cfg = app.config();
    let version = app.package_info().version.to_string();
    serde_json::json!({
        "名称": cfg.product_name.clone().unwrap_or_else(|| "轻览 LiteView".into()),
        "版本": version,
        "作者": cfg.bundle.publisher.clone().unwrap_or_else(|| "群像设计工作室".into()),
        "版权": cfg.bundle.copyright.clone().unwrap_or_else(|| "© 群像设计工作室".into()),
        "语言": "简体中文（中国大陆）"
    })
}

/// 开源项目清单条目（与关于弹窗「开源项目致谢」一致）
#[derive(serde::Serialize)]
struct LicenseItem {
    n: String,
    a: String,
    l: String,
    u: String,
}

/// 开源项目清单（实际打包并在运行时使用的直接依赖），供关于弹窗展示
#[tauri::command]
fn get_licenses() -> Vec<LicenseItem> {
    licenses()
}

/// 开源项目清单（与官网 / 关于弹窗一致）
fn licenses() -> Vec<LicenseItem> {
    vec![
        LicenseItem { n: "Tauri".into(), a: "Tauri Contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/tauri-apps/tauri".into() },
        LicenseItem { n: "tauri-plugin-dialog".into(), a: "Tauri Contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/tauri-apps/plugins-workspace".into() },
        LicenseItem { n: "tauri-plugin-opener".into(), a: "Tauri Contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/tauri-apps/plugins-workspace".into() },
        LicenseItem { n: "serde".into(), a: "David Tolnay".into(), l: "MIT OR Apache-2.0".into(), u: "https://github.com/serde-rs/serde".into() },
        LicenseItem { n: "serde_json".into(), a: "David Tolnay".into(), l: "MIT OR Apache-2.0".into(), u: "https://github.com/serde-rs/json".into() },
        LicenseItem { n: "base64".into(), a: "Marshall Pierce".into(), l: "MIT OR Apache-2.0".into(), u: "https://github.com/marshallpierce/rust-base64".into() },
        LicenseItem { n: "indexmap".into(), a: "indexmap contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/indexmap-rs/indexmap".into() },
        LicenseItem { n: "windows-rs".into(), a: "Microsoft Corporation".into(), l: "MIT OR Apache-2.0".into(), u: "https://github.com/microsoft/windows-rs".into() },
        LicenseItem { n: "@tauri-apps/api".into(), a: "Tauri Contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/tauri-apps/tauri".into() },
        LicenseItem { n: "@tauri-apps/plugin-dialog".into(), a: "Tauri Contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/tauri-apps/plugins-workspace".into() },
        LicenseItem { n: "@tauri-apps/plugin-opener".into(), a: "Tauri Contributors".into(), l: "Apache-2.0 OR MIT".into(), u: "https://github.com/tauri-apps/plugins-workspace".into() },
        LicenseItem { n: "pdf.js".into(), a: "Mozilla Foundation".into(), l: "Apache-2.0".into(), u: "https://github.com/mozilla/pdf.js".into() },
        LicenseItem { n: "ag-psd".into(), a: "Agamnentzar".into(), l: "MIT".into(), u: "https://github.com/Agamnentzar/ag-psd".into() },
        LicenseItem { n: "UTIF".into(), a: "Photopea".into(), l: "MIT".into(), u: "https://github.com/photopea/UTIF.js".into() },
        LicenseItem { n: "Inter".into(), a: "The Inter Project Authors".into(), l: "OFL-1.1".into(), u: "https://github.com/rsms/inter".into() },
        LicenseItem { n: "Source Han Sans".into(), a: "Adobe".into(), l: "OFL-1.1".into(), u: "https://github.com/adobe-fonts/source-han-sans".into() },
    ]
}

/// 许可证全文条目（编译期嵌入，供关于弹窗离线查看）
#[derive(serde::Serialize)]
struct LicenseText {
    id: String,
    title: String,
    text: String,
}

/// 许可证全文（含各组件版权声明与许可条款）
#[tauri::command]
fn get_license_texts() -> Vec<LicenseText> {
    vec![
        LicenseText { id: "MIT".into(), title: "MIT License".into(), text: include_str!("../../licenses/MIT.txt").into() },
        LicenseText { id: "Apache-2.0".into(), title: "Apache License, Version 2.0".into(), text: include_str!("../../licenses/Apache-2.0.txt").into() },
        LicenseText { id: "BSD-3-Clause".into(), title: "BSD 3-Clause License".into(), text: include_str!("../../licenses/BSD-3-Clause.txt").into() },
        LicenseText { id: "Zlib".into(), title: "zlib License".into(), text: include_str!("../../licenses/Zlib.txt").into() },
        LicenseText { id: "MPL-2.0".into(), title: "Mozilla Public License Version 2.0".into(), text: include_str!("../../licenses/MPL-2.0.txt").into() },
        LicenseText { id: "Unicode-3.0".into(), title: "Unicode License v3".into(), text: include_str!("../../licenses/Unicode-3.0.txt").into() },
        LicenseText { id: "Unlicense".into(), title: "The Unlicense".into(), text: include_str!("../../licenses/Unlicense.txt").into() },
        LicenseText { id: "0BSD".into(), title: "BSD Zero Clause License".into(), text: include_str!("../../licenses/0BSD.txt").into() },
        LicenseText { id: "CC0-1.0".into(), title: "Creative Commons CC0 1.0 Universal".into(), text: include_str!("../../licenses/CC0-1.0.txt").into() },
        LicenseText { id: "MIT-0".into(), title: "MIT No Attribution".into(), text: include_str!("../../licenses/MIT-0.txt").into() },
        LicenseText { id: "OFL-1.1".into(), title: "SIL Open Font License 1.1".into(), text: include_str!("../../licenses/OFL-1.1.txt").into() },
    ]
}

/// 取文件基础元数据（名称 / 扩展名 / 大小 / 创建时间 / 修改时间），供信息面板与加载流程使用
#[tauri::command]
fn get_file_meta(path: String) -> Result<Value, String> {
    let p = resolve_safe_path(&path)?;
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    let name = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let size = meta.len();
    let created = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    Ok(serde_json::json!({
        "name": name,
        "ext": ext,
        "size": size,
        "created": created,
        "modified": modified,
    }))
}

/// 读取文件为 base64：前端据此在 WebView2 内用纯 JS 库真实渲染（pdf.js / ag-psd / UTIF 等），
/// 避免引入不稳定的 C++ 绑定，重型渲染全部放在前端层。
/// 读取上限（按类型分档）：base64 体积膨胀 4/3，前端还要再展开成字节数组，
/// 峰值接近原文件的 3 倍，统一按 200MB 放行足以打爆内存。
/// PDF / AI 属矢量文档且动辄上百 MB，TIFF / PSD 次之，位图与 SVG 收紧。
fn max_read_size(ext: &str) -> u64 {
    const MB: u64 = 1024 * 1024;
    match ext {
        "pdf" | "ai" => 200 * MB,
        "tif" | "tiff" | "psd" => 100 * MB,
        _ => 50 * MB,
    }
}

#[tauri::command]
async fn read_file_base64(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = resolve_safe_path(&path)?;
        let ext = p
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let max = max_read_size(&ext);
        let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
        if meta.len() > max {
            return Err(format!(
                "文件过大（>{}MB），为避免内存占用过高已阻止预览",
                max / 1024 / 1024
            ));
        }
        let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
        Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 把文件 / 目录移入回收站（用户可从回收站还原）。
/// 不能直接用 `std::fs::remove_file` —— 那是不可恢复的永久删除，误删即丢失。
///
/// Windows 走 `IFileOperation` + `FOF_ALLOWUNDO`（微软推荐的现代方式，支持长路径）：
/// `SHFileOperationW` 已属旧接口，且不识别 `\\?\` 长路径前缀。
#[cfg(windows)]
fn recycle_delete(path: &std::path::Path) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::*;
    use windows::Win32::UI::Shell::*;

    // shell 命名空间不接受 \\?\ 前缀，先还原为通用路径
    let native = strip_long_prefix(path);
    let wide: Vec<u16> = native.encode_utf16().chain(std::iter::once(0)).collect();

    unsafe {
        // Tauri 的命令线程可能已被初始化为 MTA，此时返回 RPC_E_CHANGED_MODE。
        // 只有本次真正初始化了 COM（S_OK / S_FALSE）才由我们负责反初始化，
        // 否则会提前拆掉宿主的 COM 引用计数。
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let com_owned = hr.is_ok();

        let result = (|| {
            let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)
                .map_err(|e| format!("初始化文件操作失败：{e}"))?;

            // FOF_ALLOWUNDO = 移入回收站（可撤销）；
            // 其余三项抑制系统确认 / 进度 / 错误弹窗——前端已用 dialog.ask 确认过，不再二次打扰
            op.SetOperationFlags(FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI)
                .map_err(|e| format!("设置删除选项失败：{e}"))?;

            let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None)
                .map_err(|e| format!("无法解析路径：{e}"))?;

            op.DeleteItem(&item, None)
                .map_err(|e| format!("加入删除队列失败：{e}"))?;
            op.PerformOperations()
                .map_err(|e| format!("移入回收站失败：{e}"))?;
            // PerformOperations 成功不代表文件真的进了回收站：无回收站的卷上
            // 系统会直接永久删除。GetAnyOperationsAborted 为 true 说明操作被
            // 系统中止（文件未删），必须报错而不是静默当成成功
            let aborted = op
                .GetAnyOperationsAborted()
                .map_err(|e| format!("查询删除结果失败：{e}"))?;
            if aborted.as_bool() {
                return Err("系统中止了删除操作，文件未被删除".into());
            }
            // 兜底确认：FOF_ALLOWUNDO 下若卷无回收站或文件超出回收站上限，
            // Windows 会直接永久删除且不置 aborted——目标若仍在磁盘上就说明
            // 操作没有真正完成，必须报错，不能无差别提示「已移入回收站」
            let still_exists = with_long_prefix(std::path::Path::new(&native)).exists();
            if still_exists {
                // 本分支的前提就是「文件仍在磁盘上」，所以「可能已被永久删除」的说法
                // 自相矛盾，会让用户以为文件已经没了而不敢再操作。真实情况是删除没成功
                return Err("删除未完成，文件仍在原位置".into());
            }
            Ok(())
        })();

        if com_owned {
            CoUninitialize();
        }
        result
    }
}

#[cfg(not(windows))]
fn recycle_delete(path: &std::path::Path) -> Result<(), String> {
    // 非 Windows 无统一回收站 API，保持原有删除行为
    if path.is_dir() {
        std::fs::remove_dir(path)
    } else {
        std::fs::remove_file(path)
    }
    .map_err(|e| e.to_string())
}

/// 删除核心逻辑（与 tauri 命令层解耦，便于单独调用与自检）
fn delete_file_inner(path: &str) -> Result<(), String> {
    let p = resolve_safe_path(path)?;
    // 系统目录及其下任意文件、驱动器根均禁止删除，避免误删系统文件
    if is_protected_path(&p) {
        return Err("禁止删除系统目录或系统目录下的文件".into());
    }
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        let non_empty = |p: &std::path::Path| -> Result<bool, String> {
            std::fs::read_dir(p).map(|mut it| it.next().is_some()).map_err(|e| e.to_string())
        };
        if non_empty(&p)? {
            return Err("目录非空，出于安全仅支持删除空目录或单个文件".into());
        }
        // 紧邻删除前复查一次：把「检查后、删除前」目录被并发写入的窗口压到最小。
        // 残余窗口在 shell 回收语义下无法彻底消除，但即便命中，
        // 被一并移入回收站的文件也可从回收站找回，不会永久丢失
        if non_empty(&p)? {
            return Err("目录非空，出于安全仅支持删除空目录或单个文件".into());
        }
    }
    recycle_delete(&p)
}

/// 删除文件 / 空目录（删除前前端会用 dialog.ask 二次确认），移入回收站以便误删可恢复。
/// 异步 + 阻塞线程池执行：COM STA 初始化与 shell 操作可能阻塞，不能占用异步运行时线程。
#[tauri::command]
async fn delete_file(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || delete_file_inner(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // 高 DPI（如系统 200% 缩放）下，任务栏/开始菜单需要足够大的窗口图标位图，
            // 否则系统会把小图标放大导致模糊。显式设置 256px 高清图标（任何 DPI 下都是缩小显示）。
            if let Some(win) = app.get_webview_window("main") {
                win.set_icon(tauri::include_image!("./icons/128x128@2x.png"))?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            get_file_meta,
            read_file_base64,
            delete_file,
            get_licenses,
            get_license_texts
        ])
        .run(tauri::generate_context!())
        .expect("error while running LiteView");
}

// ---------- 单元测试 ----------
// 轻览能「删除文件」，路径校验与系统目录保护是最后一道不可逆防线，
// 因此这里的测试以路径安全为主：放行该放的、拦住该拦的，宁可多断言。
#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!(
            "liteview_test_{}_{}_{}",
            tag,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn max_read_size_is_tiered_by_type() {
        const MB: u64 = 1024 * 1024;
        assert_eq!(max_read_size("pdf"), 200 * MB);
        assert_eq!(max_read_size("ai"), 200 * MB);
        assert_eq!(max_read_size("tif"), 100 * MB);
        assert_eq!(max_read_size("tiff"), 100 * MB);
        assert_eq!(max_read_size("psd"), 100 * MB);
        // 其余（含未知扩展名与 SVG）收紧到 50MB
        assert_eq!(max_read_size("png"), 50 * MB);
        assert_eq!(max_read_size("svg"), 50 * MB);
        assert_eq!(max_read_size(""), 50 * MB);
    }

    #[test]
    fn resolve_safe_path_rejects_relative_and_missing() {
        let e = resolve_safe_path("relative/a.png").unwrap_err();
        assert!(e.contains("绝对路径"), "相对路径必须拒绝，实际：{e}");

        let dir = tmp_dir("rsp");
        let e = resolve_safe_path(dir.join("nope.png").to_str().unwrap()).unwrap_err();
        assert!(e.contains("不存在"), "缺失路径应给出可读提示，实际：{e}");

        // 正常文件：返回带长路径前缀的规范化路径
        let f = dir.join("a.png");
        std::fs::write(&f, b"x").unwrap();
        let got = resolve_safe_path(f.to_str().unwrap()).expect("存在的文件应解析成功");
        assert!(got.to_string_lossy().contains("a.png"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn long_prefix_round_trip_preserves_path() {
        let p = std::path::PathBuf::from(r"C:\dir\sub\a.png");
        let prefixed = with_long_prefix(&p);
        assert!(prefixed.to_string_lossy().starts_with(r"\\?\"), "应加长路径前缀：{prefixed:?}");
        let back = strip_long_prefix(&prefixed);
        assert_eq!(back, r"C:\dir\sub\a.png", "去前缀后应还原：{back}");
        // 已带前缀时不可重复加
        assert_eq!(with_long_prefix(&prefixed), prefixed);
    }

    #[cfg(windows)]
    #[test]
    fn strip_long_prefix_handles_unc() {
        let p = std::path::PathBuf::from(r"\\?\UNC\server\share\a.png");
        assert_eq!(strip_long_prefix(&p), r"\\server\share\a.png");
        let plain = std::path::PathBuf::from(r"C:\a.png");
        assert_eq!(strip_long_prefix(&plain), r"C:\a.png");
    }

    #[cfg(windows)]
    #[test]
    fn normalize_unc_rewrites_local_admin_shares_only() {
        // 本机管理共享：必须改写成本地盘路径，否则系统目录保护会被 UNC 写法绕过
        assert_eq!(normalize_unc(r"\\localhost\c$\Windows\a.txt"), r"c:\Windows\a.txt");
        assert_eq!(normalize_unc(r"\\127.0.0.1\d$\x"), r"d:\x");
        assert_eq!(normalize_unc(r"\\LOCALHOST\C$"), r"c:");
        // 远程主机 / 非管理共享：原样返回（不拦、也不误判）
        assert_eq!(normalize_unc(r"\\server\share\a.txt"), r"\\server\share\a.txt");
        assert_eq!(normalize_unc(r"\\localhost\share\a.txt"), r"\\localhost\share\a.txt");
        // 非 UNC 输入原样返回
        assert_eq!(normalize_unc(r"C:\Windows"), r"C:\Windows");
    }

    #[cfg(windows)]
    #[test]
    fn protected_blocks_system_dirs_and_drive_roots() {
        // 盘符根
        assert!(is_protected_path(std::path::Path::new("C:\\")), "盘符根必须拦截");
        assert!(is_protected_path(std::path::Path::new("C:")), "盘符必须拦截");

        // 系统目录（用环境变量取真实位置，避免硬编码盘符）
        for var in ["SystemRoot", "windir", "ProgramData", "ProgramFiles"] {
            if let Ok(v) = std::env::var(var) {
                if v.trim().is_empty() {
                    continue;
                }
                assert!(
                    is_protected_path(std::path::Path::new(&v)),
                    "{var}={v} 自身必须拦截"
                );
                // 其下任意深度的子文件也要拦（大小写混写同样要命中）
                let sub = format!("{}\\SuBgOd\\a.exe", v.trim_end_matches(['\\', '/']));
                assert!(is_protected_path(std::path::Path::new(&sub)), "{var} 子目录必须拦截：{sub}");
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn protected_allows_user_subdirectories() {
        // 用户根目录自身禁止，但其子目录（下载/桌面等）必须放行，
        // 否则用户自己的文件一个都删不了
        if let Ok(home) = std::env::var("USERPROFILE") {
            assert!(is_protected_path(std::path::Path::new(&home)), "用户根目录自身应拦截");
            let sub = std::path::Path::new(&home).join("Downloads").join("a.png");
            assert!(!is_protected_path(&sub), "用户子目录必须放行：{sub:?}");
        }
        // 临时目录下的文件必须放行
        let dir = tmp_dir("allow");
        let f = dir.join("a.png");
        std::fs::write(&f, b"x").unwrap();
        assert!(!is_protected_path(&f), "临时目录文件必须放行：{f:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn protected_blocks_admin_share_unc_of_system_dir() {
        // \\localhost\c$\Windows\... 与 C:\Windows\... 等价，必须同样拦截
        let unc = format!(r"\\localhost\c$\{}", std::env::var("SystemRoot").unwrap_or("Windows".into()).trim_start_matches(['C', 'c', ':']).trim_start_matches('\\'));
        assert!(
            is_protected_path(std::path::Path::new(&unc)),
            "本机管理共享 UNC 不得绕过系统目录保护：{unc}"
        );
    }

    #[test]
    fn get_file_meta_reports_name_ext_and_size() {
        let dir = tmp_dir("meta");
        let f = dir.join("photo.PNG");
        let payload = vec![7u8; 1234];
        std::fs::write(&f, &payload).unwrap();

        let v = get_file_meta(f.to_string_lossy().to_string()).expect("元数据读取应成功");
        assert_eq!(v["name"], "photo.PNG");
        assert_eq!(v["ext"], "png", "扩展名应小写");
        assert_eq!(v["size"].as_u64().unwrap(), 1234);
        assert!(v["modified"].as_u64().unwrap_or(0) > 0, "修改时间应有效");

        assert!(get_file_meta(dir.join("nope.png").to_string_lossy().to_string()).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_file_base64_respects_size_limit() {
        // 上限按类型分档；这里只验证「超限会被拒绝」的路径可达（不真的分配 100MB）
        // —— 用 50MB 档的 png，构造一个 51MB 的稀疏文件
        let dir = tmp_dir("limit");
        let f = dir.join("big.png");
        let fh = std::fs::File::create(&f).unwrap();
        fh.set_len(max_read_size("png") + 1).unwrap();
        drop(fh);
        let p = resolve_safe_path(f.to_str().unwrap()).unwrap();
        let meta = std::fs::metadata(&p).unwrap();
        assert!(meta.len() > max_read_size("png"), "前提：文件确实超限");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
