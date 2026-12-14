use super::*;
use serde::Serialize;

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Workspace {
    spaces: Vec<Space>,
    day_exemptions: Vec<DayExemption>,
    review_settings: ReviewSettings,
    review_log: Vec<Log>,
    article_versions: Vec<Version>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Space {
    id: String,
    name: String,
    kind: String,
    description: String,
    status: String,
    created_at: String,
    updated_at: String,
}
#[derive(Debug, Serialize, Deserialize)]
struct Log {
    id: i64,
    card_id: String,
    grade: String,
    interval_days: f64,
    ease: f64,
    next_review_at: String,
    reviewed_at: String,
    review_item_id: String,
    review_item_source_version: i64,
    prompt_snapshot: String,
    answer_snapshot: String,
}
#[derive(Debug, Serialize, Deserialize)]
struct Version {
    id: String,
    saved_at: String,
    reason: String,
    original: Article,
}
type ImportResult = std::result::Result<(), ArchiveImportError>;

pub(super) fn clear(tx: &Transaction<'_>) -> Result<()> {
    // Keep instance configuration, credentials and operational history local.
    tx.execute_batch("DELETE FROM knowledge_operations; DELETE FROM knowledge_sources; DELETE FROM knowledge_reuse;
        DELETE FROM knowledge_card_relations; DELETE FROM knowledge_card_projects; DELETE FROM article_spaces;
        DELETE FROM review_log; DELETE FROM review_items; DELETE FROM knowledge_cards; DELETE FROM knowledge_projects;
        DELETE FROM article_versions; DELETE FROM articles; DELETE FROM reviews; DELETE FROM day_exemptions;
        DELETE FROM agent_receipts; DELETE FROM app_settings WHERE key IN ('review_new_daily_limit','review_session_limit');")
}
impl Workspace {
    pub(super) fn read(conn: &Connection) -> Result<Self> {
        let spaces=conn.prepare("SELECT id,name,kind,description,status,created_at,updated_at FROM knowledge_projects ORDER BY id")?.query_map([],|r|Ok(Space{
            id:r.get(0)?,name:r.get(1)?,kind:r.get(2)?,description:r.get(3)?,status:r.get(4)?,created_at:r.get(5)?,updated_at:r.get(6)?
        }))?.collect::<Result<_>>()?;
        let day_exemptions = conn
            .prepare(
                "SELECT date,reason,note,created_at,updated_at FROM day_exemptions ORDER BY date",
            )?
            .query_map([], row_to_exemption)?
            .collect::<Result<_>>()?;
        let review_log=conn.prepare("SELECT id,card_id,grade,interval_days,ease,next_review_at,reviewed_at,review_item_id,review_item_source_version,prompt_snapshot,answer_snapshot FROM review_log ORDER BY id")?.query_map([],|r|Ok(Log{
            id:r.get(0)?,card_id:r.get(1)?,grade:r.get(2)?,interval_days:r.get(3)?,ease:r.get(4)?,next_review_at:r.get(5)?,reviewed_at:r.get(6)?,
            review_item_id:r.get(7)?,review_item_source_version:r.get(8)?,prompt_snapshot:r.get(9)?,answer_snapshot:r.get(10)?
        }))?.collect::<Result<_>>()?;
        let article_versions = conn
            .prepare("SELECT id,saved_at,reason,original FROM article_versions ORDER BY id")?
            .query_map([], |r| {
                Ok(Version {
                    id: r.get(0)?,
                    saved_at: r.get(1)?,
                    reason: r.get(2)?,
                    original: serde_json::from_str(&r.get::<_, String>(3)?)
                        .map_err(|_| rusqlite::Error::InvalidQuery)?,
                })
            })?
            .collect::<Result<_>>()?;
        let review_settings = ReviewSettings {
            new_cards_per_day: read_setting_i64(
                conn,
                REVIEW_NEW_DAILY_LIMIT_KEY,
                DEFAULT_REVIEW_NEW_DAILY_LIMIT,
            )?
            .clamp(0, 100),
            session_limit: read_setting_i64(
                conn,
                REVIEW_SESSION_LIMIT_KEY,
                DEFAULT_REVIEW_SESSION_LIMIT,
            )?
            .clamp(1, 100),
        };
        Ok(Self {
            spaces,
            day_exemptions,
            review_settings,
            review_log,
            article_versions,
        })
    }
    pub(super) fn init_spaces(&self, tx: &Transaction<'_>) -> ImportResult {
        for s in &self.spaces {
            if normalize_space_name(&s.name).as_ref() != Some(&s.name)
                || !matches!(s.kind.as_str(), "topic" | "project")
                || !matches!(s.status.as_str(), "archived" | "active")
                || s.id.is_empty()
            {
                return Err(ArchiveImportError::Invalid("空间信息无效".into()));
            }
            tx.execute("INSERT INTO knowledge_projects(id,name,kind,description,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(name) DO NOTHING",params![s.id,s.name,s.kind,s.description,s.status,s.created_at,s.updated_at])?;
        }
        Ok(())
    }
    pub(super) fn apply(
        self,
        tx: &Transaction<'_>,
        ids: &BTreeMap<String, String>,
        fresh: bool,
    ) -> ImportResult {
        if fresh {
            let settings = self.review_settings;
            if !(0..=100).contains(&settings.new_cards_per_day)
                || !(1..=100).contains(&settings.session_limit)
            {
                return Err(ArchiveImportError::Invalid("复习设置无效".into()));
            }
            for (key, value) in [
                (REVIEW_NEW_DAILY_LIMIT_KEY, settings.new_cards_per_day),
                (REVIEW_SESSION_LIMIT_KEY, settings.session_limit),
            ] {
                tx.execute("INSERT OR REPLACE INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)",params![key,value.to_string()])?;
            }
        }
        for e in self.day_exemptions {
            if crate::helpers::parse_date(&e.date).is_err()
                || !crate::helpers::valid_exemption_reason(&e.reason)
            {
                return Err(ArchiveImportError::Invalid("日期豁免无效".into()));
            }
            tx.execute("INSERT OR IGNORE INTO day_exemptions(date,reason,note,created_at,updated_at) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS(SELECT 1 FROM articles WHERE date=?1 AND deleted_at='')",params![e.date,e.reason,e.note,e.created_at,e.updated_at])?;
        }
        for l in self.review_log {
            if !crate::review::valid_grade(&l.grade) || l.card_id.is_empty() {
                return Err(ArchiveImportError::Invalid("复习日志无效".into()));
            }
            tx.execute("INSERT OR IGNORE INTO review_log(id,card_id,grade,interval_days,ease,next_review_at,reviewed_at,review_item_id,review_item_source_version,prompt_snapshot,answer_snapshot) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                params![l.id,l.card_id,l.grade,l.interval_days,l.ease,l.next_review_at,l.reviewed_at,l.review_item_id,l.review_item_source_version,l.prompt_snapshot,l.answer_snapshot])?;
        }
        for mut v in self.article_versions {
            v.original.id = ids
                .get(&v.original.id)
                .ok_or_else(|| ArchiveImportError::Invalid("历史版本缺少记录".into()))?
                .clone();
            tx.execute(
                "INSERT OR IGNORE INTO article_versions VALUES(?,?,?,?,?)",
                params![
                    v.id,
                    v.original.id,
                    v.saved_at,
                    v.reason,
                    serde_json::to_string(&v.original)?
                ],
            )?;
        }
        Ok(())
    }
}
