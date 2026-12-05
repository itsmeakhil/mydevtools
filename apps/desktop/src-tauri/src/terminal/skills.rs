//! The skills MyDevTools ships for the agents running in its panes.
//!
//! Three short documents, all about `mdt-term`, so its limits (four helpers, no
//! nesting, per-project opt-in) hold for everything they describe. They are written
//! into a project only when the user asks, under that project's own
//! `.claude/skills/`: never into their global agent configuration.

use std::path::{Path, PathBuf};

pub struct Skill {
    /// Folder under `.claude/skills/`.
    pub dir: &'static str,
    /// YAML frontmatter, which is how an agent decides whether to read the rest.
    pub front: &'static str,
    pub body: &'static str,
}

/// The helper-pane text is the same one `mdt-term --skill` prints, so there is one copy of it.
pub const SKILLS: &[Skill] = &[
    Skill {
        dir: "mdt-helpers",
        front: "name: mdt-helpers\ndescription: Run helper terminal panes from this pane with mdt-term: start a command or another agent, send it input, read its screen, wait for it to finish. Use for independent subtasks that can run in parallel.",
        body: super::ctl::SKILL,
    },
    Skill {
        dir: "mdt-handoff",
        front: "name: mdt-handoff\ndescription: Hand a self-contained piece of work to a helper agent in its own git worktree, with a brief covering goal, files, state, checks and constraints, then read its result.",
        body: include_str!("../../resources/terminal/skills/handoff.md"),
    },
    Skill {
        dir: "mdt-second-opinion",
        front: "name: mdt-second-opinion\ndescription: Ask a different installed agent to review your work read-only and report what is wrong with it, without giving it your own conclusion.",
        body: include_str!("../../resources/terminal/skills/second-opinion.md"),
    },
];

/// Where each skill would be written for `project`, in the order they are installed.
pub fn paths(project: &Path) -> Vec<PathBuf> {
    SKILLS.iter().map(|s| project.join(".claude/skills").join(s.dir).join("SKILL.md")).collect()
}

fn text(s: &Skill) -> String {
    format!("---\n{}\n---\n\n{}", s.front, s.body)
}

/// Write all three into `project`, replacing files of ours already there. The paths
/// returned are what was written, so the UI can say exactly what changed on disk.
pub fn install(project: &Path) -> Result<Vec<String>, String> {
    if !project.is_absolute() {
        return Err("project path must be absolute".into());
    }
    if !project.is_dir() {
        return Err("that project folder is gone".into());
    }
    let mut written = vec![];
    for (skill, path) in SKILLS.iter().zip(paths(project)) {
        let dir = path.parent().ok_or("bad skill path")?;
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        std::fs::write(&path, text(skill)).map_err(|e| format!("{}: {e}", path.display()))?;
        written.push(path.display().to_string());
    }
    Ok(written)
}

#[tauri::command]
pub async fn terminal_install_skills(path: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || install(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_skill_is_a_readable_document_with_frontmatter() {
        for s in SKILLS {
            let t = text(s);
            assert!(t.starts_with("---\nname: "), "{}", s.dir);
            assert!(t.contains("\ndescription: "), "{}", s.dir);
            // The whole point of each one is mdt-term; a skill that never names it is a draft.
            assert!(s.body.contains("mdt-term"), "{}", s.dir);
            assert!(s.body.len() > 200, "{} is too short to be useful", s.dir);
        }
    }

    #[test]
    fn installing_writes_the_three_files_and_can_be_repeated() {
        let dir = std::env::temp_dir().join(format!("mdt-skills-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let written = install(&dir).unwrap();
        assert_eq!(written.len(), SKILLS.len());
        for p in paths(&dir) {
            let text = std::fs::read_to_string(&p).unwrap();
            assert!(text.contains("mdt-term"), "{}", p.display());
        }
        // A second install overwrites our own files rather than failing.
        assert_eq!(install(&dir).unwrap(), written);

        std::fs::remove_dir_all(&dir).ok();
        assert!(install(&dir).is_err(), "a folder that is gone is refused");
        assert!(install(Path::new("relative/path")).is_err());
    }
}
