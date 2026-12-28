// Keys pressed inside a preview frame never reach the page, and with them no shortcut of the app.
// WebView2 tells about them here, and the page decides what to do (lib/previewFrame.ts).
use serde::Serialize;
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use webview2_com::{AcceleratorKeyPressedEventHandler, Microsoft::Web::WebView2::Win32::*};
use windows::Win32::UI::Input::KeyboardAndMouse::*;

const EVENT: &str = "frame-key";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
struct Held { ctrl: bool, shift: bool, alt: bool, meta: bool }

#[derive(Clone, Debug, PartialEq, Serialize)]
struct FrameKey {
    vk: u32,
    char: String, // what the key types with the layout in use, with Shift as held
    #[serde(flatten)]
    held: Held,
    repeat: bool,
    taken: bool, // kept from the browser and the frame
}

/// The app's shortcuts, while a preview has the focus. Without this the browser also acts on some
/// of them: Ctrl+P prints.
static TAKEN: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub fn take(keys: Vec<String>) { *TAKEN.lock().unwrap() = keys; }

/// As `chordOf` in lib/shortcuts.ts writes it.
fn chord(vk: u32, char: &str, held: Held) -> String {
    let key = match vk {
        0x09 => "Tab".into(),
        0x20 => "Space".into(),
        0x70..=0x87 => format!("F{}", vk - 0x6F),
        _ => char.to_uppercase(),
    };
    let mut parts: Vec<&str> = [(held.ctrl, "Ctrl"), (held.alt, "Alt"), (held.shift, "Shift"), (held.meta, "Cmd")].iter().filter(|(on, _)| *on).map(|(_, name)| *name).collect();
    parts.push(&key);
    parts.join("+")
}

fn may_be_shortcut(vk: u32, held: Held) -> bool {
    let modifier = matches!(vk, 0x10..=0x12 | 0x5B | 0x5C | 0xA0..=0xA5);
    let f_key = matches!(vk, 0x70..=0x87);
    !modifier && (held.ctrl || held.alt || f_key)
}

fn held_now() -> Held {
    let down = |key: VIRTUAL_KEY| unsafe { GetKeyState(key.0 as i32) } < 0;
    Held { ctrl: down(VK_CONTROL), shift: down(VK_SHIFT), alt: down(VK_MENU), meta: down(VK_LWIN) || down(VK_RWIN) }
}

/// "" for a key that types nothing, and for an accent that waits for its letter.
fn char_of(vk: u32, shift: bool) -> String {
    const KEEP_STATE: u32 = 1 << 2; // an accent typed before is not used up
    let mut keys = [0u8; 256];
    if shift { keys[VK_SHIFT.0 as usize] = 0x80; }
    let mut typed = [0u16; 8];
    let n = unsafe { ToUnicodeEx(vk, 0, &keys, &mut typed, KEEP_STATE, Some(GetKeyboardLayout(0))) };
    String::from_utf16_lossy(&typed[..n.max(0) as usize])
}

/// Closing the window drops the handler, so it is never called without one.
pub fn report(window: &tauri::WebviewWindow) {
    let (app, label) = (window.app_handle().clone(), window.label().to_string());
    let _ = window.with_webview(move |w| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let (mut kind, mut vk, mut status) = (COREWEBVIEW2_KEY_EVENT_KIND::default(), 0, COREWEBVIEW2_PHYSICAL_KEY_STATUS::default());
            unsafe { args.KeyEventKind(&mut kind)?; args.VirtualKey(&mut vk)?; args.PhysicalKeyStatus(&mut status)?; }
            let held = held_now();
            // SYSTEM_KEY_DOWN: with Alt.
            if matches!(kind, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN | COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN) && may_be_shortcut(vk, held) {
                let char = char_of(vk, held.shift);
                let taken = TAKEN.lock().unwrap().contains(&chord(vk, &char, held));
                if taken { unsafe { args.SetHandled(true)?; } }
                let _ = app.emit_to(label.as_str(), EVENT, FrameKey { vk, char, held, repeat: status.WasKeyDown.as_bool(), taken });
            }
            Ok(())
        }));
        let _ = unsafe { w.controller().add_AcceleratorKeyPressed(&handler, &mut 0) };
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const CTRL: Held = Held { ctrl: true, shift: false, alt: false, meta: false };
    const ALT: Held = Held { ctrl: false, shift: false, alt: true, meta: false };
    const SHIFT: Held = Held { ctrl: false, shift: true, alt: false, meta: false };

    #[test]
    fn keys_with_ctrl_or_alt_and_f_keys_are_reported() {
        assert!(may_be_shortcut(0x56, CTRL));
        assert!(may_be_shortcut(0x31, ALT));
        assert!(may_be_shortcut(0x09, CTRL));
        assert!(may_be_shortcut(0x72, Held::default()));
        assert!(may_be_shortcut(0x72, SHIFT));
    }

    #[test]
    fn typing_and_moving_in_the_frame_is_not_reported() {
        for vk in [0x56, 0x09, 0x0D, 0x1B, 0x22, 0x28] {
            assert!(!may_be_shortcut(vk, Held::default()));
            assert!(!may_be_shortcut(vk, SHIFT));
        }
    }

    // Letting go of it would not be seen.
    #[test]
    fn a_modifier_alone_is_not_reported() {
        for vk in [0x10, 0x11, 0x12, 0x5B, 0xA2, 0xA4] {
            assert!(!may_be_shortcut(vk, CTRL));
            assert!(!may_be_shortcut(vk, ALT));
        }
    }

    // The same with every Latin layout.
    #[test]
    fn a_letter_is_what_the_layout_types() {
        assert_eq!(char_of(0x41, false), "a");
        assert_eq!(char_of(0x41, true), "A");
        assert_eq!(char_of(0x72, false), "");
    }

    #[test]
    fn a_chord_is_written_as_the_page_writes_it() {
        assert_eq!(chord(0x50, "P", Held { ctrl: true, shift: true, ..Default::default() }), "Ctrl+Shift+P");
        assert_eq!(chord(0x50, "p", CTRL), "Ctrl+P");
        assert_eq!(chord(0x09, "\t", CTRL), "Ctrl+Tab");
        assert_eq!(chord(0x72, "", Held::default()), "F3");
        assert_eq!(chord(0x4B, "k", Held { ctrl: true, alt: true, ..Default::default() }), "Ctrl+Alt+K");
    }

    #[test]
    fn the_page_gets_flat_fields() {
        let key = FrameKey { vk: 0x56, char: "v".into(), held: CTRL, repeat: true, taken: false };
        assert_eq!(serde_json::to_value(key).unwrap(), serde_json::json!({ "vk": 86, "char": "v", "ctrl": true, "shift": false, "alt": false, "meta": false, "repeat": true, "taken": false }));
    }
}
