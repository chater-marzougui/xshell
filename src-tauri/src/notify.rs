// Desktop notifications that open their tab when clicked.

use tauri::{AppHandle, Emitter, Manager};

pub const CLICKED_EVENT: &str = "notification-clicked"; // payload: tab id

fn show_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

// Windows shows notifications only for apps it knows by id. An installer would register it; this
// app is a plain exe, so it registers itself.
#[cfg(windows)]
fn register(app: &AppHandle) -> Result<String, String> {
    static DONE: std::sync::OnceLock<Result<String, String>> = std::sync::OnceLock::new();
    DONE.get_or_init(|| {
        let id = app.config().identifier.clone();
        let name = app.config().product_name.clone().unwrap_or_else(|| "xshell".into());
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let icon = dir.join("notification.png");
        std::fs::write(&icon, include_bytes!("../icons/128x128.png")).map_err(|e| e.to_string())?;
        let key = windows_registry::CURRENT_USER.create(format!(r"SOFTWARE\Classes\AppUserModelId\{id}")).map_err(|e| e.to_string())?;
        key.set_string("DisplayName", &name).map_err(|e| e.to_string())?;
        key.set_string("IconUri", &icon.to_string_lossy()).map_err(|e| e.to_string())?;
        Ok(id)
    }).clone()
}

// Notifications on screen or in the notification centre, by tab. Windows reports a click only
// while the notification object is alive.
#[cfg(windows)]
static SHOWN: std::sync::Mutex<Option<std::collections::HashMap<String, windows::UI::Notifications::ToastNotification>>> = std::sync::Mutex::new(None);

#[cfg(windows)]
fn toast_xml(title: &str, body: &str, source: Option<&str>) -> String {
    let escape = |s: &str| s.chars().filter(|c| !c.is_control()).collect::<String>()
        .replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let source = source.map(|s| format!("<text placement=\"attribution\">{}</text>", escape(s))).unwrap_or_default();
    format!("<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text>{source}</binding></visual></toast>", escape(title), escape(body))
}

#[cfg(windows)]
fn show(app: AppHandle, tab_id: String, title: &str, body: &str, source: Option<&str>) -> Result<(), String> {
    use windows::{core::HSTRING, Data::Xml::Dom::XmlDocument, Foundation::TypedEventHandler};
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    let id = register(&app)?;
    let run = || -> windows::core::Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(toast_xml(title, body, source)))?;
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        // One per tab: a newer one replaces it.
        toast.SetTag(&HSTRING::from(tag(&tab_id)))?;
        let tab = tab_id.clone();
        toast.Activated(&TypedEventHandler::new(move |_, _| {
            show_window(&app);
            let _ = app.emit(CLICKED_EVENT, &tab);
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&id))?.Show(&toast)?;
        SHOWN.lock().unwrap().get_or_insert_default().insert(tab_id.clone(), toast);
        Ok(())
    };
    run().map_err(|e| e.to_string())
}

// Tags are limited to 64 characters.
#[cfg(windows)]
fn tag(tab_id: &str) -> String { format!("{:x}", md5::compute(tab_id)) }

#[cfg(windows)]
#[tauri::command]
pub async fn notify(app: AppHandle, tab_id: String, title: String, body: String, source: Option<String>) -> Result<(), String> {
    show(app, tab_id, &title, &body, source.as_deref())
}

// The user has seen the tab, so its notification is old news.
#[tauri::command]
pub async fn clear_notification(app: AppHandle, tab_id: String) {
    #[cfg(windows)]
    if SHOWN.lock().unwrap().as_mut().and_then(|s| s.remove(&tab_id)).is_some() {
        use windows::{core::HSTRING, UI::Notifications::ToastNotificationManager};
        let id = HSTRING::from(&app.config().identifier);
        let _ = ToastNotificationManager::History().and_then(|h| h.RemoveGroupedTagWithId(&HSTRING::from(tag(&tab_id)), &HSTRING::new(), &id));
    }
    let _ = (app, tab_id);
}

// Elsewhere the caller falls back to asking for attention in the taskbar or dock.
#[cfg(not(windows))]
#[tauri::command]
pub async fn notify(_app: AppHandle, _tab_id: String, _title: String, _body: String, _source: Option<String>) -> Result<(), String> {
    let _ = (show_window, CLICKED_EVENT);
    Err("Notifications are not available on this system".into())
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn titles_cannot_break_the_notification() {
        assert_eq!(super::toast_xml("a <b> & \u{1b}c", "x", None), "<toast><visual><binding template=\"ToastGeneric\"><text>a &lt;b&gt; &amp; c</text><text>x</text></binding></visual></toast>");
        assert!(super::toast_xml("a", "x", Some("R&D")).contains("<text>x</text><text placement=\"attribution\">R&amp;D</text>"));
    }
}
