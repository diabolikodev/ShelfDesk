#![windows_subsystem = "windows"]

// Match the application manifest, including Common Controls v6.
#[cfg(target_env = "msvc")]
#[link(name = "resource", kind = "dylib")]
unsafe extern "C" {}

fn main() {
    shelfdesk_lib::run_release_verification();
}
