// LiteView 构建脚本
//
// exe 文件属性（右键 → 属性 → 详细信息）由 tauri-build 自动写入，字段来源如下：
//   - ProductName / FileDescription   ← tauri.conf.json 的 productName（"轻览 LiteView"）
//   - FileVersion / ProductVersion    ← tauri.conf.json 的 version（"1.0.0"）
//   - CompanyName（作者）             ← tauri.conf.json 的 bundle.publisher（"群像设计工作室"）
//   - LegalCopyright（版权）          ← tauri.conf.json 的 bundle.copyright（"© 群像设计工作室"）
//
// 说明：
//   - 不要在 build.rs 里用 append_rc_content 追加第二个 VERSIONINFO 块，
//     它会与 tauri-build 自动生成的 VERSIONINFO 资源（ID=1）冲突导致编译报错。
//   - exe 属性里的「语言」字段：tauri-build 不调用 set_language，
//     tauri-winres 默认为语言中性(0)。已通过 Cargo.toml 里的
//     [patch.crates-io] tauri-winres（_patch/tauri-winres，默认 0x0804）改为简体中文，
//     见 _patch/tauri-winres/Cargo.toml 顶部的完整说明。

fn main() {
    tauri_build::build();
}
