// HTML files in the viewer. They are served by our own protocol, `xpreview`, into a sandboxed frame:
// their stylesheets and pictures load, but no script runs. That matters more than usual here: Tauri
// counts pages of our own protocols as the app itself, and lets those call every command.

use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::http::Response;

const POLICY: &str = "script-src 'none'; object-src 'none'; frame-src 'none'; sandbox";
const MAX_SERVED_BYTES: u64 = 64 * 1024 * 1024;
const PLAIN: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'~');
// Where the web view finds a custom protocol.
const ORIGIN: &str = if cfg!(windows) { "http://xpreview.localhost" } else { "xpreview://localhost" };

// The folders that may be served, each with the random name it has in addresses.
#[derive(Default)]
struct Folders(Mutex<Vec<(String, PathBuf)>>);

static FOLDERS: Folders = Folders(Mutex::new(Vec::new()));

fn mime(path: &Path) -> &'static str {
    match path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default().as_str() {
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "json" | "map" => "application/json",
        "txt" | "md" => "text/plain",
        "xml" => "application/xml",
        "pdf" => "application/pdf",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

impl Folders {
    // Opens the project when the file is in it, else the file's own folder. Returns the path of the file's address.
    fn allow(&self, path: &str, root: Option<&str>) -> Result<String, String> {
        let file = std::fs::canonicalize(path).map_err(|e| e.to_string())?;
        if !file.is_file() { return Err("Not a file".into()); }
        let folder = root.and_then(|r| std::fs::canonicalize(r).ok()).filter(|r| file.starts_with(r))
            .or_else(|| file.parent().map(Path::to_path_buf)).ok_or("Not a file")?;
        let mut address = String::new();
        for part in file.strip_prefix(&folder).map_err(|e| e.to_string())? {
            address.push('/');
            address.extend(utf8_percent_encode(&part.to_string_lossy(), PLAIN));
        }
        let mut folders = self.0.lock().unwrap();
        let token = match folders.iter().find(|(_, f)| *f == folder) {
            Some((token, _)) => token.clone(),
            None => {
                let token = uuid::Uuid::new_v4().simple().to_string();
                folders.push((token.clone(), folder));
                token
            }
        };
        Ok(format!("/{token}{address}"))
    }

    fn find(&self, address: &str) -> Option<PathBuf> {
        let (token, rest) = address.strip_prefix('/')?.split_once('/')?;
        let folder = self.0.lock().unwrap().iter().find(|(t, _)| t == token)?.1.clone();
        let mut path = folder.clone();
        for part in rest.split('/') {
            let part = percent_decode_str(part).decode_utf8().ok()?;
            // Refused before the disk is touched: a path to another machine would make Windows sign in there.
            if part.is_empty() || part == ".." || part.contains(['/', '\\', '\0']) || (cfg!(windows) && part.contains(':')) { return None; }
            path.push(&*part);
        }
        let file = std::fs::canonicalize(path).ok()?;
        (file.starts_with(&folder) && file.is_file()).then_some(file)
    }

    fn serve(&self, address: &str) -> Response<Vec<u8>> {
        let found = self.find(address).filter(|f| f.metadata().map_or(false, |m| m.len() <= MAX_SERVED_BYTES))
            .and_then(|f| Some((mime(&f), std::fs::read(f).ok()?)));
        let (status, mime, body) = match found { Some((mime, body)) => (200, mime, body), None => (404, "text/plain", Vec::new()) };
        Response::builder().status(status)
            .header("Content-Type", mime)
            .header("Content-Security-Policy", POLICY)
            .header("X-Content-Type-Options", "nosniff")
            // The sandbox gives the page no origin, and fonts are only loaded across origins with this.
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "no-store")
            .body(body).unwrap()
    }
}

// Off the window's thread: a page can ask for many files.
pub fn protocol<R: tauri::Runtime>(_: tauri::UriSchemeContext<'_, R>, request: tauri::http::Request<Vec<u8>>, responder: tauri::UriSchemeResponder) {
    tauri::async_runtime::spawn_blocking(move || responder.respond(FOLDERS.serve(request.uri().path())));
}

// A page from the web in the window could call every command, so nothing may take the window there:
// the PDF viewer has links too, and its frame has no sandbox. Some systems ask about frames as well.
pub fn stays_in_app(url: &tauri::Url, dev: bool) -> bool {
    match url.scheme() {
        "tauri" | "xpreview" | "blob" | "about" => true,
        "http" | "https" => dev || matches!(url.host_str(), Some("tauri.localhost" | "xpreview.localhost")),
        _ => false,
    }
}

// The address of an HTML file for a frame.
#[tauri::command(async)]
pub fn allow_preview(path: String, root: Option<String>) -> Result<String, String> {
    Ok(format!("{ORIGIN}{}", FOLDERS.allow(&path, root.as_deref())?))
}

// For files a document names: that may be anything on the disk, of any size.
pub fn read_limited(path: &Path) -> Result<Vec<u8>, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() { return Err("Not a file".into()); }
    if meta.len() > crate::search::MAX_IMAGE_BYTES { return Err("This file is too large".into()); }
    std::fs::read(path).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    read_limited(Path::new(&path)).map(tauri::ipc::Response::new)
}

// The file as an address, which has no spaces or quotes. A link must lead to such a file as well.
fn browser_target(path: &str) -> Result<String, String> {
    let shown = |p: &Path| p.extension().map_or(false, |e| ["html", "htm", "pdf", "svg"].contains(&e.to_string_lossy().to_lowercase().as_str()));
    let file = Path::new(path);
    let real = std::fs::canonicalize(file).map_err(|_| format!("No such file: {path}"))?;
    if !file.is_absolute() || !real.is_file() { return Err(format!("No such file: {path}")); }
    if !shown(file) || !shown(&real) { return Err("Only web pages, PDF and SVG files open in the browser".into()); }
    tauri::Url::from_file_path(file).map(String::from).map_err(|_| format!("No such file: {path}"))
}

// The program for web links. The one for .html files may be a code editor.
#[cfg(windows)]
fn default_browser() -> Option<PathBuf> {
    use windows::core::{w, PWSTR};
    use windows::Win32::UI::Shell::{AssocQueryStringW, ASSOCF_NONE, ASSOCSTR_EXECUTABLE};
    let mut buffer = [0u16; 1024];
    let mut length = buffer.len() as u32;
    unsafe { AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, w!("https"), w!("open"), Some(PWSTR(buffer.as_mut_ptr())), &mut length) }.ok().ok()?;
    let program = PathBuf::from(String::from_utf16_lossy(&buffer[..(length as usize).saturating_sub(1)]));
    program.is_file().then_some(program)
}
#[cfg(not(windows))]
fn default_browser() -> Option<PathBuf> { None }

fn browser(program: Option<PathBuf>, address: &str) -> Command {
    let mut command = match program {
        Some(program) => { let mut c = Command::new(program); c.arg(address); c }
        None => crate::browser_command(address),
    };
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

#[tauri::command(async)]
pub fn open_in_browser(path: String) -> Result<(), String> {
    let mut child = browser(default_browser(), &browser_target(&path)?).spawn().map_err(|e| format!("The browser did not start: {e}"))?;
    // Without the wait an ended process stays listed outside Windows.
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn site() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("a b & é");
        fs::create_dir_all(root.join("docs")).unwrap();
        for (file, text) in [("docs/page #1.html", "<p>hi"), ("docs/style.css", "p{}"), ("logo.svg", "<svg/>"), ("font.woff2", "f"), ("../secret.txt", "s")] {
            fs::write(root.join(file), text).unwrap();
        }
        (dir, root)
    }
    fn text(p: &Path) -> String { p.to_string_lossy().into_owned() }
    fn mime(r: &Response<Vec<u8>>) -> &str { r.headers()["content-type"].to_str().unwrap() }

    #[test]
    fn serves_the_page_and_the_files_next_to_it() {
        let (_dir, root) = site();
        let folders = Folders::default();
        let address = folders.allow(&text(&root.join("docs/page #1.html")), None).unwrap();
        assert!(address.ends_with("/page%20%231.html"), "{address}");
        assert_eq!(folders.serve(&address).body(), b"<p>hi");
        assert_eq!(mime(&folders.serve(&address)), "text/html");
        let style = folders.serve(&address.replace("page%20%231.html", "style.css"));
        assert_eq!((style.status().as_u16(), mime(&style)), (200, "text/css"));
        // Without a project only the page's own folder is open.
        let token = address.split('/').nth(1).unwrap();
        assert_eq!(folders.serve(&format!("/{token}/logo.svg")).status(), 404);
    }

    #[test]
    fn a_page_in_the_project_may_use_the_whole_project() {
        let (_dir, root) = site();
        let folders = Folders::default();
        let address = folders.allow(&text(&root.join("docs/page #1.html")), Some(&text(&root))).unwrap();
        assert!(address.ends_with("/docs/page%20%231.html"), "{address}");
        let base = address.strip_suffix("/docs/page%20%231.html").unwrap();
        assert_eq!(mime(&folders.serve(&format!("{base}/logo.svg"))), "image/svg+xml");
        assert_eq!(mime(&folders.serve(&format!("{base}/font.woff2"))), "font/woff2");
        // The same folder keeps its address, so a page that reloads does too.
        assert_eq!(folders.allow(&text(&root.join("docs/page #1.html")), Some(&text(&root))).unwrap(), address);
        // A page outside the project opens its own folder, not the project.
        let other = root.parent().unwrap().join("other");
        fs::create_dir(&other).unwrap();
        fs::write(other.join("x.html"), "x").unwrap();
        let outside = folders.allow(&text(&other.join("x.html")), Some(&text(&root))).unwrap();
        assert_ne!(outside.split('/').nth(1), address.split('/').nth(1));
        assert_eq!(folders.serve(&outside).status(), 200);
    }

    #[test]
    fn nothing_outside_the_folder_is_served() {
        let (_dir, root) = site();
        let folders = Folders::default();
        let address = folders.allow(&text(&root.join("docs/page #1.html")), Some(&text(&root))).unwrap();
        let base = address.strip_suffix("/docs/page%20%231.html").unwrap();
        let secret = percent_encoding::utf8_percent_encode(&text(&root.parent().unwrap().join("secret.txt")), percent_encoding::NON_ALPHANUMERIC).to_string();
        for path in ["../secret.txt", "%2e%2e/secret.txt", "..%2Fsecret.txt", "..%5Csecret.txt", "docs/../../secret.txt", "docs/../logo.svg", &secret, "%5C%5Cevil%5Cshare%5Ca.png", "docs", "", "gone.css", "logo.svg%00", "logo.svg::$DATA"] {
            assert_eq!(folders.serve(&format!("{base}/{path}")).status(), 404, "{path}");
        }
        let token = base.trim_start_matches('/');
        for path in ["", "/", "/logo.svg", "//logo.svg", "/wrong/logo.svg", &format!("/{}/logo.svg", &token[1..]), &format!("/{}/logo.svg", token.to_uppercase())] {
            assert_eq!(folders.serve(path).status(), 404, "{path}");
        }
        assert_eq!(folders.serve(&format!("{base}/logo.svg")).status(), 200);
    }

    #[test]
    fn a_link_does_not_lead_out_of_the_folder() {
        let (_dir, root) = site();
        let outside = root.parent().unwrap().join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("a.txt"), "s").unwrap();
        #[cfg(windows)]
        let linked = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(root.join("link")).arg(&outside).output().map_or(false, |o| o.status.success());
        #[cfg(unix)]
        let linked = std::os::unix::fs::symlink(&outside, root.join("link")).is_ok();
        if !linked || !root.join("link/a.txt").is_file() { eprintln!("skipped: no links here"); return; }
        let folders = Folders::default();
        let address = folders.allow(&text(&root.join("docs/page #1.html")), Some(&text(&root))).unwrap();
        assert_eq!(folders.serve(&address.replace("docs/page%20%231.html", "link/a.txt")).status(), 404);
    }

    #[test]
    fn every_answer_forbids_script() {
        let (_dir, root) = site();
        let folders = Folders::default();
        let address = folders.allow(&text(&root.join("docs/page #1.html")), None).unwrap();
        for path in [address.as_str(), "/wrong/a.html"] {
            let answer = folders.serve(path);
            assert_eq!(answer.headers()["content-security-policy"], "script-src 'none'; object-src 'none'; frame-src 'none'; sandbox");
            assert_eq!(answer.headers()["x-content-type-options"], "nosniff");
            // The sandbox gives the page no origin, and fonts are only loaded across origins with this.
            assert_eq!(answer.headers()["access-control-allow-origin"], "*");
        }
    }

    #[test]
    fn only_a_file_of_reasonable_size_is_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.png");
        fs::write(&path, "x").unwrap();
        assert_eq!(read_limited(&path).unwrap(), b"x");
        let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
        file.set_len(crate::search::MAX_IMAGE_BYTES).unwrap();
        assert!(read_limited(&path).is_ok());
        file.set_len(crate::search::MAX_IMAGE_BYTES + 1).unwrap();
        for bad in [path.as_path(), dir.path(), &dir.path().join("gone.png")] {
            assert!(read_limited(bad).is_err(), "{bad:?}");
            assert!(crate::read_image_base64(text(bad)).is_err(), "{bad:?}");
            assert!(read_file_bytes(text(bad)).is_err(), "{bad:?}");
        }
        assert_eq!(read_limited(dir.path()).unwrap_err(), "Not a file");
    }

    #[test]
    fn the_window_never_leaves_the_app() {
        let stays = |url: &str, dev| stays_in_app(&tauri::Url::parse(url).unwrap(), dev);
        for url in ["http://tauri.localhost/", "tauri://localhost/", "http://xpreview.localhost/t/a.html", "xpreview://localhost/t/a.html", "blob:http://tauri.localhost/1", "about:blank"] { assert!(stays(url, false), "{url}"); }
        for url in ["https://a.b/", "http://tauri.localhost.a.b/", "http://localhost:1420/", "file:///C:/a.html", "data:text/html,x"] { assert!(!stays(url, false), "{url}"); }
        assert!(stays("http://localhost:1420/", true));
    }

    #[test]
    fn only_a_page_a_document_or_a_picture_goes_to_the_browser() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str| { let p = dir.path().join(name); fs::write(&p, "").unwrap(); text(&p) };
        for name in ["a.exe", "a.bat", "a.html.lnk", "html", "a.url"] { assert!(browser_target(&file(name)).is_err(), "{name}"); }
        for path in [text(&dir.path().join("gone.html")), "a.html".into(), "https://a.b/c.html".into(), text(dir.path())] { assert!(browser_target(&path).is_err(), "{path}"); }
        for name in ["a.html", "b.HTM", "c.pdf", "d.svg"] { assert!(browser_target(&file(name)).is_ok(), "{name}"); }
        let address = browser_target(&file("é & \u{20}#1.html")).unwrap();
        assert!(address.starts_with("file:///") && address.ends_with("/%C3%A9%20&%20%20%231.html"), "{address}");
    }

    #[test]
    fn the_browser_gets_one_argument() {
        let command = browser(Some("browser-program".into()), "file:///C:/a%20&%20b.html");
        assert_eq!(command.get_program(), "browser-program");
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["file:///C:/a%20&%20b.html"]);
    }

    #[cfg(windows)]
    #[test]
    fn the_default_browser_is_a_program() {
        if let Some(program) = default_browser() { assert!(program.is_file(), "{program:?}"); }
    }
}
