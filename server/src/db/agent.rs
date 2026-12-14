use super::*;
use crate::agent::{digest, Access, Client, Failure, Outcome};
use serde_json::json;

fn parse_json(raw: String) -> Result<Value> {
    serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)
}

fn new_secret(prefix: &str) -> String {
    format!(
        "{prefix}{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    )
}

fn validate_access(access: &Access) -> Outcome<(&str, String)> {
    let name = access.name.trim();
    if name.is_empty()
        || name.chars().count() > 60
        || name.chars().any(char::is_control)
        || access.permissions.is_empty()
        || access.permissions.iter().any(|x| {
            !matches!(
                x.as_str(),
                "read" | "write" | "replace" | "review" | "export" | "import"
            )
        })
        || access.permissions.iter().any(|x| x == "replace")
            && !access.permissions.iter().any(|x| x == "write")
    {
        return Err(Failure("invalid_access"));
    }
    let permissions = json!(access.permissions).to_string();
    Ok((name, permissions))
}

impl Database {
    // A physical snapshot may contain revoked bearer digests. Never revive them.
    pub(crate) fn reset_agents_after_restore(&mut self) -> Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM agent_clients; DELETE FROM agent_receipts;
            DELETE FROM agent_transfers; DELETE FROM agent_events;
            UPDATE agent_instance SET id=lower(hex(randomblob(16)));",
        )?;
        tx.commit()
    }

    pub(crate) fn instance_id(&self) -> Result<String> {
        self.conn
            .query_row("SELECT id FROM agent_instance", [], |r| r.get(0))
    }
    pub(crate) fn agent_client(&self, hash: &str) -> Result<Option<Client>> {
        self.conn
            .query_row(
                "SELECT id,name,permissions FROM agent_clients WHERE digest=?1",
                [hash],
                |r| {
                    let raw: String = r.get(2)?;
                    Ok(Client {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        permissions: serde_json::from_str(&raw).unwrap_or_default(),
                    })
                },
            )
            .optional()
    }
    pub(crate) fn agent_dashboard(&self) -> Result<Value> {
        self.expire_transfers()?;
        // Normal token hashes are base64url. Only unclaimed invitations have the pair: prefix.
        let clients = self
            .conn
            .prepare(
                "SELECT id,name,permissions,created_at,used_at,digest GLOB 'pair:*'
             FROM agent_clients ORDER BY rowid DESC",
            )?
            .query_map([], |r| {
                Ok(json!({
                    "id": r.get::<_,String>(0)?, "name": r.get::<_,String>(1)?,
                    "permissions": parse_json(r.get(2)?)?, "created_at": r.get::<_,String>(3)?,
                    "used_at": r.get::<_,Option<String>>(4)?, "pairing_pending": r.get::<_,bool>(5)?
                }))
            })?
            .collect::<Result<Vec<_>>>()?;
        let events=self.conn.prepare("SELECT client,action,outcome,created_at FROM agent_events ORDER BY id DESC LIMIT 50")?.query_map([],|r|Ok(json!({
            "client":r.get::<_,String>(0)?,"action":r.get::<_,String>(1)?,"outcome":r.get::<_,String>(2)?,"at":r.get::<_,String>(3)?
        })))?.collect::<Result<Vec<_>>>()?;
        let jobs=self.conn.prepare("SELECT id,direction,state,updated_at,summary FROM agent_transfers ORDER BY updated_at DESC,rowid DESC LIMIT 30")?.query_map([],|r|Ok(json!({
            "id":r.get::<_,String>(0)?,"direction":r.get::<_,String>(1)?,"state":r.get::<_,String>(2)?,"updated_at":r.get::<_,i64>(3)?,"summary":parse_json(r.get(4)?)?
        })))?.collect::<Result<Vec<_>>>()?;
        Ok(
            json!({"instance":self.instance_id()?,"pairing_supported":true,"clients":clients,"events":events,"jobs":jobs}),
        )
    }
    pub(crate) fn invite_agent(&self, access: Access) -> Outcome {
        let (name, permissions) = validate_access(&access)?;
        let id = Uuid::new_v4().to_string();
        let code = new_secret("dspair_");
        let hash = format!("pair:{}", digest(code.as_bytes()));
        let created_at: String = self.conn.query_row(
            "INSERT INTO agent_clients (id,name,permissions,digest,created_at)
             VALUES (?1,?2,?3,?4,CURRENT_TIMESTAMP) RETURNING created_at",
            params![id, name, permissions, hash],
            |r| r.get(0),
        )?;
        Ok(json!({"id": id, "code": code, "created_at": created_at}))
    }

    pub(crate) fn renew_invitation(&self, id: &str) -> Outcome {
        let code = new_secret("dspair_");
        let hash = format!("pair:{}", digest(code.as_bytes()));
        let created_at: String = self
            .conn
            .query_row(
                "UPDATE agent_clients SET digest=?2, created_at=CURRENT_TIMESTAMP
             WHERE id=?1 AND digest GLOB 'pair:*' RETURNING created_at",
                params![id, hash],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(Failure("conflict"))?;
        Ok(json!({"id": id, "code": code, "created_at": created_at}))
    }

    pub(crate) fn pair_agent(&self, id: &str, hash: &str) -> Outcome {
        let instance = self.instance_id()?;
        let token = new_secret("dsmcp_");
        // Consume the invitation atomically, independent of its creation date.
        let changed = self.conn.execute(
            "UPDATE agent_clients SET digest=?3 WHERE id=?1 AND digest=?2",
            params![id, format!("pair:{hash}"), digest(token.as_bytes())],
        )?;
        if changed == 0 {
            return Err(Failure("unauthorized"));
        }
        Ok(json!({"id":id,"token":token,"instance":instance}))
    }

    pub(crate) fn set_agent(&self, id: Option<String>, access: Access) -> Outcome {
        let (name, permissions) = validate_access(&access)?;
        let rotating = id.is_some();
        let key = id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let token = new_secret("dsmcp_");
        if rotating {
            let changed=self.conn.execute("UPDATE agent_clients SET name=?2,permissions=?3,digest=COALESCE(?4,digest),used_at=CASE WHEN ?4 IS NULL THEN used_at END WHERE id=?1 AND digest NOT GLOB 'pair:*'",
                params![key,name,permissions,access.rotate.then(||digest(token.as_bytes()))])?;
            if changed == 0 {
                return Err(Failure("not_found"));
            }
        } else {
            self.conn.execute("INSERT INTO agent_clients (id,name,permissions,digest,created_at) VALUES (?1,?2,?3,?4,CURRENT_TIMESTAMP)",params![key,name,permissions,digest(token.as_bytes())])?;
        }
        Ok(json!({"id":key,"token":(!rotating||access.rotate).then_some(token)}))
    }
    pub(crate) fn revoke_agent(&self, id: &str) -> Result<bool> {
        let changed = self
            .conn
            .execute("DELETE FROM agent_clients WHERE id=?1", [id])?;
        self.expire_transfers()?;
        Ok(changed > 0)
    }
    pub(crate) fn agent_event(&self, client: &Client, action: &str, outcome: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE agent_clients SET used_at=CURRENT_TIMESTAMP WHERE id=?1",
            [&client.id],
        )?;
        self.conn.execute(
            "INSERT INTO agent_events(client,action,outcome) VALUES(?,?,?)",
            params![client.name, action, outcome],
        )?;
        self.conn.execute(
            "DELETE FROM agent_events WHERE id <= last_insert_rowid()-500",
            [],
        )?;
        Ok(())
    }
}
use schemars::JsonSchema;
use serde::Serialize;

pub(crate) fn revision(a: &Article) -> String {
    digest(json!(a).to_string().as_bytes())
}

impl Database {
    pub(crate) fn article_value(&self, a: &Article) -> Result<Value> {
        let rev = revision(a);
        let writer = self
            .conn
            .query_row(
                "SELECT writer FROM agent_receipts WHERE revision=?1 ORDER BY rowid DESC LIMIT 1",
                [&rev],
                |r| r.get::<_, String>(0),
            )
            .optional()?;
        let mut v = json!(a);
        v["revision"] = json!(rev);
        v["agent"] = json!(writer);
        Ok(v)
    }
    pub(crate) fn occupied(&self, date: &str) -> Result<bool> {
        self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM articles WHERE date=?1)",
            [date],
            |r| r.get(0),
        )
    }
    pub(crate) fn versions(&self) -> Result<Value> {
        let rows=self.conn.prepare("SELECT id,saved_at,reason,json_extract(original,'$.date'),json_extract(original,'$.title'),json_extract(original,'$.word_count') FROM article_versions ORDER BY saved_at DESC,rowid DESC")?.query_map([],|r|Ok(json!({
           "id":r.get::<_,String>(0)?,"saved_at":r.get::<_,String>(1)?,"reason":r.get::<_,String>(2)?,"date":r.get::<_,String>(3)?,"title":r.get::<_,String>(4)?,"word_count":r.get::<_,i64>(5)?
        })))?.collect::<Result<Vec<_>>>()?;
        Ok(json!(rows))
    }
    pub(crate) fn version(&mut self, id: &str, restore: Option<String>) -> Outcome {
        let raw: String = self
            .conn
            .query_row(
                "SELECT original FROM article_versions WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(Failure("not_found"))?;
        let a: Article = serde_json::from_str(&raw).map_err(|_| Failure("storage_error"))?;
        let current = self.articles().find_by_date(&a.date)?;
        let Some(expected) = restore else {
            return Ok(
                json!({"original":a,"current":current.as_ref().map(|a|self.article_value(a)).transpose()?}),
            );
        };
        let current = current
            .filter(|v| v.id == a.id && revision(v) == expected)
            .ok_or(Failure("conflict"))?;
        let tx = self.conn.transaction()?;
        snapshot(&tx, &current, "恢复前")?;
        let saved = ArticlePersistence::save_in(
            &tx,
            ArticleDraft {
                date: a.date,
                title: a.title,
                content: a.content,
                mood: a.mood,
                tags: a.tags,
                spaces: a.spaces,
            },
        )?;
        tx.execute("DELETE FROM article_versions WHERE id=?1", [id])?;
        tx.commit()?;
        Ok(self.article_value(&saved)?)
    }
}
fn snapshot(tx: &Transaction<'_>, a: &Article, reason: &str) -> Result<()> {
    tx.execute(
        "INSERT INTO article_versions VALUES(?1,?2,CURRENT_TIMESTAMP,?3,?4)",
        params![
            Uuid::new_v4().to_string(),
            a.id,
            reason,
            json!(a).to_string()
        ],
    )?;
    Ok(())
}

fn once(
    db: &mut Database,
    c: &Client,
    id: &str,
    input: Value,
    run: impl FnOnce(&Transaction<'_>) -> Outcome,
) -> Outcome {
    if id.trim().is_empty() || id.len() > 128 {
        return Err(Failure("invalid_request_id"));
    }
    let hash = digest(input.to_string().as_bytes());
    if let Some((old, raw)) = db
        .conn
        .query_row(
            "SELECT fingerprint,response FROM agent_receipts WHERE client_id=?1 AND request_id=?2",
            params![c.id, id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?
    {
        return if old == hash {
            Ok(parse_json(raw)?)
        } else {
            Err(Failure("request_id_conflict"))
        };
    }
    // The connection remains exclusively locked for validation, mutation and the receipt.
    let tx = db.conn.transaction()?;
    let result = run(&tx)?;
    tx.execute(
        "INSERT INTO agent_receipts VALUES(?1,?2,?3,?4,?5,?6)",
        params![
            c.id,
            id,
            hash,
            result.to_string(),
            result["revision"].as_str(),
            c.name
        ],
    )?;
    tx.commit()?;
    Ok(result)
}

fn date(s: &str) -> Outcome<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .ok()
        .filter(|d| s.len() == 10 && s == d.to_string())
        .ok_or(Failure("invalid_date"))
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Lookup {
    id: Option<String>,
    date: Option<String>,
}
pub(crate) fn get_record(db: &mut Database, _: &Client, q: Lookup) -> Outcome {
    let a = match (q.id, q.date) {
        (Some(id), None) => db.articles().find_by_id(&id)?,
        (None, Some(d)) => {
            date(&d)?;
            db.articles().find_by_date(&d)?
        }
        _ => return Err(Failure("invalid_arguments")),
    }
    .ok_or(Failure("not_found"))?;
    Ok(db.article_value(&a)?)
}

#[derive(Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Write {
    request_id: String,
    date: String,
    content: String,
    /// create 仅新建，append 默认追加，replace 需额外授权及当前 revision
    mode: Option<String>,
    expected_revision: Option<String>,
    title: Option<String>,
    mood: Option<String>,
    tags: Option<Vec<String>>,
    spaces: Option<Vec<String>>,
}
pub(crate) fn write(db: &mut Database, c: &Client, q: Write) -> Outcome {
    date(&q.date)?;
    let mode = q.mode.as_deref().unwrap_or("append");
    if mode == "replace" && !c.allows("replace") {
        return Err(Failure("forbidden"));
    }
    if q.content.trim().is_empty() || !matches!(mode, "create" | "append" | "replace") {
        return Err(Failure("invalid_arguments"));
    }
    let old = db.articles().find_by_date(&q.date)?;
    let trashed = old.is_none() && db.occupied(&q.date)?;
    once(db, c, &q.request_id, json!(q), |tx| {
        if trashed {
            return Err(Failure("trashed"));
        }
        if mode == "create" && old.is_some()
            || mode == "replace" && (q.expected_revision.is_none() || old.is_none())
            || q.expected_revision.is_some_and(|rev| {
                rev != old
                    .as_ref()
                    .map(revision)
                    .unwrap_or_else(|| "absent".into())
            })
        {
            return Err(Failure("conflict"));
        }
        let action = if old.is_none() { "create" } else { mode };
        let mut draft = ArticleDraft {
            date: q.date,
            title: q.title.unwrap_or_default(),
            mood: q.mood.unwrap_or_default(),
            content: q.content,
            tags: q.tags.unwrap_or_default(),
            spaces: q.spaces.unwrap_or_default(),
        };
        if let Some(a) = old {
            if mode == "replace" {
                snapshot(tx, &a, &format!("Agent · {}", c.name))?
            } else {
                draft.content = if a.content.is_empty() {
                    draft.content
                } else {
                    format!("{}\n\n{}", a.content, draft.content)
                };
                draft.title = a.title.clone();
                draft.mood = a.mood.clone();
            }
            if draft.title.is_empty() {
                draft.title = a.title
            }
            if draft.mood.is_empty() {
                draft.mood = a.mood
            }
            if mode == "append" || draft.tags.is_empty() {
                draft.tags.extend(a.tags)
            }
            if mode == "append" || draft.spaces.is_empty() {
                draft.spaces.extend(a.spaces)
            }
        }
        if draft.content.len() > 1_500_000 {
            return Err(Failure("content_too_large"));
        }
        let a = ArticlePersistence::save_in(tx, draft)?;
        Ok(
            json!({"id":a.id,"revision":revision(&a),"date":a.date,"action":action,"url":format!("/today?date={}",a.date)}),
        )
    })
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Id {
    id: String,
}
pub(crate) fn get_review(db: &mut Database, _: &Client, q: Id) -> Outcome {
    Ok(json!(db
        .reviews()
        .find(&q.id)?
        .ok_or(Failure("not_found"))?))
}
pub(crate) fn get_knowledge(db: &mut Database, _: &Client, q: Id) -> Outcome {
    Ok(json!(db
        .knowledge()
        .find(&q.id)?
        .ok_or(Failure("not_found"))?))
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[derive(Default)]
pub(crate) struct Filters {
    #[serde(default)]
    query: String,
    tag: Option<String>,
    space: Option<String>,
    from: Option<String>,
    to: Option<String>,
    kind: Option<String>,
    status: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}
impl Filters {
    fn page(&self) -> (i64, i64) {
        (
            self.page.unwrap_or(1).clamp(1, 1000000),
            self.page_size.unwrap_or(20).clamp(1, 50),
        )
    }
}
pub(crate) fn records(db: &mut Database, _: &Client, q: Filters) -> Outcome {
    if q.kind.is_some()
        || q.status.is_some()
        || q.from
            .as_ref()
            .zip(q.to.as_ref())
            .is_some_and(|(from, to)| from > to)
    {
        return Err(Failure("invalid_filters"));
    }
    for d in q.from.iter().chain(&q.to) {
        date(d)?;
    }
    let (page, size) = q.page();
    let mut stmt=db.conn.prepare(
        "SELECT a.id,a.date,a.title,a.mood,a.tags,a.word_count,substr(a.content,1,220),
            (SELECT json_group_array(p.name) FROM article_spaces s JOIN knowledge_projects p ON s.space_id=p.id WHERE s.article_id=a.id)
         FROM articles a WHERE a.deleted_at='' AND (?1 IS NULL OR date>=?1) AND (?2 IS NULL OR date<=?2)
         AND (?3 IS NULL OR EXISTS(SELECT 1 FROM json_each(a.tags) WHERE value=?3))
         AND (?4 IS NULL OR EXISTS(SELECT 1 FROM article_spaces s JOIN knowledge_projects p ON p.id=s.space_id WHERE s.article_id=a.id AND p.name=?4 COLLATE NOCASE))
         AND (?5='' OR instr(lower(a.title),lower(?5)) OR instr(lower(a.content),lower(?5)) OR instr(lower(a.tags),lower(?5)))
         ORDER BY a.date DESC LIMIT ?6 OFFSET ?7")?;
    let mut items = stmt
        .query_map(
            params![
                q.from,
                q.to,
                q.tag,
                q.space,
                q.query,
                size + 1,
                (page - 1) * size
            ],
            row_to_article_summary,
        )?
        .collect::<Result<Vec<_>>>()?;
    let more = items.len() > size as usize;
    items.truncate(size as usize);
    Ok(json!({"page":page,"items":items,"has_more":more}))
}
pub(crate) fn knowledge(db: &mut Database, _: &Client, q: Filters) -> Outcome {
    let (page, page_size) = q.page();
    if q.from.is_some() || q.to.is_some() {
        return Err(Failure("invalid_filters"));
    }
    let (items, total) = db.knowledge().query_page_mode(
        KnowledgePageQuery {
            query: &q.query,
            card_type: q.kind.as_deref(),
            status: q.status.as_deref(),
            usage: None,
            tag: q.tag.as_deref(),
            project: q.space.as_deref(),
            quality: None,
            sort: "updated",
            page,
            page_size,
        },
        true,
    )?;
    Ok(json!({"page":page,"items":items,"total":total}))
}
pub(crate) fn reviews(db: &mut Database, _: &Client, q: Filters) -> Outcome {
    let (page, page_size) = q.page();
    if q.from.is_some()
        || q.to.is_some()
        || q.space.is_some()
        || q.tag.is_some()
        || q.kind
            .as_deref()
            .is_some_and(|s| !matches!(s, "weekly" | "monthly"))
        || q.status
            .as_deref()
            .is_some_and(|s| !matches!(s, "draft" | "confirmed"))
    {
        return Err(Failure("invalid_filters"));
    }
    let mut rows = db.reviews().query_page(ReviewPageQuery {
        query: &q.query,
        kind: q.kind.as_deref(),
        status: q.status.as_deref(),
        current_month: &Local::now().format("%Y-%m").to_string(),
        page,
        page_size,
    })?;
    for r in &mut rows.reviews {
        r.content = crate::helpers::truncate_chars(&r.content, 220);
    }
    Ok(json!({"page":page,"items":rows.reviews,"total":rows.total}))
}
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Search {
    query: String,
    page: Option<i64>,
    page_size: Option<i64>,
}
pub(crate) fn search(db: &mut Database, c: &Client, s: Search) -> Outcome {
    if s.query.trim().is_empty() {
        return Err(Failure("invalid_arguments"));
    }
    let filter = || Filters {
        query: s.query.clone(),
        page: s.page,
        page_size: s.page_size,
        ..Default::default()
    };
    Ok(
        json!({"records":records(db,c,filter())?,"knowledge":knowledge(db,c,filter())?,"reviews":reviews(db,c,filter())?}),
    )
}
impl Database {
    pub(crate) fn agent_stats(&mut self) -> Outcome {
        let (records, words) = self.conn.query_row(
            "SELECT count(*),coalesce(sum(word_count),0) FROM articles WHERE deleted_at=''",
            [],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        )?;
        let reuse: i64 = self.conn.query_row(
            "SELECT count(*) FROM knowledge_reuse WHERE deleted_at=''",
            [],
            |r| r.get(0),
        )?;
        let review = self
            .knowledge()
            .stats(&Local::now().date_naive().to_string())?;
        let knowledge = self.knowledge().summary_for_project(None)?;
        Ok(
            json!({"records":records,"words":words,"reuse":reuse,"review":review,"knowledge":knowledge}),
        )
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Period {
    kind: String,
    date: String,
}
struct Source {
    start: String,
    end: String,
    content: String,
    articles: Vec<String>,
    reviews: Vec<String>,
}
fn source(db: &mut Database, kind: &str, anchor: &str) -> Outcome<Source> {
    let (start, end) = crate::helpers::review_period(kind, date(anchor)?)
        .map_err(|_| Failure("invalid_period"))?;
    let (start, end) = (start.to_string(), end.to_string());
    let result = if kind == "weekly" {
        crate::ai::load_weekly_review_source(db, &start, &end)
            .map(|(text, ids)| (text, ids, vec![]))
    } else {
        crate::ai::load_monthly_review_source(db, &start, &end)
    };
    let (content, articles, reviews) = match result {
        Ok(v) => v,
        Err((axum::http::StatusCode::BAD_REQUEST, _)) => Default::default(),
        Err(_) => return Err(Failure("storage_error")),
    };
    Ok(Source {
        start,
        end,
        content,
        articles,
        reviews,
    })
}
pub(crate) fn context(db: &mut Database, _: &Client, q: Period) -> Outcome {
    let s = source(db, &q.kind, &q.date)?;
    Ok(
        json!({"period_start":s.start,"period_end":s.end,"content":s.content,"source_article_ids":s.articles,"source_review_ids":s.reviews}),
    )
}
#[derive(Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct WriteReview {
    request_id: String,
    kind: String,
    date: String,
    title: String,
    content: String,
    status: Option<String>,
    #[serde(default)]
    source_article_ids: Vec<String>,
    #[serde(default)]
    source_review_ids: Vec<String>,
}
pub(crate) fn write_review(db: &mut Database, c: &Client, q: WriteReview) -> Outcome {
    let status = q.status.as_deref().unwrap_or("draft");
    if !matches!(status, "draft" | "confirmed")
        || q.title.trim().is_empty()
        || q.content.trim().is_empty()
    {
        return Err(Failure("invalid_arguments"));
    }
    let s = source(db, &q.kind, &q.date)?;
    once(db, c, &q.request_id, json!(q), |tx| {
        if q.source_article_ids
            .iter()
            .any(|id| !s.articles.contains(id))
            || q.source_review_ids.iter().any(|id| !s.reviews.contains(id))
        {
            return Err(Failure("invalid_source"));
        }
        let (id, version) = ReviewPersistence::save_in(
            tx,
            ReviewDraft {
                kind: q.kind,
                period_start: s.start,
                period_end: s.end,
                title: q.title,
                content: q.content,
                source_article_ids: q.source_article_ids,
                source_review_ids: q.source_review_ids,
                model: format!("Agent · {}", c.name),
            },
        )?;
        if status == "confirmed" {
            tx.execute("UPDATE reviews SET status='confirmed' WHERE id=?1", [&id])?;
        }
        Ok(
            json!({"id":id,"version":version,"status":status,"url":format!("/reviews?reviewId={id}")}),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairing_has_no_time_limit_and_can_be_renewed() {
        let db = Database::new_in_memory().unwrap();
        let invitation = db
            .invite_agent(Access {
                name: "test".into(),
                permissions: vec!["read".into()],
                rotate: false,
            })
            .unwrap();
        let id = invitation["id"].as_str().unwrap();
        let hash = digest(invitation["code"].as_str().unwrap().as_bytes());
        assert!(db.agent_client(&hash).unwrap().is_none());
        assert!(invitation.get("expires_at").is_none());
        let renewed = db.renew_invitation(id).unwrap();
        let new_hash = digest(renewed["code"].as_str().unwrap().as_bytes());
        assert!(db.pair_agent(id, &hash).is_err());
        db.conn
            .execute(
                "UPDATE agent_clients SET created_at='2000-01-01 00:00:00'",
                [],
            )
            .unwrap();
        let dashboard = db.agent_dashboard().unwrap();
        assert_eq!(dashboard["clients"][0]["pairing_pending"], true);
        let token = db.pair_agent(id, &new_hash).unwrap();
        let key = digest(token["token"].as_str().unwrap().as_bytes());
        assert!(db.agent_client(&key).unwrap().is_some());
        assert!(db.pair_agent(id, &new_hash).is_err());
        assert!(db.renew_invitation(id).is_err());
    }
}
