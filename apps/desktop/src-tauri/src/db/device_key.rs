use keyring::Entry;

use crate::error::Result;

const SERVICE: &str = "tech.mydevtools.desktop";
const ACCOUNT: &str = "db-key";

/// Remove the device key from the Keychain. NoEntry counts as success so a
/// retried factory reset stays idempotent.
pub fn delete() -> Result<()> {
    match Entry::new(SERVICE, ACCOUNT)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// 32 bytes of OS entropy as lowercase hex.
fn fresh_key() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("OS entropy source unavailable");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Debug builds only: `MYDEVTOOLS_DEV_KEY_FILE=<path>` keeps the key in that file instead of the
/// Keychain. Every `cargo` rebuild produces a binary macOS does not recognise, so the Keychain
/// asks for the login password before each dev run and a throwaway instance cannot start
/// unattended at all. Point this at a scratch file (with a scratch app identifier, so it opens its
/// own database) and the dev loop stops asking. Never compiled into a release build.
#[cfg(debug_assertions)]
fn dev_key_file() -> Option<Result<String>> {
    Some(key_file(&std::path::PathBuf::from(std::env::var_os("MYDEVTOOLS_DEV_KEY_FILE")?)))
}

/// The key stored in `path`, created on first use. Same contract as the Keychain entry.
#[cfg(debug_assertions)]
fn key_file(path: &std::path::Path) -> Result<String> {
    if let Ok(key) = std::fs::read_to_string(path) {
        let key = key.trim().to_string();
        if !key.is_empty() {
            return Ok(key);
        }
    }
    let key = fresh_key();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, &key)?;
    Ok(key)
}

#[cfg(not(debug_assertions))]
fn dev_key_file() -> Option<Result<String>> {
    None
}

/// Returns the 32-byte SQLCipher key as lowercase hex, creating and storing it
/// in the macOS Keychain on first run.
pub fn get_or_create() -> Result<String> {
    if let Some(key) = dev_key_file() {
        return key;
    }
    let entry = Entry::new(SERVICE, ACCOUNT)?;
    match entry.get_password() {
        Ok(key) => Ok(key),
        Err(keyring::Error::NoEntry) => {
            let key = fresh_key();
            entry.set_password(&key)?;
            Ok(key)
        }
        Err(e) => Err(e.into()),
    }
}

#[cfg(all(test, debug_assertions))]
mod tests {
    use super::*;

    #[test]
    fn the_dev_key_file_is_written_once_and_then_reused() {
        let path = std::env::temp_dir()
            .join(format!("mdt-devkey-{}", std::process::id()))
            .join("key");
        std::fs::remove_file(&path).ok();
        let first = key_file(&path).unwrap();
        assert_eq!(first.len(), 64, "32 bytes of hex");
        assert_eq!(key_file(&path).unwrap(), first, "a rebuild must open the same database");
        // A blank file is not a key: make a new one rather than open the DB with "".
        std::fs::write(&path, "  \n").unwrap();
        assert_ne!(key_file(&path).unwrap(), "");
        std::fs::remove_dir_all(path.parent().unwrap()).ok();
    }
}
