use super::*;
use crate::agent::{Client, Failure, Outcome};
use crate::{full_package, helpers};
use ring::digest::{Context, SHA256};
use schemars::JsonSchema;
use serde_json::json;
use std::io::{Read, Write};

pub const LIMIT: u64 = 512 * 1024 * 1024;
const TTL: i64 = 1800;
fn now() -> i64 {
    chrono::Utc::now().timestamp()
}
pub fn path(id: &str) -> PathBuf {
    helpers::app_data_dir()
        .join("transfers")
        .join(format!("{id}.zip"))
}
fn remove(id: &str) {
    if Uuid::parse_str(id).is_ok() {
        let _ = std::fs::remove_file(path(id));
        let _ = std::fs::remove_file(path(id).with_extension("part"));
    }
}
struct Hash(Context);
impl Write for Hash {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.update(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
impl Hash {
    fn new() -> Self {
        Self(Context::new(&SHA256))
    }
    fn finish(self) -> String {
        self.0
            .finish()
            .as_ref()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }
}
fn checksum(path: &Path) -> Outcome<(String, u64)> {
    let mut f = std::fs::File::open(path)
        .map_err(|_| Failure("file_missing"))?
        .take(LIMIT + 1);
    let mut h = Hash::new();
    let n = std::io::copy(&mut f, &mut h).map_err(|_| Failure("storage_error"))?;
    if n > LIMIT {
        return Err(Failure("package_too_large"));
    }
    Ok((h.finish(), n))
}
fn fingerprint(data: &Value) -> Outcome<String> {
    let mut h = Hash::new();
    serde_json::to_writer(&mut h, data).map_err(|_| Failure("storage_error"))?;
    Ok(h.finish())
}
fn counts(data: &Value) -> Value {
    let mut result = json!({});
    for key in [
        "articles",
        "reviews",
        "knowledge_cards",
        "review_items",
        "knowledge_projects",
        "knowledge_sources",
        "knowledge_reuse",
        "review_log",
        "day_exemptions",
        "article_versions",
    ] {
        result[key] = json!(data
            .get(key)
            .unwrap_or(&data["workspace"][key])
            .as_array()
            .map_or(0, Vec::len));
    }
    result
}

impl Database {
    fn portable_state(&mut self) -> Outcome {
        self.portable_archive()
            .export_json()
            .map_err(|_| Failure("storage_error"))
    }
    pub(crate) fn verify_import(&mut self, hash: &str) -> bool {
        self.conn
            .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
            .is_ok_and(|s| s == "ok")
            && self
                .conn
                .query_row(
                    "SELECT NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
                    [],
                    |r| r.get::<_, bool>(0),
                )
                .unwrap_or(false)
            && self
                .portable_state()
                .and_then(|v| fingerprint(&v))
                .is_ok_and(|s| s == hash)
    }
    // Restoring an older database can leave package files without a corresponding job.
    pub(crate) fn cleanup_transfers(&self) -> Result<()> {
        self.expire_transfers()?;
        let Ok(entries) = std::fs::read_dir(helpers::app_data_dir().join("transfers")) else {
            return Ok(());
        };
        for entry in entries.flatten() {
            let file = entry.path();
            if !matches!(
                file.extension().and_then(|s| s.to_str()),
                Some("part" | "zip")
            ) {
                continue;
            }
            let Some(id) = file.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if Uuid::parse_str(id).is_err() {
                continue;
            }
            let active=self.conn.query_row("SELECT EXISTS(SELECT 1 FROM agent_transfers WHERE id=?1 AND state IN ('ready','waiting','uploading'))",[id],|r|r.get::<_,bool>(0))?;
            if !active {
                let _ = std::fs::remove_file(file);
            }
        }
        Ok(())
    }
    pub(crate) fn expire_transfers(&self) -> Result<()> {
        let mut stmt=self.conn.prepare("SELECT id FROM agent_transfers t WHERE state NOT IN ('committed','expired','failed') AND (updated_at<=?1 OR NOT EXISTS(SELECT 1 FROM agent_clients c WHERE c.id=t.client_id))")?;
        let ids = stmt
            .query_map([now() - TTL], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>>>()?;
        for id in ids {
            self.conn.execute(
                "UPDATE agent_transfers SET state='expired' WHERE id=?1",
                [&id],
            )?;
            remove(&id);
        }
        self.conn.execute("DELETE FROM agent_transfers WHERE state IN ('failed','expired','committed') AND updated_at<?1",[now()-30*86400])?;
        Ok(())
    }
    fn job(&self, c: &Client, id: &str) -> Outcome {
        Uuid::parse_str(id).map_err(|_| Failure("not_found"))?;
        self.expire_transfers()?;
        let (direction,state,at,raw)=self.conn.query_row("SELECT direction,state,updated_at,summary FROM agent_transfers WHERE id=?1 AND client_id=?2",params![id,c.id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,i64>(2)?,r.get::<_,String>(3)?))).optional()?.ok_or(Failure("forbidden"))?;
        if !c.allows(&direction) {
            return Err(Failure("forbidden"));
        }
        let mut job: Value = serde_json::from_str(&raw).map_err(|_| Failure("storage_error"))?;
        job["direction"] = json!(direction);
        job["transfer_id"] = json!(id);
        job["state"] = json!(state);
        job["expires_at"] = json!(at + TTL);
        job["path"] = json!(format!("/api/mcp/transfers/{id}"));
        Ok(job)
    }
    fn mark(&self, id: &str, state: &str, summary: &Value) -> Result<()> {
        self.conn.execute(
            "UPDATE agent_transfers SET state=?,summary=?,updated_at=? WHERE id=?",
            params![state, summary.to_string(), now(), id],
        )?;
        Ok(())
    }
    pub(crate) fn prepare_transfer(&mut self, c: &Client, direction: &str) -> Outcome {
        self.expire_transfers()?;
        let n:i64=self.conn.query_row("SELECT COUNT(*) FROM agent_transfers WHERE state NOT IN ('committed','failed','expired') AND client_id=?1",[&c.id],|r|r.get(0))?;
        if n >= 10 {
            return Err(Failure("too_many_transfers"));
        }
        let id = Uuid::new_v4().to_string();
        self.conn.execute("INSERT INTO agent_transfers(id,client_id,direction,state,updated_at) VALUES(?,?,?,'waiting',?)",params![id,c.id,direction,now()])?;
        if direction == "export" {
            let result = full_package::write_package(self, &path(&id))
                .map_err(|_| Failure("storage_error"))
                .and_then(|_| checksum(&path(&id)));
            match result {
                Ok((hash, size)) => self.mark(
                    &id,
                    "ready",
                    &json!({"sha256":hash,"bytes":size,"instance":self.instance_id()?}),
                )?,
                Err(e) => {
                    self.fail_transfer(&id, e.0)?;
                    return Err(e);
                }
            }
        }
        self.job(c, &id)
    }
    pub(crate) fn start_transfer(&self, c: &Client, id: &str, upload: bool) -> Outcome {
        let job = self.job(c, id)?;
        if upload {
            if job["direction"] != "import" || job["state"] != "waiting" {
                return Err(Failure("conflict"));
            }
            self.mark(id, "uploading", &json!({}))?;
        } else if job["direction"] != "export" || job["state"] != "ready" {
            return Err(Failure("conflict"));
        }
        if !upload {
            self.agent_event(c, "download", "ok")?;
        }
        Ok(job)
    }
    pub(crate) fn fail_transfer(&self, id: &str, code: &str) -> Result<()> {
        remove(id);
        self.mark(id, "failed", &json!({"error":code}))
    }
    pub(crate) fn preflight(&mut self, c: &Client, id: &str, mut summary: Value) -> Outcome {
        if self.job(c, id)?["state"] != "uploading" {
            return Err(Failure("conflict"));
        }
        let target = self.portable_state()?;
        let totals = counts(&target);
        summary["target_revision"] = json!(fingerprint(&target)?);
        summary["target_instance"] = json!(self.instance_id()?);
        summary["target_empty"] = json!(
            totals
                .as_object()
                .is_some_and(|o| o.values().all(|v| v == 0))
                && target["workspace"]["review_settings"]
                    == json!({"new_cards_per_day":DEFAULT_REVIEW_NEW_DAILY_LIMIT,"session_limit":DEFAULT_REVIEW_SESSION_LIMIT})
        );
        summary["target"] = totals;
        self.mark(id, "ready", &summary)?;
        self.job(c, id)
    }
}
fn normalize(data: Value) -> Outcome {
    let mut scratch = Database::new_in_memory()?;
    scratch
        .portable_archive()
        .import_json_mode(data, true)
        .map_err(|_| Failure("invalid_package"))?;
    scratch.portable_state()
}
pub(crate) fn inspect(id: &str) -> Outcome {
    let path = path(id);
    let (hash, size) = checksum(&path)?;
    let data = full_package::read_package(&path).map_err(|_| Failure("invalid_package"))?;
    let version = data["version"].clone();
    if !data["articles"].is_array()
        || (version == 5
            && [
                "reviews",
                "knowledge_cards",
                "review_items",
                "knowledge_projects",
                "knowledge_sources",
                "knowledge_reuse",
            ]
            .iter()
            .any(|k| !data[k].is_array()))
    {
        return Err(Failure("incomplete_package"));
    }
    let totals = counts(&data);
    let normalized = normalize(data)?;
    if version == 5 && counts(&normalized) != totals {
        return Err(Failure("incomplete_package"));
    }
    Ok(
        json!({"sha256":hash,"bytes":size,"version":version,"source":totals,"legacy":version!=5,
        "normalized":fingerprint(&normalized)?}),
    )
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Ticket {
    transfer_id: String,
}
pub(crate) fn status(db: &mut Database, c: &Client, q: Ticket) -> Outcome {
    db.job(c, &q.transfer_id)
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Commit {
    transfer_id: String,
    sha256: String,
    target_instance: String,
    target_revision: String,
    /// 仅在用户明确确认替换此实例的全部业务数据时设为 true
    #[serde(default)]
    replace: bool,
}
pub(crate) fn commit(db: &mut Database, c: &Client, q: Commit) -> Outcome {
    let id = &q.transfer_id;
    let mut job = db.job(c, id)?;
    if job["direction"] != "import"
        || job["sha256"] != q.sha256
        || job["target_instance"] != q.target_instance
        || db.instance_id()? != q.target_instance
        || job["target_revision"] != q.target_revision
    {
        return Err(Failure("preflight_mismatch"));
    }
    if job["state"] == "committed" {
        return Ok(job);
    }
    if job["state"] != "ready" {
        return Err(Failure("conflict"));
    }
    if job["target_empty"] != true && !q.replace {
        return Err(Failure("target_not_empty"));
    }
    if fingerprint(&db.portable_state()?)? != q.target_revision {
        return Err(Failure("target_changed"));
    }
    let file = path(id);
    if checksum(&file)?.0 != q.sha256 {
        return Err(Failure("checksum_mismatch"));
    }
    let data = full_package::read_package(&file).map_err(|_| Failure("invalid_package"))?;
    // Older formats allocate new IDs for missing spaces or review items.
    // Freeze those IDs before insertion so the post-commit comparison is meaningful.
    let (data, expected) = if job["legacy"] == true {
        let normalized = normalize(data)?;
        let hash = fingerprint(&normalized)?;
        (normalized, hash)
    } else {
        (
            data,
            job["normalized"]
                .as_str()
                .ok_or(Failure("preflight_mismatch"))?
                .to_owned(),
        )
    };
    let report =
        match full_package::apply_package(db, data, &helpers::backups_dir(), true, Some(&expected))
        {
            Ok(v) => v,
            Err(error) => {
                let code = if matches!(error, full_package::PackageImportError::Rollback(_)) {
                    "rollback_failed"
                } else {
                    "import_failed"
                };
                db.fail_transfer(id, code)?;
                return Err(Failure(code));
            }
        };
    job["report"] = report;
    db.mark(id, "committed", &job)?;
    remove(id);
    db.job(c, id)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_space_ids_survive_replacement_verification() {
        let v4 = json!({"version":4,"knowledge_projects":["Work"],"articles":[]});
        let normalized = normalize(v4).unwrap();
        let hash = fingerprint(&normalized).unwrap();
        let mut db = Database::new_in_memory().unwrap();
        db.portable_archive()
            .import_json_mode(normalized, true)
            .unwrap();
        assert!(db.verify_import(&hash));
    }

    #[test]
    fn expired_or_rotated_grants_cannot_start_transfers() {
        let mut db = Database::new_in_memory().unwrap();
        let access = |rotate| crate::agent::Access {
            name: "test".into(),
            permissions: vec!["import".into()],
            rotate,
        };
        let key = db.set_agent(None, access(false)).unwrap();
        let hash = crate::agent::digest(key["token"].as_str().unwrap().as_bytes());
        let client = db.agent_client(&hash).unwrap().unwrap();
        let job = db.prepare_transfer(&client, "import").unwrap();
        let id = job["transfer_id"].as_str().unwrap();
        db.conn
            .execute(
                "UPDATE agent_transfers SET updated_at=?1",
                [now() - TTL - 1],
            )
            .unwrap();
        assert_eq!(db.job(&client, id).unwrap()["state"], "expired");
        assert!(db.start_transfer(&client, id, true).is_err());
        assert!(db.job(&client, "../invalid").is_err());
        db.set_agent(Some(client.id), access(true)).unwrap();
        assert!(db.agent_client(&hash).unwrap().is_none());
    }
}
