//! Cadastro de hosts: validação do formulário, salvar (novo ou edição) e importar do
//! `~/.ssh/config`.

use crate::{
    rdp, sshconfig,
    vault::{self, Host, Kind, Store},
};
use anyhow::{Result, bail};
use rust_i18n::t;
use serde::{Deserialize, Serialize};

/// Os campos do formulário, como digitados (a porta ainda é texto).
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HostForm {
    pub kind: Kind,
    pub alias: String,
    pub hostname: String,
    pub user: String,
    pub port: String,
    pub identity_file: String,
    pub password: String,
    pub notes: String,
    pub domain: String,
    pub resolution: String,
    pub gateway: String,
    /// vazias = padrão (SFTP na porta do SSH, FTP na 21)
    pub sftp_port: String,
    pub ftp_port: String,
}

pub fn default_port(kind: Kind) -> u16 {
    match kind {
        Kind::Ssh => 22,
        Kind::Rdp => rdp::DEFAULT_PORT,
        Kind::Sftp => 22,
        Kind::Ftp => 21,
        Kind::Smb => 445,
    }
}

impl HostForm {
    pub fn from_host(h: &Host) -> Self {
        Self {
            kind: h.kind,
            alias: h.alias.clone(),
            hostname: h.hostname.clone(),
            user: h.user.clone(),
            port: h.port.to_string(),
            identity_file: h.identity_file.clone(),
            password: h.password.clone(),
            notes: h.notes.clone(),
            domain: h.domain.clone(),
            resolution: h.resolution.clone(),
            gateway: h.gateway.clone(),
            sftp_port: h.sftp_port.map(|p| p.to_string()).unwrap_or_default(),
            ftp_port: h.ftp_port.map(|p| p.to_string()).unwrap_or_default(),
        }
    }

    /// Valida e monta o host. Campos que não pertencem ao tipo não são guardados.
    pub fn to_host(&self) -> Result<Host> {
        let alias = self.alias.trim().to_string();
        if alias.is_empty() {
            bail!("{}", t!("err.alias_required"));
        }
        if alias.contains(char::is_whitespace) || alias.contains(['*', '?', '!', '#', '/']) {
            bail!("{}", t!("err.alias_chars"));
        }
        let hostname = self.hostname.trim().to_string();
        if hostname.is_empty() || hostname.contains(char::is_whitespace) {
            bail!("{}", t!("err.hostname"));
        }
        let port = match self.port.trim() {
            "" => default_port(self.kind),
            p => p
                .parse::<u16>()
                .map_err(|_| anyhow::anyhow!("{}", t!("err.port")))?,
        };
        let rdp = self.kind == Kind::Rdp;
        let user = self.user.trim().to_string();
        if rdp && user.is_empty() {
            bail!("{}", t!("err.rdp_user"));
        }
        if rdp && !rdp::valid_resolution(self.resolution.trim()) {
            bail!("{}", t!("err.resolution"));
        }
        let opt_port = |v: &str| -> Result<Option<u16>> {
            match v.trim() {
                "" => Ok(None),
                p => p
                    .parse::<u16>()
                    .ok()
                    .filter(|p| *p > 0)
                    .map(Some)
                    .ok_or_else(|| anyhow::anyhow!("{}", t!("err.port"))),
            }
        };
        // portas extras de arquivos só no SSH; os hosts só de arquivos usam a própria porta
        let (sftp_port, ftp_port) = if self.kind == Kind::Ssh {
            (opt_port(&self.sftp_port)?, opt_port(&self.ftp_port)?)
        } else {
            (None, None)
        };
        let only = |cond: bool, v: &str| if cond { v.trim().to_string() } else { String::new() };
        Ok(Host {
            kind: self.kind,
            alias,
            hostname,
            user,
            port,
            identity_file: only(self.kind.in_ssh_config(), &self.identity_file),
            // senha não é trimada: espaços podem fazer parte dela
            password: self.password.clone(),
            notes: self.notes.trim().to_string(),
            domain: only(rdp || self.kind == Kind::Smb, &self.domain),
            resolution: only(rdp, &self.resolution),
            gateway: only(rdp, &self.gateway),
            sftp_port,
            ftp_port,
            ..Default::default()
        })
    }
}

/// Salva um host novo (`editing = None`) ou a edição do host na posição `editing`.
/// Na edição, o que não está no formulário (datas, informações coletadas) é mantido.
pub fn upsert(store: &mut Store, editing: Option<usize>, host: Host) -> Result<()> {
    let dup = store
        .hosts
        .iter()
        .enumerate()
        .any(|(i, h)| Some(i) != editing && h.alias == host.alias);
    if dup {
        bail!("{}", t!("err.duplicate", alias = host.alias));
    }
    if !host.gateway.is_empty() {
        let ok = host.gateway != host.alias
            && store
                .hosts
                .iter()
                .any(|h| h.alias == host.gateway && h.kind == Kind::Ssh);
        if !ok {
            bail!("{}", t!("err.gateway", gw = host.gateway));
        }
    }
    match editing {
        Some(i) => {
            let old = std::mem::take(&mut store.hosts[i]);
            store.hosts[i] = Host {
                last_used: old.last_used,
                created: old.created,
                updated: Some(vault::now()),
                sysinfo_allowed: old.sysinfo_allowed,
                sysinfo: old.sysinfo,
                rdp_cert: old.rdp_cert,
                ..host
            };
        }
        None => store.hosts.push(Host {
            created: Some(vault::now()),
            ..host
        }),
    }
    Ok(())
}

/// Traz os hosts do `~/.ssh/config` que ainda não estão no cofre. Devolve quantos entraram.
pub fn import(store: &mut Store) -> Result<usize> {
    let mut added = 0;
    for h in sshconfig::import_existing()? {
        if !store.hosts.iter().any(|x| x.alias == h.alias) {
            store.hosts.push(Host {
                created: Some(vault::now()),
                ..h
            });
            added += 1;
        }
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form(alias: &str) -> HostForm {
        HostForm {
            alias: alias.into(),
            hostname: "10.0.0.1".into(),
            ..Default::default()
        }
    }

    #[test]
    fn validation_and_upsert() {
        assert!(form("").to_host().is_err());
        assert!(form("a b").to_host().is_err());
        let h = form("prod").to_host().unwrap();
        assert_eq!(h.port, 22);
        let mut rdp = form("win");
        rdp.kind = Kind::Rdp;
        assert!(rdp.to_host().is_err()); // RDP sem usuário
        rdp.user = "adm".into();
        assert_eq!(rdp.to_host().unwrap().port, rdp::DEFAULT_PORT);

        let mut store = Store::default();
        upsert(&mut store, None, h.clone()).unwrap();
        assert!(upsert(&mut store, None, h.clone()).is_err()); // duplicado
        store.hosts[0].last_used = Some(5);
        let mut edited = h;
        edited.user = "root".into();
        upsert(&mut store, Some(0), edited).unwrap();
        assert_eq!(store.hosts[0].user, "root");
        assert_eq!(store.hosts[0].last_used, Some(5));
        assert!(store.hosts[0].updated.is_some());
    }

    #[test]
    fn default_ports_for_file_kinds() {
        assert_eq!(default_port(Kind::Ssh), 22);
        assert_eq!(default_port(Kind::Rdp), rdp::DEFAULT_PORT);
        assert_eq!(default_port(Kind::Sftp), 22);
        assert_eq!(default_port(Kind::Ftp), 21);
        assert_eq!(default_port(Kind::Smb), 445);
        let mut f = form("nas");
        f.kind = Kind::Smb;
        assert_eq!(f.to_host().unwrap().port, 445);
    }

    fn full(kind: Kind) -> HostForm {
        HostForm {
            kind,
            user: "u".into(),
            identity_file: "~/.ssh/id".into(),
            domain: "CORP".into(),
            resolution: "1920x1080".into(),
            gateway: "gw".into(),
            sftp_port: "2222".into(),
            ftp_port: "2121".into(),
            ..form("x")
        }
    }

    #[test]
    fn file_kinds_keep_only_their_fields() {
        let s = full(Kind::Sftp).to_host().unwrap();
        assert_eq!(s.identity_file, "~/.ssh/id");
        assert!(s.domain.is_empty() && s.resolution.is_empty() && s.gateway.is_empty());
        assert_eq!((s.sftp_port, s.ftp_port), (None, None));

        let f = full(Kind::Ftp).to_host().unwrap();
        assert!(f.identity_file.is_empty() && f.domain.is_empty() && f.gateway.is_empty());
        assert_eq!((f.sftp_port, f.ftp_port), (None, None));

        let m = full(Kind::Smb).to_host().unwrap();
        assert_eq!(m.domain, "CORP");
        assert!(m.identity_file.is_empty() && m.resolution.is_empty() && m.gateway.is_empty());
        assert_eq!((m.sftp_port, m.ftp_port), (None, None));
    }

    #[test]
    fn file_kinds_dont_require_user() {
        for k in [Kind::Sftp, Kind::Ftp, Kind::Smb] {
            let mut f = form("x");
            f.kind = k;
            assert!(f.to_host().is_ok(), "{k:?}");
        }
    }
}
