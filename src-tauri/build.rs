use std::hash::{Hash, Hasher};

fn main() {
    // Chats remembered from another version of the code that reads them are read again (src/tail.rs).
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    for file in ["src/lib.rs", "src/tail.rs"] {
        println!("cargo:rerun-if-changed={file}");
        std::fs::read(file).unwrap().hash(&mut hash);
    }
    println!("cargo:rustc-env=CHATS_VERSION={:x}", hash.finish());
    tauri_build::build()
}
