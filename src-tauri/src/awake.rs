// Keeps the PC from going to sleep by itself while agents work. The screen may still turn off.

#[cfg(windows)]
struct Awake {
    request: usize, // the HANDLE, 0 until first needed
    on: bool,
    #[cfg(test)]
    calls: u32, // made to PowerSetRequest and PowerClearRequest
}

#[cfg(windows)]
impl Awake {
    const fn new() -> Self {
        Self { request: 0, on: false, #[cfg(test)] calls: 0 }
    }

    // Windows counts every PowerSetRequest, so only a change is passed on.
    fn set(&mut self, on: bool) -> windows::core::Result<()> {
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Power::{PowerClearRequest, PowerCreateRequest, PowerRequestSystemRequired, PowerSetRequest};
        use windows::Win32::System::Threading::{POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0};
        if on == self.on { return Ok(()); }
        if self.request == 0 {
            // Shown by `powercfg /requests`. Windows copies it.
            let mut reason: Vec<u16> = "An agent is working\0".encode_utf16().collect();
            let context = REASON_CONTEXT {
                Version: 0, // POWER_REQUEST_CONTEXT_VERSION
                Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING,
                Reason: REASON_CONTEXT_0 { SimpleReasonString: windows::core::PWSTR(reason.as_mut_ptr()) },
            };
            self.request = unsafe { PowerCreateRequest(&context) }?.0 as usize;
        }
        let request = HANDLE(self.request as *mut core::ffi::c_void);
        #[cfg(test)]
        { self.calls += 1; }
        unsafe {
            if on { PowerSetRequest(request, PowerRequestSystemRequired)?; } else { PowerClearRequest(request, PowerRequestSystemRequired)?; }
        }
        self.on = on;
        Ok(())
    }
}

// Quick enough for the window thread, which also keeps calls in the order the page made them.
#[tauri::command]
pub fn keep_awake(on: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        static AWAKE: std::sync::Mutex<Awake> = std::sync::Mutex::new(Awake::new());
        AWAKE.lock().map_err(|e| e.to_string())?.set(on).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = on;
        Ok(())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::Awake;

    #[test]
    fn asking_twice_counts_once() {
        let mut awake = Awake::new();
        awake.set(true).unwrap();
        awake.set(true).unwrap();
        assert!(awake.on);
        assert_eq!(awake.calls, 1);
        awake.set(false).unwrap();
        awake.set(false).unwrap();
        assert!(!awake.on);
        assert_eq!(awake.calls, 2);
        awake.set(true).unwrap();
        assert!(awake.on);
        awake.set(false).unwrap();
        assert_eq!(awake.calls, 4);
    }
}
