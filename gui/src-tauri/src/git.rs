//! Git somente leitura no servidor da sessão SFTP: um `ssh alias` curto e sem terminal roda
//! `git status` na pasta aberta no painel remoto. Nada é escrito no servidor
//! (`--no-optional-locks` evita até o refresh do índice).
//!
//! A conexão SFTP do sshdeck é o `ssh -s sftp` do sistema (sem canal de exec), então cada
//! consulta abre uma conexão própria, com a senha salva via SSH_ASKPASS como o resto.

use crate::{AppState, Res, err, files::FilesState, host_clone};
use serde::Serialize;
use sshdeck_core::{askpass, vault::Kind};
use std::{process::Stdio, time::Duration};
use tauri::State;

/// Quanto esperar pelo servidor antes de desistir (conexão + git).
const TIMEOUT: Duration = Duration::from_secs(15);
/// Máximo de entradas devolvidas à janela (repositórios enormes sem .gitignore).
const MAX_ENTRIES: usize = 20_000;
/// Marca o começo da saída útil: banners ou rc do shell remoto vêm antes dela.
const MARK: &str = "SSHDECK-GIT";

/// Script rodado no servidor pelo `sh` (a pasta chega em `$1`, nunca dentro do texto).
const SCRIPT: &str = r#"top=$(git --no-optional-locks -C "$1" rev-parse --show-toplevel 2>/dev/null) || exit 3; printf 'SSHDECK-GIT\n%s\n' "$top"; git --no-optional-locks -C "$1" status --porcelain=v1 -b -z"#;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct GitEntry {
    /// caminho absoluto no servidor (sem a `/` final de pasta não rastreada)
    pub path: String,
    /// as duas letras do `status --porcelain` (índice, árvore), ex.: " M", "??", "A "
    pub code: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitInfo {
    pub top: String,
    pub branch: String,
    pub detached: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub entries: Vec<GitEntry>,
    pub truncated: bool,
}

/// Aspas simples para o shell do servidor: `'` vira `'\''`. Funciona em sh/bash/zsh/fish.
/// Rejeita NUL (não existe em caminho nem em argumento).
pub fn sh_quote(s: &str) -> Option<String> {
    if s.contains('\0') {
        return None;
    }
    Some(format!("'{}'", s.replace('\'', r"'\''")))
}

/// Script (sh) do terminal da sessão de arquivos. Entra na pasta (se ela sumiu, o shell abre na
/// pasta pessoal em vez de a sessão fechar) e troca pelo shell do usuário. No bash o prompt
/// ganha um gancho que informa a pasta atual por OSC 7 (`ESC ] 7 ; file://host/pasta BEL`), que
/// o sshdeck usa para o painel remoto seguir o terminal. O rcfile vem de uma substituição de
/// processo (um pipe): nada é escrito no servidor. Outros shells abrem como login normal.
const SHELL_SCRIPT: &str = r#"cd -- "$1" 2>/dev/null
RC='[ -r /etc/profile ] && . /etc/profile
for f in ~/.bash_profile ~/.bash_login ~/.profile; do [ -r "$f" ] && { . "$f"; break; }; done
__sshdeck_cwd() { printf "\033]7;file://%s%s\007" "$HOSTNAME" "${PWD//\%/%25}"; }
PROMPT_COMMAND="__sshdeck_cwd${PROMPT_COMMAND:+;$PROMPT_COMMAND}"'
case "${SHELL##*/}" in
bash) exec "$SHELL" -c 'exec "$0" --rcfile <(printf "%s\n" "$1") -i' "$SHELL" "$RC" ;;
*) exec "${SHELL:-sh}" -l ;;
esac"#;

/// Comando remoto do terminal (`ssh -t alias <isto>`): o script acima, com a pasta em `$1`.
pub fn shell_command(dir: &str) -> Option<String> {
    Some(format!(
        "sh -c {} sh {}",
        sh_quote(SHELL_SCRIPT)?,
        sh_quote(dir)?
    ))
}

/// Interpreta `git status --porcelain=v1 -b -z`. `top` é a raiz do repositório (os caminhos
/// do porcelain são relativos a ela).
pub fn parse_status(top: &str, raw: &[u8]) -> GitInfo {
    let mut info = GitInfo {
        top: top.to_string(),
        ..GitInfo::default()
    };
    let mut records = raw
        .split(|b| *b == 0)
        .filter(|r| !r.is_empty())
        .map(|r| String::from_utf8_lossy(r).into_owned());
    while let Some(rec) = records.next() {
        if let Some(head) = rec.strip_prefix("## ") {
            parse_branch(head, &mut info);
            continue;
        }
        let mut chars = rec.chars();
        let (Some(x), Some(y), Some(' ')) = (chars.next(), chars.next(), chars.next()) else {
            continue;
        };
        let rel = chars.as_str();
        // renomeado/copiado: o registro seguinte é o nome de origem
        if x == 'R' || x == 'C' || y == 'R' || y == 'C' {
            let _ = records.next();
        }
        if info.entries.len() >= MAX_ENTRIES {
            info.truncated = true;
            continue;
        }
        let rel = rel.trim_end_matches('/');
        let path = if top == "/" {
            format!("/{rel}")
        } else {
            format!("{top}/{rel}")
        };
        info.entries.push(GitEntry {
            path,
            code: format!("{x}{y}"),
        });
    }
    info
}

fn parse_branch(head: &str, info: &mut GitInfo) {
    // "No commits yet on main" / "Initial commit on main"
    for prefix in ["No commits yet on ", "Initial commit on "] {
        if let Some(b) = head.strip_prefix(prefix) {
            info.branch = b.to_string();
            return;
        }
    }
    if head.starts_with("HEAD (no branch)") {
        info.branch = "HEAD".into();
        info.detached = true;
        return;
    }
    // "main...origin/main [ahead 2, behind 1]" (o nome do ramo pode ter "...")
    let (names, tracking) = match head.rfind(" [") {
        Some(i) if head.ends_with(']') => (&head[..i], &head[i + 2..head.len() - 1]),
        _ => (head, ""),
    };
    match names.split_once("...") {
        Some((b, u)) => {
            info.branch = b.to_string();
            info.upstream = Some(u.to_string());
        }
        None => info.branch = names.to_string(),
    }
    for part in tracking.split(", ") {
        if let Some(n) = part.strip_prefix("ahead ") {
            info.ahead = n.parse().unwrap_or(0);
        } else if let Some(n) = part.strip_prefix("behind ") {
            info.behind = n.parse().unwrap_or(0);
        }
    }
}

/// Separa o marcador, a raiz e o status da saída do script.
fn parse_output(out: &[u8]) -> Option<GitInfo> {
    let mark = format!("{MARK}\n");
    let at = out.windows(mark.len()).position(|w| w == mark.as_bytes())? + mark.len();
    let rest = &out[at..];
    let nl = rest.iter().position(|b| *b == b'\n')?;
    let top = String::from_utf8_lossy(&rest[..nl]).into_owned();
    if top.is_empty() {
        return None;
    }
    Some(parse_status(&top, &rest[nl + 1..]))
}

/// Estado do git na pasta `dir` do servidor da sessão `id`; `None` se não for um
/// repositório, se não houver git ou se o servidor não aceitar comandos (host só SFTP).
#[tauri::command]
pub async fn files_git(
    state: State<'_, AppState>,
    files: State<'_, FilesState>,
    id: u32,
    dir: String,
) -> Res<Option<GitInfo>> {
    let alias = files.alias_of(id)?;
    let host = host_clone(&state, &alias)?;
    if !matches!(host.kind, Kind::Ssh | Kind::Sftp) {
        return Ok(None);
    }
    let remote = format!(
        "sh -c {} sh {}",
        sh_quote(SCRIPT).ok_or("script")?,
        sh_quote(&dir).ok_or("pasta inválida")?
    );
    let mut cmd = tokio::process::Command::new("ssh");
    cmd.args(["-T", "-o", "ConnectTimeout=10"])
        // em segundo plano não há quem responda sobre chave nova do servidor
        .args(["-o", "StrictHostKeyChecking=yes"])
        .args(["-o", "ControlMaster=no"])
        .arg(&host.alias)
        .arg(remote)
        .env("SSH_ASKPASS_REQUIRE", "force")
        .env("SSH_ASKPASS", std::env::current_exe().map_err(err)?)
        .env(askpass::NO_TTY_ENV, "1")
        .env(askpass::PASSWORD_ENV, &host.password)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let out = match tokio::time::timeout(TIMEOUT, cmd.output()).await {
        Ok(Ok(o)) if o.status.success() => o.stdout,
        _ => return Ok(None),
    };
    Ok(parse_output(&out))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_are_safe() {
        assert_eq!(sh_quote("/var/www").unwrap(), "'/var/www'");
        assert_eq!(sh_quote("it's").unwrap(), r"'it'\''s'");
        assert_eq!(sh_quote("a b; rm -rf /").unwrap(), "'a b; rm -rf /'");
        assert_eq!(
            sh_quote("$(id) `id` \"x\" \\").unwrap(),
            r#"'$(id) `id` "x" \'"#
        );
        assert_eq!(sh_quote("").unwrap(), "''");
        assert!(sh_quote("a\0b").is_none());
        // aspas coladas: não fecha a string antes da hora
        assert_eq!(sh_quote("''").unwrap(), r"''\'''\'''");
    }

    #[test]
    fn shell_command_passes_dir_as_argument_only() {
        let c = shell_command("/srv/o'neil; rm -rf /").unwrap();
        assert!(c.starts_with("sh -c '"));
        assert!(c.ends_with(r"sh '/srv/o'\''neil; rm -rf /'"));
        assert!(shell_command("a\0b").is_none());
    }

    /// Roda o script do terminal com bash de verdade (sem ssh): o prompt deve emitir OSC 7
    /// com a pasta pedida (com aspas e espaços) e de novo depois de um `cd ..`.
    #[test]
    fn shell_script_emits_osc7_in_bash() {
        if !std::path::Path::new("/bin/bash").exists() {
            return;
        }
        let home = std::env::temp_dir().join(format!("sshdeck-osc7-{}", std::process::id()));
        let dir = home.join("pasta com 'aspas'");
        std::fs::create_dir_all(&dir).unwrap();
        let mut child = std::process::Command::new("sh")
            .args(["-c", SHELL_SCRIPT, "sh"])
            .arg(&dir)
            .env("SHELL", "/bin/bash")
            .env("HOME", &home)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        {
            use std::io::Write;
            let mut sin = child.stdin.take().unwrap();
            sin.write_all(b"cd ..\nexit\n").unwrap();
        }
        let out = child.wait_with_output().unwrap();
        let text = String::from_utf8_lossy(&out.stderr).into_owned()
            + &String::from_utf8_lossy(&out.stdout);
        let host = std::process::Command::new("/bin/bash")
            .args(["-c", r#"printf %s "$HOSTNAME""#])
            .output()
            .unwrap();
        let host = String::from_utf8_lossy(&host.stdout).into_owned();
        let first = format!("\x1b]7;file://{host}{}\x07", dir.display());
        let second = format!("\x1b]7;file://{host}{}\x07", home.display());
        let _ = std::fs::remove_dir_all(&home);
        let a = text
            .find(&first)
            .unwrap_or_else(|| panic!("sem OSC 7 inicial: {text:?}"));
        let b = text
            .find(&second)
            .unwrap_or_else(|| panic!("sem OSC 7 após cd: {text:?}"));
        assert!(a < b);
    }

    #[test]
    fn parses_branch_with_upstream() {
        let i = parse_status(
            "/srv/app",
            b"## main...origin/main [ahead 2, behind 1]\0 M index.php\0?? new.txt\0A  src/a.rs\0",
        );
        assert_eq!(i.branch, "main");
        assert_eq!(i.upstream.as_deref(), Some("origin/main"));
        assert_eq!((i.ahead, i.behind), (2, 1));
        assert!(!i.detached);
        assert_eq!(
            i.entries,
            vec![
                GitEntry {
                    path: "/srv/app/index.php".into(),
                    code: " M".into()
                },
                GitEntry {
                    path: "/srv/app/new.txt".into(),
                    code: "??".into()
                },
                GitEntry {
                    path: "/srv/app/src/a.rs".into(),
                    code: "A ".into()
                },
            ]
        );
    }

    #[test]
    fn parses_ahead_only_gone_and_clean() {
        let i = parse_status("/r", b"## dev...origin/dev [ahead 3]\0");
        assert_eq!((i.ahead, i.behind, i.entries.len()), (3, 0, 0));
        let i = parse_status("/r", b"## dev...origin/dev [behind 4]\0");
        assert_eq!((i.ahead, i.behind), (0, 4));
        let i = parse_status("/r", b"## dev...origin/dev [gone]\0");
        assert_eq!((i.branch.as_str(), i.ahead, i.behind), ("dev", 0, 0));
        let i = parse_status("/r", b"## main\0");
        assert_eq!((i.branch.as_str(), i.upstream), ("main", None));
    }

    #[test]
    fn parses_unborn_and_detached() {
        let i = parse_status("/r", b"## No commits yet on master\0?? a\0");
        assert_eq!(i.branch, "master");
        assert_eq!(i.entries.len(), 1);
        let i = parse_status("/r", b"## HEAD (no branch)\0");
        assert!(i.detached);
        assert_eq!(i.branch, "HEAD");
    }

    #[test]
    fn rename_skips_origin_record_and_keeps_odd_names() {
        let i = parse_status(
            "/",
            b"## main\0R  new name.txt\0old.txt\0 M it's \"q\" \xc3\xa7.txt\0?? dir/\0UU conflict\0",
        );
        let paths: Vec<_> = i.entries.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(
            paths,
            ["/new name.txt", "/it's \"q\" ç.txt", "/dir", "/conflict"]
        );
        assert_eq!(i.entries[3].code, "UU");
    }

    #[test]
    fn output_with_banner_noise_before_marker() {
        let out = b"Welcome!\nSSHDECK-GIT\n/srv/app\n## main\0 M a\0";
        let i = parse_output(out).unwrap();
        assert_eq!(i.top, "/srv/app");
        assert_eq!(i.entries[0].path, "/srv/app/a");
        assert!(parse_output(b"nothing here").is_none());
        assert!(parse_output(b"SSHDECK-GIT\n\n").is_none());
    }

    /// Roda o SCRIPT de verdade (`sh -c`, sem ssh) num repositório temporário.
    #[test]
    fn script_against_a_real_repo() {
        let git = |dir: &std::path::Path, args: &[&str]| {
            std::process::Command::new("git")
                .arg("-C")
                .arg(dir)
                .args(["-c", "user.name=t", "-c", "user.email=t@t"])
                .args(["-c", "init.defaultBranch=main"])
                .args(args)
                .output()
        };
        let dir = std::env::temp_dir().join(format!("sshdeck-git-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("sub dir")).unwrap();
        if git(&dir, &["init", "-q"]).is_err() {
            return; // sem git nesta máquina
        }
        std::fs::write(dir.join("a.txt"), "1").unwrap();
        std::fs::write(dir.join("sub dir/it's.txt"), "1").unwrap();
        git(&dir, &["add", "."]).unwrap();
        git(&dir, &["commit", "-qm", "x"]).unwrap();
        std::fs::write(dir.join("a.txt"), "2").unwrap();
        std::fs::write(dir.join("new.txt"), "n").unwrap();
        let out = std::process::Command::new("sh")
            .args(["-c", SCRIPT, "sh"])
            .arg(dir.join("sub dir"))
            .output()
            .unwrap();
        assert!(out.status.success());
        let info = parse_output(&out.stdout).unwrap();
        assert_eq!(
            info.top,
            std::fs::canonicalize(&dir).unwrap().to_string_lossy()
        );
        assert_eq!(info.branch, "main");
        let mut codes: Vec<_> = info
            .entries
            .iter()
            .map(|e| {
                (
                    e.path.rsplit('/').next().unwrap().to_string(),
                    e.code.clone(),
                )
            })
            .collect();
        codes.sort();
        let want = |n: &str, c: &str| (n.to_string(), c.to_string());
        assert_eq!(codes, [want("a.txt", " M"), want("new.txt", "??")]);
        // fora de um repositório: sai com 3 e sem marcador
        let out = std::process::Command::new("sh")
            .args(["-c", SCRIPT, "sh", "/nonexistent-sshdeck-dir"])
            .output()
            .unwrap();
        assert_eq!(out.status.code(), Some(3));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
