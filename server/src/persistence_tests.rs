use crate::db::{
    ArticleChanges, ArticleDraft, Database, GradeUpdate, KnowledgeCardDraft, KnowledgePageQuery,
    ReviewDraft, ReviewItemDraft, ReviewPageQuery,
};
use crate::models::{Article, KnowledgeCard, Review};
use rusqlite::Connection;
use serde_json::json;

#[test]
fn saving_a_daily_record_applies_record_invariants() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    db.exemptions()
        .upsert("2026-07-16", "休息", "原计划休息")
        .expect("seed exemption");

    let saved = db
        .articles()
        .save(ArticleDraft {
            date: "2026-07-16".into(),
            title: "架构改造".into(),
            content: "  persistence module\n完成  ".into(),
            mood: "专注".into(),
            tags: vec![" 架构 ".into(), "架构".into(), "Rust".into()],
            spaces: vec![],
        })
        .expect("save daily record");

    assert_eq!(saved.word_count, 19);
    assert_eq!(saved.tags, vec!["架构", "Rust"]);
    assert!(db
        .exemptions()
        .get("2026-07-16")
        .expect("load exemption")
        .is_none());
}

#[test]
fn article_export_batch_preserves_order_duplicates_and_space_order() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db
        .articles()
        .save(ArticleDraft {
            date: "2026-08-01".into(),
            title: "第一条".into(),
            content: "first".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec!["Zeta".into(), "Alpha".into()],
        })
        .expect("save first record");
    let second = db
        .articles()
        .save(ArticleDraft {
            date: "2026-08-02".into(),
            title: "第二条".into(),
            content: "second".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("save second record");
    let deleted = db
        .articles()
        .save(ArticleDraft {
            date: "2026-08-03".into(),
            title: "已删除".into(),
            content: "deleted".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("save deleted record");
    db.articles().delete(&deleted.id).expect("soft delete");

    let requested = vec![
        second.id.clone(),
        "missing-id".into(),
        first.id.clone(),
        second.id.clone(),
        deleted.id,
    ];
    let records = db.articles().by_ids(&requested).expect("batch export read");
    assert_eq!(
        records
            .iter()
            .map(|article| article.id.as_str())
            .collect::<Vec<_>>(),
        vec![second.id.as_str(), first.id.as_str(), second.id.as_str()]
    );
    assert_eq!(records[1].spaces, vec!["Alpha", "Zeta"]);
}

#[test]
fn knowledge_label_lookup_is_lightweight_ordered_and_active_only() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save first");
    let mut second_draft = card_draft("confirmed");
    second_draft.title = "第二张卡".into();
    let second = db.knowledge().save(second_draft).expect("save second");
    let mut deleted_draft = card_draft("confirmed");
    deleted_draft.title = "已删除卡".into();
    let deleted = db.knowledge().save(deleted_draft).expect("save deleted");
    db.knowledge()
        .batch_update(std::slice::from_ref(&deleted.id), "delete", &[])
        .expect("delete card");

    let requested = vec![
        second.id.clone(),
        deleted.id,
        first.id.clone(),
        second.id.clone(),
    ];
    let labels = db
        .knowledge()
        .labels(Some(&requested))
        .expect("load requested labels");
    assert_eq!(
        labels
            .iter()
            .map(|label| label.id.as_str())
            .collect::<Vec<_>>(),
        vec![second.id.as_str(), first.id.as_str(), second.id.as_str()]
    );
    let all_labels = db.knowledge().labels(None).expect("load title index");
    let all_cards = db.knowledge().list().expect("load compatibility list");
    assert_eq!(
        all_labels
            .iter()
            .map(|label| (&label.id, &label.title))
            .collect::<Vec<_>>(),
        all_cards
            .iter()
            .map(|card| (&card.id, &card.title))
            .collect::<Vec<_>>()
    );
}

#[tokio::test]
async fn knowledge_label_request_accepts_repeated_ids() {
    use axum::{
        body::{to_bytes, Body},
        handler::Handler,
        http::{Request, StatusCode},
    };
    use std::sync::{Arc, Mutex};

    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db.knowledge().save(card_draft("confirmed")).unwrap();
    let mut second_draft = card_draft("confirmed");
    second_draft.title = "第二条知识".into();
    let second = db.knowledge().save(second_draft).unwrap();
    let state = Arc::new(Mutex::new(db));
    let request = |query: &str| {
        Request::builder()
            .uri(format!("/api/knowledge-cards/labels?{query}"))
            .body(Body::empty())
            .unwrap()
    };

    for (query, expected) in [
        (
            format!("id={}", first.id),
            json!([{ "id": first.id, "title": first.title }]),
        ),
        (
            format!("id={}&id=missing%2Fid&id={}", second.id, first.id),
            json!([
                { "id": second.id, "title": second.title },
                { "id": first.id, "title": first.title },
            ]),
        ),
    ] {
        let response = crate::knowledge::card_labels
            .call(request(&query), state.clone())
            .await;
        let status = response.status();
        let body = to_bytes(response.into_body(), 4096).await.unwrap();
        assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&body).unwrap(),
            expected
        );
    }

    let all = crate::knowledge::card_labels
        .call(request("all=true"), state.clone())
        .await;
    assert_eq!(all.status(), StatusCode::OK);
    for invalid in [
        "",
        "id=",
        "all=false&id=any",
        "all=true&id=any",
        "all=true&all=true",
    ] {
        let response = crate::knowledge::card_labels
            .call(request(invalid), state.clone())
            .await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{invalid}");
    }
}

#[test]
fn daily_record_listing_and_trash_are_paginated_and_reversible() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db
        .articles()
        .save(ArticleDraft {
            date: "2026-08-16".into(),
            title: "第一条".into(),
            content: "分页测试一".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("save first record");
    db.articles()
        .save(ArticleDraft {
            date: "2026-08-17".into(),
            title: "第二条".into(),
            content: "分页测试二".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("save second record");
    let third = db
        .articles()
        .save(ArticleDraft {
            date: "2026-08-18".into(),
            title: "第三条".into(),
            content: "分页测试三 trashmarker".into(),
            mood: "".into(),
            tags: vec!["可恢复".into()],
            spaces: vec!["回收站测试".into()],
        })
        .expect("save third record");

    let first_page = db.articles().list_page(1, 2).expect("load first page");
    assert_eq!(first_page.page, 1);
    assert_eq!(first_page.page_size, 2);
    assert_eq!(first_page.total, 3);
    assert!(first_page.has_more);
    assert_eq!(first_page.items.len(), 2);
    assert_eq!(first_page.items[0].date, "2026-08-18");

    let second_page = db.articles().list_page(2, 2).expect("load last page");
    assert_eq!(second_page.total, 3);
    assert!(!second_page.has_more);
    assert_eq!(second_page.items.len(), 1);
    assert_eq!(second_page.items[0].id, first.id);
    assert_eq!(db.articles().search("trashmarker").unwrap().len(), 1);

    assert!(db.articles().delete(&third.id).expect("soft delete record"));
    assert!(!db
        .articles()
        .delete(&third.id)
        .expect("repeated delete is not a new deletion"));
    assert!(db
        .articles()
        .find_by_id(&third.id)
        .expect("query deleted record")
        .is_none());
    let active = db.articles().list_page(1, 20).expect("list active records");
    assert_eq!(active.total, 2);
    assert_eq!(active.items.len(), 2);
    let trash = db
        .articles()
        .list_trash(1, 20)
        .expect("list deleted records");
    assert_eq!(trash.total, 1);
    assert_eq!(trash.items[0].id, third.id);
    assert!(db.articles().search("trashmarker").unwrap().is_empty());
    assert!(db
        .articles()
        .list_by_space("回收站测试", 1, 20)
        .expect("exclude deleted records from spaces")
        .is_empty());
    assert!(db
        .articles()
        .full_between("2026-08-16", "2026-08-18")
        .expect("exclude deleted records from exports")
        .iter()
        .all(|article| article.id != third.id));

    assert!(db.articles().restore(&third.id).expect("restore record"));
    assert!(!db.articles().restore(&third.id).expect("restore only once"));
    let restored = db
        .articles()
        .find_by_id(&third.id)
        .expect("query restored record")
        .expect("restored record exists");
    assert_eq!(restored.spaces, vec!["回收站测试"]);
    assert_eq!(db.articles().search("trashmarker").unwrap().len(), 1);
    assert_eq!(db.articles().list_page(1, 20).unwrap().total, 3);
    assert_eq!(
        db.articles()
            .summaries_by_month(2026, 8)
            .expect("list restored month")
            .len(),
        3
    );
    assert!(db.articles().delete(&third.id).expect("delete again"));
    assert!(!db
        .articles()
        .delete(&third.id)
        .expect("do not delete twice"));
}

#[test]
fn daily_records_and_knowledge_cards_share_named_spaces() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    let topic = db
        .knowledge()
        .create_space("  C++  ", "topic", "语言、标准库与工程实践")
        .expect("create topic")
        .expect("topic should be created");
    assert_eq!(topic.name, "C++");
    assert_eq!(topic.kind, "topic");
    assert_eq!(topic.description, "语言、标准库与工程实践");

    let article = db
        .articles()
        .save(ArticleDraft {
            date: "2026-07-17".into(),
            title: "C++ 学习记录".into(),
            content: "今天整理了 RAII。".into(),
            mood: "专注".into(),
            tags: vec!["学习".into()],
            spaces: vec!["C++".into(), "系统设计".into(), "C++".into()],
        })
        .expect("save daily record");
    assert_eq!(article.spaces.len(), 2);
    assert!(article.spaces.contains(&"C++".to_string()));
    assert!(article.spaces.contains(&"系统设计".to_string()));
    let summaries = db
        .articles()
        .list_page(1, 20)
        .expect("list daily summaries")
        .items;
    assert_eq!(summaries[0].spaces.len(), 2);
    assert!(summaries[0].spaces.contains(&"C++".to_string()));
    assert!(summaries[0].spaces.contains(&"系统设计".to_string()));
    assert_eq!(
        db.articles()
            .list_page(0, -1)
            .expect("clamp invalid article pagination")
            .items
            .len(),
        1,
        "invalid page and page size must not turn into an unbounded query"
    );
    let cpp_articles = db
        .articles()
        .list_by_space(" c++ ", 1, 20)
        .expect("list records in C++ space");
    assert_eq!(cpp_articles.len(), 1);
    assert_eq!(cpp_articles[0].id, article.id);
    assert!(db
        .articles()
        .list_by_space("不存在的空间", 1, 20)
        .expect("list empty space")
        .is_empty());

    let mut card = card_draft("confirmed");
    card.title = "RAII 的核心价值".into();
    card.projects = vec!["C++".into()];
    let card = db.knowledge().save(card).expect("save knowledge card");
    assert_eq!(card.projects, vec!["C++"]);

    let spaces = db.knowledge().list_projects().expect("list spaces");
    let cpp = spaces
        .iter()
        .find(|space| space.name == "C++")
        .expect("C++ space exists");
    assert_eq!(cpp.kind, "topic");
    assert_eq!(
        cpp.count, 1,
        "knowledge count remains distinct from daily count"
    );
    assert_eq!(cpp.article_count, 1);
    assert_eq!(cpp.total_count, 2);
    let system_design = spaces
        .iter()
        .find(|space| space.name == "系统设计")
        .expect("auto-created daily-record space exists");
    assert_eq!(system_design.count, 0);
    assert_eq!(system_design.article_count, 1);
    assert_eq!(system_design.total_count, 1);

    assert!(db
        .articles()
        .delete(&article.id)
        .expect("move record to trash"));
    let hidden_spaces = db
        .knowledge()
        .list_projects()
        .expect("count spaces without trash");
    assert_eq!(
        hidden_spaces
            .iter()
            .find(|space| space.name == "C++")
            .expect("C++ space remains")
            .article_count,
        0
    );
    assert!(db
        .articles()
        .restore(&article.id)
        .expect("restore record from trash"));

    let restored = db
        .articles()
        .find_by_date("2026-07-17")
        .expect("load daily record")
        .expect("daily record exists");
    assert_eq!(restored.spaces.len(), 2);
    assert!(restored.spaces.contains(&"C++".to_string()));
    assert!(restored.spaces.contains(&"系统设计".to_string()));

    let updated = db
        .articles()
        .update(
            &article.id,
            ArticleChanges {
                title: "只改正文".into(),
                content: "更新后的记录".into(),
                mood: "专注".into(),
                tags: None,
                spaces: None,
            },
        )
        .expect("update daily record")
        .expect("daily record still exists");
    assert_eq!(updated.spaces, restored.spaces);
    assert_eq!(updated.tags, vec!["学习"]);
}

#[test]
fn invalid_portable_archive_imports_nothing() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let archive = json!({
        "version": 2,
        "articles": [{
            "id": "article-1",
            "date": "2026-07-16",
            "title": "不应落盘",
            "content": "valid article before invalid review",
            "mood": "",
            "tags": ["备份"],
            "word_count": 33,
            "created_at": "2026-07-16T09:00:00",
            "updated_at": "2026-07-16T09:00:00"
        }],
        "reviews": [{
            "id": "review-1",
            "kind": "yearly",
            "period_start": "2026-07-01",
            "period_end": "2026-07-31",
            "version": 1,
            "status": "draft",
            "title": "非法复盘",
            "content": "invalid kind",
            "source_article_ids": ["article-1"],
            "source_review_ids": [],
            "model": "test",
            "generated_at": "2026-07-16T09:00:00",
            "updated_at": "2026-07-16T09:00:00"
        }],
        "knowledge_cards": []
    });

    assert!(db.portable_archive().import_json(archive).is_err());
    assert!(db
        .articles()
        .find_by_date("2026-07-16")
        .expect("query daily record")
        .is_none());
}

#[test]
fn portable_archive_refuses_to_silently_drop_removed_profile_data() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let archive = json!({
        "version": 4,
        "articles": [{
            "id": "article-1",
            "date": "2026-07-16",
            "title": "记录",
            "content": "必须保留",
            "mood": "",
            "tags": [],
            "word_count": 5,
            "created_at": "2026-07-16T09:00:00",
            "updated_at": "2026-07-16T09:00:00"
        }],
        "reviews": [],
        "knowledge_cards": [],
        "personal_profile": {"profile": {"name": "旧档案"}}
    });

    let error = db
        .portable_archive()
        .import_json(archive)
        .expect_err("legacy profile data must not be ignored");
    assert!(error.to_string().contains("为避免静默丢弃"));
    assert!(db
        .articles()
        .find_by_date("2026-07-16")
        .expect("query daily record")
        .is_none());
}

#[test]
fn portable_archive_round_trip_preserves_daily_records_as_domain_values() {
    let mut source = Database::new_in_memory().expect("source database");
    source
        .articles()
        .save(ArticleDraft {
            date: "2026-07-15".into(),
            title: "Persistence".into(),
            content: "round trip".into(),
            mood: "稳定".into(),
            tags: vec!["Rust".into(), "备份".into()],
            spaces: vec!["C++".into()],
        })
        .expect("seed record");

    let archive = source
        .portable_archive()
        .export_json()
        .expect("export archive");
    assert_eq!(archive["articles"][0]["tags"], json!(["Rust", "备份"]));
    assert_eq!(archive["articles"][0]["spaces"], json!(["C++"]));

    let mut target = Database::new_in_memory().expect("target database");
    let report = target
        .portable_archive()
        .import_json(archive)
        .expect("import archive");
    assert_eq!(report.imported_articles, 1);

    let restored = target
        .articles()
        .find_by_date("2026-07-15")
        .expect("load restored record")
        .expect("restored record");
    assert_eq!(restored.content, "round trip");
    assert_eq!(restored.word_count, 9);
    assert_eq!(restored.tags, vec!["Rust", "备份"]);
    assert_eq!(restored.spaces, vec!["C++"]);
}

#[test]
fn portable_archive_round_trip_preserves_deleted_record_state() {
    let mut source = Database::new_in_memory().expect("source database");
    let article = source
        .articles()
        .save(ArticleDraft {
            date: "2026-07-14".into(),
            title: "待恢复记录".into(),
            content: "删除状态也需要迁移".into(),
            mood: "".into(),
            tags: vec!["迁移".into()],
            spaces: vec!["备份测试".into()],
        })
        .expect("seed record");
    assert!(source
        .articles()
        .delete(&article.id)
        .expect("soft delete source record"));

    let archive = source
        .portable_archive()
        .export_json()
        .expect("export archive with trash");
    assert!(archive["articles"]
        .as_array()
        .expect("archive articles")
        .iter()
        .any(|value| value["deleted_at"]
            .as_str()
            .is_some_and(|value| !value.is_empty())));

    let mut target = Database::new_in_memory().expect("target database");
    let report = target
        .portable_archive()
        .import_json(archive)
        .expect("import archive with trash");
    assert_eq!(report.imported_articles, 1);
    assert!(target
        .articles()
        .find_by_date("2026-07-14")
        .expect("active query excludes imported tombstone")
        .is_none());
    assert_eq!(target.articles().list_trash(1, 20).unwrap().total, 1);
    assert!(target.articles().restore(&article.id).unwrap());
    assert!(target
        .articles()
        .find_by_date("2026-07-14")
        .unwrap()
        .is_some());
}

#[test]
fn legacy_archive_does_not_silently_restore_a_local_deleted_record() {
    let mut db = Database::new_in_memory().expect("database");
    let article = db
        .articles()
        .save(ArticleDraft {
            date: "2026-07-13".into(),
            title: "本地已删除".into(),
            content: "本地墓碑必须保留".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("seed record");
    assert!(db.articles().delete(&article.id).unwrap());

    let legacy_archive = json!({
        "version": 2,
        "articles": [{
            "id": article.id,
            "date": "2026-07-13",
            "title": "旧归档副本",
            "content": "旧归档内容",
            "mood": "",
            "tags": [],
            "created_at": "2026-07-13T09:00:00",
            "updated_at": "2026-07-13T09:00:00"
        }]
    });
    db.portable_archive()
        .import_json(legacy_archive)
        .expect("import legacy archive");

    assert!(db.articles().find_by_date("2026-07-13").unwrap().is_none());
    assert_eq!(db.articles().list_trash(1, 20).unwrap().total, 1);
}

#[test]
fn sqlite_snapshot_can_be_verified_before_restore() {
    let mut db = Database::new_in_memory().unwrap();
    db.articles()
        .save(ArticleDraft {
            date: "2026-07-16".into(),
            title: "迁移验证".into(),
            content: "快照必须能够独立打开。".into(),
            mood: "平静".into(),
            tags: vec!["backup".into()],
            spaces: vec![],
        })
        .unwrap();
    let path = std::env::temp_dir().join(format!("daily-summary-{}.db", uuid::Uuid::new_v4()));
    db.snapshot_to(path.to_str().unwrap()).unwrap();

    Database::verify_file(&path).unwrap();
    std::fs::remove_file(path).unwrap();
}

#[test]
fn ordinary_snapshot_excludes_wallpaper_data_without_mutating_the_live_database() {
    let mut live = Database::new_in_memory().unwrap();
    let assigned = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 53,
        cycle_daily: false,
    };
    assert!(live
        .wallpapers()
        .update_target("stats", &assigned, 0)
        .unwrap());
    live.articles()
        .save(ArticleDraft {
            date: "2026-08-01".into(),
            title: "快照业务记录".into(),
            content: "应保留".into(),
            mood: "平静".into(),
            tags: vec![],
            spaces: vec![],
        })
        .unwrap();
    let path = std::env::temp_dir().join(format!(
        "daily-summary-business-{}.db",
        uuid::Uuid::new_v4()
    ));
    live.snapshot_without_wallpapers_to(&path).unwrap();

    let snapshot = Connection::open(&path).unwrap();
    let asset_count: i64 = snapshot
        .query_row("SELECT COUNT(*) FROM wallpaper_assets", [], |row| {
            row.get(0)
        })
        .unwrap();
    let (revision, preferences_json, presets_json): (i64, String, String) = snapshot
        .query_row(
            "SELECT revision, preferences_json, presets_json FROM wallpaper_state WHERE id=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!(asset_count, 0);
    assert_eq!(revision, 0);
    assert_eq!(presets_json, "[]");
    assert_eq!(
        serde_json::from_str::<crate::models::WallpaperPreferences>(&preferences_json).unwrap(),
        crate::models::default_wallpaper_preferences()
    );
    let article_count: i64 = snapshot
        .query_row("SELECT COUNT(*) FROM articles", [], |row| row.get(0))
        .unwrap();
    assert_eq!(article_count, 1);
    drop(snapshot);

    let live_wallpapers = live.wallpapers().snapshot().unwrap();
    assert_eq!(live_wallpapers.assets.len(), 13);
    assert_eq!(
        live_wallpapers.preferences["stats"].value.wallpaper_ids,
        vec!["anime-night"]
    );
    assert!(live
        .articles()
        .find_by_date("2026-08-01")
        .unwrap()
        .is_some());
    std::fs::remove_file(path).unwrap();
}

#[test]
fn restoring_a_business_snapshot_preserves_target_wallpapers() {
    let mut target = Database::new_in_memory().unwrap();
    let assigned = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 47,
        cycle_daily: false,
    };
    assert!(target
        .wallpapers()
        .update_target("stats", &assigned, 0)
        .unwrap());
    let wallpaper_state_path = std::env::temp_dir().join(format!(
        "daily-summary-wall-state-{}.db",
        uuid::Uuid::new_v4()
    ));
    target
        .snapshot_to(wallpaper_state_path.to_str().unwrap())
        .unwrap();

    let mut incoming = Database::new_in_memory().unwrap();
    incoming
        .articles()
        .save(ArticleDraft {
            date: "2026-08-02".into(),
            title: "恢复的记录".into(),
            content: "业务数据".into(),
            mood: "专注".into(),
            tags: vec![],
            spaces: vec![],
        })
        .unwrap();
    let business_path = std::env::temp_dir().join(format!(
        "daily-summary-business-restore-{}.db",
        uuid::Uuid::new_v4()
    ));
    incoming
        .snapshot_without_wallpapers_to(&business_path)
        .unwrap();
    target.restore_from_snapshot(&business_path).unwrap();
    target.initialize().unwrap();
    target
        .restore_wallpaper_state_from_snapshot(&wallpaper_state_path)
        .unwrap();

    let restored = target.wallpapers().snapshot().unwrap();
    assert_eq!(restored.assets.len(), 13);
    assert_eq!(
        restored.preferences["stats"].value.wallpaper_ids,
        vec!["anime-night"]
    );
    assert!(target
        .articles()
        .find_by_date("2026-08-02")
        .unwrap()
        .is_some());
    std::fs::remove_file(wallpaper_state_path).unwrap();
    std::fs::remove_file(business_path).unwrap();
}

#[test]
fn operational_restore_preserves_wallpapers_in_the_database_file() {
    let mut target = Database::new_in_memory().unwrap();
    let assigned = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 47,
        cycle_daily: false,
    };
    assert!(target
        .wallpapers()
        .update_target("stats", &assigned, 0)
        .unwrap());
    let wallpaper_state = std::env::temp_dir().join(format!(
        "daily-summary-wall-state-{}.db",
        uuid::Uuid::new_v4()
    ));
    target
        .snapshot_to(wallpaper_state.to_str().unwrap())
        .unwrap();

    let mut incoming = Database::new_in_memory().unwrap();
    let business = std::env::temp_dir().join(format!(
        "daily-summary-business-restore-{}.db",
        uuid::Uuid::new_v4()
    ));
    incoming.snapshot_without_wallpapers_to(&business).unwrap();
    Database::preserve_wallpaper_state(&wallpaper_state, &business).unwrap();
    Database::verify_file(&business).unwrap();
    let merged = Connection::open(&business).unwrap();
    let count: i64 = merged
        .query_row("SELECT COUNT(*) FROM wallpaper_assets", [], |row| {
            row.get(0)
        })
        .unwrap();
    let preferences_json: String = merged
        .query_row(
            "SELECT preferences_json FROM wallpaper_state WHERE id=1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let preferences: crate::models::WallpaperPreferences =
        serde_json::from_str(&preferences_json).unwrap();
    assert_eq!(count, 13);
    assert_eq!(
        preferences["stats"].value.wallpaper_ids,
        vec!["anime-night"]
    );
    drop(merged);
    std::fs::remove_file(wallpaper_state).unwrap();
    std::fs::remove_file(business).unwrap();
}

#[test]
fn sqlite_snapshot_can_be_restored_into_the_live_database() {
    let mut source = Database::new_in_memory().unwrap();
    source
        .articles()
        .save(ArticleDraft {
            date: "2026-07-17".into(),
            title: "恢复后的记录".into(),
            content: "来自已验证快照".into(),
            mood: "专注".into(),
            tags: vec!["restore".into()],
            spaces: vec![],
        })
        .unwrap();
    let path = std::env::temp_dir().join(format!("daily-summary-{}.db", uuid::Uuid::new_v4()));
    source.snapshot_to(path.to_str().unwrap()).unwrap();

    let mut live = Database::new_in_memory().unwrap();
    live.articles()
        .save(ArticleDraft {
            date: "2026-07-18".into(),
            title: "当前记录".into(),
            content: "恢复前的数据".into(),
            mood: "平静".into(),
            tags: vec![],
            spaces: vec![],
        })
        .unwrap();
    live.restore_from_snapshot(&path).unwrap();

    assert!(live
        .articles()
        .find_by_date("2026-07-18")
        .unwrap()
        .is_none());
    let restored = live
        .articles()
        .find_by_date("2026-07-17")
        .unwrap()
        .expect("restored record");
    assert_eq!(restored.title, "恢复后的记录");
    assert_eq!(restored.tags, vec!["restore"]);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn corrupted_file_is_rejected_before_restore() {
    let path = std::env::temp_dir().join(format!("daily-summary-{}.db", uuid::Uuid::new_v4()));
    std::fs::write(&path, b"not a sqlite database").unwrap();

    assert!(Database::verify_file(&path).is_err());
    std::fs::remove_file(path).unwrap();
}

#[test]
fn daily_record_http_shape_uses_tag_values() {
    let record = Article {
        id: "article-1".into(),
        date: "2026-07-16".into(),
        title: "HTTP seam".into(),
        content: "domain values".into(),
        mood: "".into(),
        tags: vec!["Rust".into(), "架构".into()],
        word_count: 12,
        created_at: "2026-07-16T09:00:00".into(),
        updated_at: "2026-07-16T09:00:00".into(),
        spaces: vec![],
    };

    let json = serde_json::to_value(record).expect("serialize daily record");
    assert_eq!(json["tags"], json!(["Rust", "架构"]));
}

#[test]
fn review_and_knowledge_http_shapes_hide_storage_serialization() {
    let review = Review {
        id: "review-1".into(),
        kind: "weekly".into(),
        period_start: "2026-07-13".into(),
        period_end: "2026-07-19".into(),
        version: 1,
        status: "draft".into(),
        title: "周复盘".into(),
        content: "content".into(),
        source_article_ids: vec!["article-1".into()],
        source_review_ids: vec![],
        model: "test".into(),
        generated_at: "2026-07-16T09:00:00".into(),
        updated_at: "2026-07-16T09:00:00".into(),
    };
    let card = KnowledgeCard {
        id: "card-1".into(),
        card_type: "method".into(),
        status: "draft".into(),
        title: "Persistence".into(),
        content: "Hide storage serialization".into(),
        tags: vec!["架构".into()],
        source_article_id: "article-1".into(),
        source_review_id: "".into(),
        source_date: "2026-07-16".into(),
        source_excerpt: "excerpt".into(),
        created_at: "2026-07-16T09:00:00".into(),
        updated_at: "2026-07-16T09:00:00".into(),
        content_version: 1,
        review_state: "new".into(),
        review_interval_days: 0.0,
        review_ease: 2.5,
        review_count: 0,
        last_reviewed_at: "".into(),
        next_review_at: "".into(),
        usage_count: 0,
        last_used_at: "".into(),
        related_ids: vec![],
        declared_related_ids: vec![],
        first_reviewed_at: "".into(),
        projects: vec![],
    };

    let review_json = serde_json::to_value(review).expect("serialize review");
    let card_json = serde_json::to_value(card).expect("serialize knowledge card");
    assert_eq!(review_json["source_article_ids"], json!(["article-1"]));
    assert_eq!(review_json["source_review_ids"], json!([]));
    assert_eq!(card_json["tags"], json!(["架构"]));
}

#[test]
fn review_versions_are_allocated_when_the_review_is_persisted() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let draft = || ReviewDraft {
        kind: "weekly".into(),
        period_start: "2026-07-13".into(),
        period_end: "2026-07-19".into(),
        title: "周复盘".into(),
        content: "content".into(),
        source_article_ids: vec![],
        source_review_ids: vec![],
        model: "mock".into(),
    };

    let first = db.reviews().save(draft()).expect("first review");
    let second = db.reviews().save(draft()).expect("second review");
    assert_eq!((first.version, second.version), (1, 2));
}

#[test]
fn review_query_returns_filtered_pages_and_library_counts() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let save = |db: &mut Database, start: &str, end: &str, title: &str| {
        db.reviews()
            .save(ReviewDraft {
                kind: "weekly".into(),
                period_start: start.into(),
                period_end: end.into(),
                title: title.into(),
                content: format!("{title} 内容"),
                source_article_ids: vec![],
                source_review_ids: vec![],
                model: "mock".into(),
            })
            .expect("save review")
    };

    let first = save(&mut db, "2026-07-13", "2026-07-19", "第一份复盘");
    let second = save(&mut db, "2026-08-03", "2026-08-09", "第二份复盘");
    let cross_month = save(&mut db, "2026-07-30", "2026-08-05", "跨月复盘");
    db.reviews()
        .update(&second.id, &second.title, &second.content, "confirmed")
        .expect("confirm review");

    let result = db
        .reviews()
        .query_page(ReviewPageQuery {
            query: "",
            kind: None,
            status: None,
            current_month: "2026-07",
            page: 1,
            page_size: 1,
        })
        .expect("query first page");
    assert_eq!(result.total, 3);
    assert_eq!(result.draft_count, 2);
    assert_eq!(result.confirmed_count, 1);
    assert_eq!(result.current_month_weekly_drafts, 1);
    assert_eq!(result.reviews.len(), 1);
    assert_eq!(result.reviews[0].id, second.id);
    assert!(result.latest_generated_at.is_some());

    let result = db
        .reviews()
        .query_page(ReviewPageQuery {
            query: "",
            kind: None,
            status: None,
            current_month: "2026-08",
            page: 1,
            page_size: 24,
        })
        .expect("query cross-month review summary");
    assert_eq!(result.current_month_weekly_drafts, 1);
    assert!(result
        .reviews
        .iter()
        .any(|review| review.id == cross_month.id));

    let result = db
        .reviews()
        .query_page(ReviewPageQuery {
            query: "第二份",
            kind: Some("weekly"),
            status: Some("confirmed"),
            current_month: "2026-08",
            page: 1,
            page_size: 24,
        })
        .expect("query filtered reviews");
    assert_eq!(result.total, 1);
    assert_eq!(result.draft_count, 0);
    assert_eq!(result.confirmed_count, 1);
    assert_eq!(result.reviews.len(), 1);
    assert_eq!(result.reviews[0].id, second.id);
    assert_eq!(first.status, "draft");
}

#[test]
fn invalid_knowledge_batch_persists_nothing() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let draft = |status: &str| KnowledgeCardDraft {
        card_type: "method".into(),
        status: status.into(),
        title: "事务".into(),
        content: "all or nothing".into(),
        tags: vec!["架构".into()],
        source_article_id: String::new(),
        source_review_id: String::new(),
        source_date: "2026-07-16".into(),
        source_excerpt: "evidence".into(),
        related_ids: vec![],
        projects: vec![],
    };

    assert!(db
        .knowledge()
        .save_many(vec![draft("draft"), draft("invalid")])
        .is_err());
    assert!(db.knowledge().list().expect("list cards").is_empty());
}

fn card_draft(status: &str) -> KnowledgeCardDraft {
    KnowledgeCardDraft {
        card_type: "fact".into(),
        status: status.into(),
        title: "间隔重复".into(),
        content: "到期卡复习与复用追踪。".into(),
        tags: vec!["复习".into()],
        source_article_id: String::new(),
        source_review_id: String::new(),
        source_date: "2026-07-16".into(),
        source_excerpt: "evidence".into(),
        related_ids: vec![],
        projects: vec![],
    }
}

#[test]
fn projects_survive_without_cards_and_batch_moves_keep_counts_consistent() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    let long_space_name = "abcdefghijklmnopqrst".repeat(4);
    let long_space = db
        .knowledge()
        .create_space(&long_space_name, "topic", "")
        .expect("create long space")
        .expect("long space should be created");
    assert_eq!(long_space.name, long_space_name);

    let empty = db
        .knowledge()
        .create_space("  FPGA-DIAG  ", "project", "")
        .expect("create project")
        .expect("project should be created");
    assert_eq!(empty.name, "FPGA-DIAG");
    assert_eq!(empty.count, 0);
    assert!(db
        .knowledge()
        .list_projects()
        .expect("list projects")
        .iter()
        .any(|project| project.name == "FPGA-DIAG" && project.count == 0));

    let mut first_draft = card_draft("draft");
    first_draft.title = "第一张卡".into();
    first_draft.projects = vec!["FPGA-DIAG".into()];
    let first = db.knowledge().save(first_draft).expect("save first card");

    let mut second_draft = card_draft("draft");
    second_draft.title = "第二张卡".into();
    second_draft.projects = vec!["FPGA-DIAG".into(), "旧项目".into()];
    let second = db.knowledge().save(second_draft).expect("save second card");

    db.knowledge()
        .batch_update(
            &[first.id.clone(), second.id.clone()],
            "set_projects",
            &["新项目".into()],
        )
        .expect("move cards");

    let projects = db.knowledge().list_projects().expect("list projects");
    assert_eq!(
        projects
            .iter()
            .find(|project| project.name == "新项目")
            .map(|project| project.count),
        Some(2)
    );
    assert_eq!(
        projects
            .iter()
            .find(|project| project.name == "FPGA-DIAG")
            .map(|project| project.count),
        Some(0)
    );

    let moved = db
        .knowledge()
        .find(&first.id)
        .expect("find moved card")
        .expect("moved card exists");
    assert_eq!(moved.projects, vec!["新项目"]);

    db.knowledge()
        .batch_update(&[first.id], "delete", &[])
        .expect("delete card");
    assert_eq!(
        db.knowledge()
            .list_projects()
            .expect("list projects")
            .iter()
            .find(|project| project.name == "新项目")
            .map(|project| project.count),
        Some(1)
    );
}

#[test]
fn spaces_can_be_renamed_archived_and_restored_without_losing_relations() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    db.knowledge()
        .create_space("C++", "topic", "语言与工程实践")
        .expect("create space")
        .expect("space exists");
    let article = db
        .articles()
        .save(ArticleDraft {
            date: "2026-07-20".into(),
            title: "C++ 学习记录".into(),
            content: "整理 RAII 与异常安全。".into(),
            mood: "专注".into(),
            tags: vec![],
            spaces: vec!["C++".into()],
        })
        .expect("save article");
    let mut draft = card_draft("confirmed");
    draft.projects = vec!["C++".into()];
    draft.source_article_id = article.id.clone();
    let card = db.knowledge().save(draft).expect("save card");

    let renamed = db
        .knowledge()
        .update_space("C++", "C++ 学习", "topic", "标准库、语言特性与工程实践")
        .expect("rename space")
        .expect("renamed space exists");
    assert_eq!(renamed.name, "C++ 学习");
    assert_eq!(renamed.description, "标准库、语言特性与工程实践");
    assert_eq!(
        db.knowledge()
            .find(&card.id)
            .expect("find card")
            .expect("card exists")
            .projects,
        vec!["C++ 学习"]
    );
    assert_eq!(
        db.articles()
            .find_by_id(&article.id)
            .expect("find article")
            .expect("article exists")
            .spaces,
        vec!["C++ 学习"]
    );

    db.knowledge()
        .archive_space("C++ 学习")
        .expect("archive space")
        .expect("active space exists");
    assert!(!db
        .knowledge()
        .list_projects()
        .expect("list active spaces")
        .iter()
        .any(|space| space.name == "C++ 学习"));
    assert_eq!(
        db.knowledge()
            .list_spaces(true)
            .expect("list all spaces")
            .iter()
            .find(|space| space.name == "C++ 学习")
            .map(|space| space.status.as_str()),
        Some("archived")
    );

    let restored = db
        .knowledge()
        .restore_space("C++ 学习")
        .expect("restore space")
        .expect("archived space exists");
    assert_eq!(restored.status, "active");
    assert!(db
        .knowledge()
        .list_projects()
        .expect("list restored spaces")
        .iter()
        .any(|space| space.name == "C++ 学习"));
}

#[test]
fn archived_space_can_be_deleted_without_deleting_its_content() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    db.knowledge()
        .create_space("待清理项目", "project", "一次性目标")
        .expect("create space")
        .expect("space exists");
    let article = db
        .articles()
        .save(ArticleDraft {
            date: "2026-07-21".into(),
            title: "项目记录".into(),
            content: "保留这条记录，但解除空间归属。".into(),
            mood: "专注".into(),
            tags: vec![],
            spaces: vec!["待清理项目".into()],
        })
        .expect("save article");
    let mut draft = card_draft("draft");
    draft.title = "保留的知识卡片".into();
    draft.projects = vec!["待清理项目".into()];
    let card = db.knowledge().save(draft).expect("save card");

    db.knowledge()
        .archive_space("待清理项目")
        .expect("archive space")
        .expect("archived space exists");
    assert!(db
        .knowledge()
        .delete_space_permanently("待清理项目")
        .expect("delete space"));

    assert!(db.knowledge().list_spaces(true).unwrap().is_empty());
    assert!(db.knowledge().find_space("待清理项目").unwrap().is_none());
    assert!(db.knowledge().find(&card.id).unwrap().is_some());
    assert!(db
        .knowledge()
        .find(&card.id)
        .unwrap()
        .unwrap()
        .projects
        .is_empty());
    assert!(db
        .articles()
        .find_by_id(&article.id)
        .unwrap()
        .unwrap()
        .spaces
        .is_empty());
}

#[test]
fn knowledge_summary_counts_active_statuses_and_excludes_trash() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    db.knowledge().save(card_draft("draft")).expect("draft");
    let confirmed = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("confirmed");
    db.knowledge()
        .save(card_draft("outdated"))
        .expect("outdated");
    db.knowledge()
        .batch_update(std::slice::from_ref(&confirmed.id), "delete", &[])
        .expect("delete card");

    let summary = db.knowledge().summary_for_project(None).expect("summary");
    assert_eq!(summary.total, 2);
    assert_eq!(summary.draft, 1);
    assert_eq!(summary.confirmed, 0);
    assert_eq!(summary.outdated, 1);
}

#[test]
fn batch_can_remove_tags_case_insensitively() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut draft = card_draft("draft");
    draft.tags = vec!["Rust".into(), "重点".into(), "保留".into()];
    let card = db.knowledge().save(draft).expect("save card");

    let updated = db
        .knowledge()
        .batch_update(
            std::slice::from_ref(&card.id),
            "remove_tags",
            &["#rust".into(), "重点".into()],
        )
        .expect("remove tags");
    assert_eq!(updated, 1);

    let restored = db
        .knowledge()
        .find(&card.id)
        .expect("find card")
        .expect("card exists");
    assert_eq!(restored.tags, vec!["保留"]);
}

#[test]
fn soft_deleted_cards_stay_recoverable_without_affecting_active_views() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut draft = card_draft("confirmed");
    draft.title = "可恢复卡片".into();
    draft.projects = vec!["回收测试".into()];
    let card = db.knowledge().save(draft).expect("save card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("grade card");

    assert_eq!(
        db.knowledge()
            .batch_update(std::slice::from_ref(&card.id), "delete", &[])
            .expect("move card to trash"),
        1
    );
    assert!(db.knowledge().list().expect("active cards").is_empty());
    assert!(db
        .knowledge()
        .find(&card.id)
        .expect("find active card")
        .is_none());
    assert!(db
        .knowledge()
        .due(20, "2026-07-16")
        .expect("due cards")
        .is_empty());
    assert_eq!(
        db.knowledge()
            .list_projects()
            .expect("project counts")
            .iter()
            .find(|project| project.name == "回收测试")
            .map(|project| project.count),
        Some(0)
    );

    let trashed = db.knowledge().list_trash().expect("trash cards");
    assert_eq!(trashed.len(), 1);
    assert_eq!(trashed[0].id, card.id);
    assert_eq!(trashed[0].projects, vec!["回收测试"]);
    assert_eq!(trashed[0].review_count, 1);

    assert_eq!(
        db.knowledge()
            .batch_update(std::slice::from_ref(&card.id), "restore", &[])
            .expect("restore card"),
        1
    );
    let restored = db
        .knowledge()
        .find(&card.id)
        .expect("find restored card")
        .expect("restored card exists");
    assert_eq!(restored.projects, vec!["回收测试"]);
    assert_eq!(restored.review_count, 1);
    assert_eq!(
        db.knowledge()
            .list_projects()
            .expect("project counts after restore")
            .iter()
            .find(|project| project.name == "回收测试")
            .map(|project| project.count),
        Some(1)
    );
    assert!(db.knowledge().list_trash().expect("empty trash").is_empty());
}

#[test]
fn soft_deleted_cards_keep_review_data_and_related_links_until_restore() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut target_draft = card_draft("confirmed");
    target_draft.title = "永久删除的卡片".into();
    let target = db.knowledge().save(target_draft).expect("save target");
    let mut keeper_draft = card_draft("confirmed");
    keeper_draft.title = "仍然保留的卡片".into();
    let keeper = db.knowledge().save(keeper_draft).expect("save keeper");

    let mut linked = card_draft("confirmed");
    linked.title = "带关联的卡片".into();
    linked.related_ids = vec![target.id.clone(), keeper.id.clone()];
    let linked = db.knowledge().save(linked).expect("save linked card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &target.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-24",
            today: "2026-07-21",
        })
        .expect("grade target");

    db.knowledge()
        .batch_update(std::slice::from_ref(&target.id), "delete", &[])
        .expect("move target to trash");
    assert!(db.knowledge().find(&target.id).unwrap().is_none());
    assert_eq!(db.knowledge().list_trash().unwrap().len(), 1);
    assert!(db
        .knowledge()
        .list_review_items(&target.id)
        .unwrap()
        .iter()
        .any(|item| item.review_count == 1));
    assert_eq!(db.knowledge().due(20, "2026-07-21").unwrap().len(), 2);

    let archive = db.portable_archive().export_json().expect("export backup");
    let archived_card = archive["knowledge_cards"]
        .as_array()
        .expect("knowledge cards in backup")
        .iter()
        .find(|card| card["id"].as_str() == Some(target.id.as_str()))
        .expect("trash card is included in backup");
    assert!(archived_card["deleted_at"]
        .as_str()
        .is_some_and(|deleted_at| !deleted_at.is_empty()));
    assert!(archive["review_items"]
        .as_array()
        .expect("review items in backup")
        .iter()
        .any(|item| item["knowledge_card_id"].as_str() == Some(target.id.as_str())));

    let mut restored_db = Database::new_in_memory().expect("restore target database");
    restored_db
        .portable_archive()
        .import_json(archive)
        .expect("restore backup");
    assert!(restored_db.knowledge().find(&target.id).unwrap().is_none());
    assert_eq!(restored_db.knowledge().list_trash().unwrap().len(), 1);
    assert!(restored_db
        .knowledge()
        .list_review_items(&target.id)
        .unwrap()
        .iter()
        .any(|item| item.review_count == 1));

    let linked = db.knowledge().find(&linked.id).unwrap().unwrap();
    assert_eq!(linked.related_ids, vec![keeper.id.clone()]);
    assert_eq!(
        linked.declared_related_ids,
        vec![target.id.clone(), keeper.id.clone()]
    );

    db.knowledge()
        .batch_update(std::slice::from_ref(&target.id), "restore", &[])
        .expect("restore card");
    assert!(db.knowledge().find(&target.id).unwrap().is_some());
    let linked = db.knowledge().find(&linked.id).unwrap().unwrap();
    assert_eq!(linked.related_ids, vec![target.id, keeper.id]);
}

#[test]
fn knowledge_query_page_supports_fts_fallback_filters_and_pagination() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut first_draft = card_draft("confirmed");
    first_draft.title = "中文路由刷新".into();
    first_draft.content = "缓存命中后仍然可以恢复页面状态，并且保留来源和项目关系。".into();
    first_draft.tags = vec!["搜索".into()];
    first_draft.projects = vec!["查询".into()];
    let first = db.knowledge().save(first_draft).expect("save first card");

    let mut second_draft = card_draft("draft");
    second_draft.title = "第二张卡".into();
    second_draft.content = "其他内容".into();
    second_draft.tags = vec![];
    second_draft.source_date.clear();
    second_draft.source_excerpt.clear();
    let second = db.knowledge().save(second_draft).expect("save second card");

    let mut deleted_draft = card_draft("confirmed");
    deleted_draft.title = "已删除的中文卡".into();
    let deleted = db
        .knowledge()
        .save(deleted_draft)
        .expect("save deleted card");
    db.knowledge()
        .batch_update(std::slice::from_ref(&deleted.id), "delete", &[])
        .expect("delete card");

    let (matches, total) = db
        .knowledge()
        .query_page(KnowledgePageQuery {
            query: "中文",
            card_type: None,
            status: None,
            usage: None,
            tag: None,
            project: None,
            quality: None,
            sort: "updated",
            page: 1,
            page_size: 24,
        })
        .expect("query Chinese text");
    assert_eq!(total, 1);
    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0].id, first.id);

    let (project_matches, project_total) = db
        .knowledge()
        .query_page(KnowledgePageQuery {
            query: "",
            card_type: None,
            status: None,
            usage: None,
            tag: None,
            project: Some("查询"),
            quality: None,
            sort: "updated",
            page: 1,
            page_size: 24,
        })
        .expect("query project");
    assert_eq!(project_total, 1);
    assert_eq!(project_matches[0].id, first.id);

    let (all_status_matches, all_status_total) = db
        .knowledge()
        .query_page(KnowledgePageQuery {
            query: "",
            card_type: None,
            status: Some("all"),
            usage: None,
            tag: None,
            project: None,
            quality: None,
            sort: "updated",
            page: 1,
            page_size: 24,
        })
        .expect("query all statuses");
    assert_eq!(all_status_total, 2);
    assert_eq!(all_status_matches.len(), 2);

    for (quality, expected_id) in [
        ("missing_source", &second.id),
        ("missing_project", &second.id),
        ("missing_tags", &second.id),
        ("short_content", &second.id),
    ] {
        let (quality_matches, quality_total) = db
            .knowledge()
            .query_page(KnowledgePageQuery {
                query: "",
                card_type: None,
                status: None,
                usage: None,
                tag: None,
                project: None,
                quality: Some(quality),
                sort: "updated",
                page: 1,
                page_size: 24,
            })
            .expect("query quality");
        assert_eq!(quality_total, 1, "quality filter {quality}");
        assert_eq!(
            quality_matches[0].id, *expected_id,
            "quality filter {quality}"
        );
    }

    let (first_page, total) = db
        .knowledge()
        .query_page(KnowledgePageQuery {
            query: "",
            card_type: None,
            status: None,
            usage: None,
            tag: None,
            project: None,
            quality: None,
            sort: "created",
            page: 1,
            page_size: 1,
        })
        .expect("first page");
    let (second_page, second_total) = db
        .knowledge()
        .query_page(KnowledgePageQuery {
            query: "",
            card_type: None,
            status: None,
            usage: None,
            tag: None,
            project: None,
            quality: None,
            sort: "created",
            page: 2,
            page_size: 1,
        })
        .expect("second page");
    assert_eq!(total, 2);
    assert_eq!(second_total, total);
    assert_eq!(first_page.len(), 1);
    assert_eq!(second_page.len(), 1);
    assert_ne!(first_page[0].id, second_page[0].id);

    let mut updated = card_draft("draft");
    updated.title = "FTS 触发器更新".into();
    updated.content = "索引应当同步更新".into();
    db.knowledge()
        .update(&second.id, updated)
        .expect("update second card");
    let (updated_matches, updated_total) = db
        .knowledge()
        .query_page(KnowledgePageQuery {
            query: "触发器",
            card_type: None,
            status: None,
            usage: None,
            tag: None,
            project: None,
            quality: None,
            sort: "updated",
            page: 1,
            page_size: 24,
        })
        .expect("query updated text");
    assert_eq!(updated_total, 1);
    assert_eq!(updated_matches[0].id, second.id);
}

#[test]
fn new_cards_created_after_migration_have_default_review_fields() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    let saved = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");

    assert_eq!(saved.review_state, "new");
    assert_eq!(saved.review_interval_days, 0.0);
    assert_eq!(saved.review_ease, 2.5);
    assert_eq!(saved.review_count, 0);
    assert_eq!(saved.last_reviewed_at, "");
    assert_eq!(saved.next_review_at, "");
    assert_eq!(saved.usage_count, 0);
    assert_eq!(saved.last_used_at, "");
}

#[test]
fn confirmed_card_enters_due_queue_with_default_fields() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save confirmed card");

    let due = db.knowledge().due(20, "2026-07-16").expect("due cards");
    assert_eq!(due.len(), 1);
    assert_eq!(due[0].knowledge_card_id, card.id);
    assert_eq!(due[0].next_review_at, "");
    assert_eq!(due[0].card_status, "confirmed");
}

#[test]
fn batch_confirmation_accepts_manual_excerpts_and_source_free_cards() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    let mut date_only = card_draft("draft");
    date_only.source_excerpt.clear();
    let date_only = db
        .knowledge()
        .save(date_only)
        .expect("save date-only source draft");
    assert!(matches!(
        db.knowledge()
            .batch_update(std::slice::from_ref(&date_only.id), "confirm", &[]),
        Err(rusqlite::Error::InvalidQuery)
    ));

    let mut excerpt_only = card_draft("draft");
    excerpt_only.source_date.clear();
    let excerpt_only = db
        .knowledge()
        .save(excerpt_only)
        .expect("save excerpt-only source draft");
    assert_eq!(
        db.knowledge()
            .batch_update(std::slice::from_ref(&excerpt_only.id), "confirm", &[])
            .expect("confirm manual excerpt card"),
        1
    );
    assert_eq!(
        db.knowledge()
            .find(&excerpt_only.id)
            .unwrap()
            .unwrap()
            .status,
        "confirmed"
    );

    let mut missing_source_for_confirm = card_draft("draft");
    missing_source_for_confirm.source_date.clear();
    missing_source_for_confirm.source_excerpt.clear();
    let missing_source_for_confirm = db
        .knowledge()
        .save(missing_source_for_confirm)
        .expect("save draft without source");
    assert_eq!(
        db.knowledge()
            .batch_update(
                std::slice::from_ref(&missing_source_for_confirm.id),
                "confirm",
                &[]
            )
            .expect("confirm source-free card"),
        1
    );
    assert_eq!(
        db.knowledge()
            .find(&missing_source_for_confirm.id)
            .unwrap()
            .unwrap()
            .status,
        "confirmed"
    );

    let mut missing_source_for_set_status = card_draft("draft");
    missing_source_for_set_status.source_date.clear();
    missing_source_for_set_status.source_excerpt.clear();
    let missing_source_for_set_status = db
        .knowledge()
        .save(missing_source_for_set_status)
        .expect("save second draft without source");
    assert_eq!(
        db.knowledge()
            .batch_update(
                std::slice::from_ref(&missing_source_for_set_status.id),
                "set_status",
                &["confirmed".into()]
            )
            .expect("set source-free card status"),
        1
    );
    assert_eq!(
        db.knowledge()
            .find(&missing_source_for_set_status.id)
            .unwrap()
            .unwrap()
            .status,
        "confirmed"
    );

    let mut confirm_draft = card_draft("draft");
    confirm_draft.title = "批量确认创建复习题".into();
    let confirm_draft = db
        .knowledge()
        .save(confirm_draft)
        .expect("save confirm draft");
    assert_eq!(
        db.knowledge()
            .batch_update(std::slice::from_ref(&confirm_draft.id), "confirm", &[])
            .expect("batch confirm"),
        1
    );
    assert_eq!(
        db.knowledge()
            .list_review_items(&confirm_draft.id)
            .unwrap()
            .len(),
        1
    );

    let mut set_status_draft = card_draft("draft");
    set_status_draft.title = "批量状态创建复习题".into();
    let set_status_draft = db
        .knowledge()
        .save(set_status_draft)
        .expect("save status draft");
    assert_eq!(
        db.knowledge()
            .batch_update(
                std::slice::from_ref(&set_status_draft.id),
                "set_status",
                &["confirmed".into()]
            )
            .expect("batch set confirmed"),
        1
    );
    assert_eq!(
        db.knowledge()
            .list_review_items(&set_status_draft.id)
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn review_items_are_atomic_questions_and_track_content_versions() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save confirmed card");

    let original_items = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("list default review item");
    assert_eq!(original_items.len(), 1);
    assert_eq!(original_items[0].prompt, card.title);
    assert_eq!(original_items[0].answer, card.content);
    assert_eq!(original_items[0].source_version, 1);
    assert_eq!(original_items[0].status, "active");

    let second = db
        .knowledge()
        .create_review_item(
            &card.id,
            ReviewItemDraft {
                item_type: "code".into(),
                status: "active".into(),
                prompt: "如何保证资源在异常路径也能释放？".into(),
                answer: "用 RAII，让对象生命周期绑定资源生命周期。".into(),
                hint: "看构造与析构".into(),
            },
        )
        .expect("create second review item")
        .expect("second item exists");
    assert_eq!(db.knowledge().list_review_items(&card.id).unwrap().len(), 2);

    let due = db.knowledge().due(20, "2026-07-16").expect("due items");
    assert_eq!(due.len(), 2);
    assert!(due
        .iter()
        .any(|item| item.id == second.id && item.prompt.contains("异常路径")));
    // ReviewCard 的领域类型没有正文 content 字段，防止复习接口重新退化成长文卡片。
    assert!(due.iter().all(|item| !item.answer.is_empty()));

    let mut changed = card_draft("confirmed");
    changed.title = "RAII 的核心价值".into();
    changed.content = "更新后的正文：资源获取与对象生命周期绑定。".into();
    db.knowledge()
        .update(&card.id, changed)
        .expect("update knowledge content")
        .expect("card exists");

    let stale_items = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("list stale review items");
    assert_eq!(stale_items.len(), 2);
    assert!(stale_items.iter().all(|item| item.status == "stale"));
    assert!(db.knowledge().due(20, "2026-07-16").unwrap().is_empty());

    let repaired = db
        .knowledge()
        .update_review_item(
            &second.id,
            ReviewItemDraft {
                item_type: "code".into(),
                status: "active".into(),
                prompt: "如何保证资源在异常路径也能释放？".into(),
                answer: "用 RAII，让对象生命周期绑定资源生命周期。".into(),
                hint: "看构造与析构".into(),
            },
        )
        .expect("repair stale item")
        .expect("item exists");
    assert_eq!(repaired.status, "active");
    assert_eq!(repaired.source_version, 2);
    assert_eq!(db.knowledge().due(20, "2026-07-16").unwrap().len(), 1);

    assert!(db
        .knowledge()
        .archive_review_item(&second.id)
        .expect("archive item"));
    let remaining_items = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("list remaining item");
    assert_eq!(remaining_items.len(), 1);
    assert_eq!(remaining_items[0].status, "stale");
    assert!(db.knowledge().due(20, "2026-07-16").unwrap().is_empty());
}

#[test]
fn editing_an_active_review_item_does_not_keep_the_old_schedule() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save confirmed card");
    let item = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("list review item")
        .into_iter()
        .next()
        .expect("default review item");

    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &item.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("grade review item");

    let edited = db
        .knowledge()
        .update_review_item(
            &item.id,
            ReviewItemDraft {
                item_type: "basic".into(),
                status: "active".into(),
                prompt: "修改后的问题".into(),
                answer: "修改后的答案".into(),
                hint: "新的提示".into(),
            },
        )
        .expect("edit review item")
        .expect("review item exists");
    assert_eq!(edited.status, "stale");
    assert_eq!(edited.review_count, 0);
    assert_eq!(edited.review_state, "new");
    assert_eq!(edited.next_review_at, "");
    assert!(db.knowledge().due(20, "2026-07-16").unwrap().is_empty());

    let restored = db
        .knowledge()
        .update_review_item(
            &item.id,
            ReviewItemDraft {
                item_type: "basic".into(),
                status: "active".into(),
                prompt: edited.prompt,
                answer: edited.answer,
                hint: edited.hint,
            },
        )
        .expect("restore reviewed item")
        .expect("review item exists");
    assert_eq!(restored.status, "active");
    assert_eq!(restored.review_count, 0);
    assert_eq!(db.knowledge().due(20, "2026-07-16").unwrap().len(), 1);
}

#[test]
fn unconfirmed_cards_suspend_active_review_items_without_reactivating_them() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save confirmed card");
    let item = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("list review item")
        .into_iter()
        .next()
        .expect("default review item");

    let mut draft = card_draft("draft");
    draft.title = "待整理的知识".into();
    db.knowledge()
        .update(&card.id, draft)
        .expect("move card back to draft")
        .expect("card exists");
    let suspended = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("list suspended item")
        .into_iter()
        .find(|candidate| candidate.id == item.id)
        .expect("item exists");
    assert_eq!(suspended.status, "suspended");
    assert!(db.knowledge().due(20, "2026-07-16").unwrap().is_empty());

    let mut confirmed = card_draft("confirmed");
    confirmed.title = "待整理的知识".into();
    db.knowledge()
        .update(&card.id, confirmed)
        .expect("confirm card again")
        .expect("card exists");
    assert_eq!(
        db.knowledge()
            .list_review_items(&card.id)
            .unwrap()
            .into_iter()
            .find(|candidate| candidate.id == item.id)
            .unwrap()
            .status,
        "suspended",
        "re-confirming a card should not silently opt the review item back in"
    );

    let second = db
        .knowledge()
        .save({
            let mut draft = card_draft("confirmed");
            draft.title = "批量状态传播".into();
            draft
        })
        .expect("save second confirmed card");
    db.knowledge()
        .batch_update(
            std::slice::from_ref(&second.id),
            "set_status",
            &["draft".into()],
        )
        .expect("batch move card to draft");
    assert_eq!(
        db.knowledge()
            .list_review_items(&second.id)
            .unwrap()
            .into_iter()
            .next()
            .unwrap()
            .status,
        "suspended"
    );
}

#[test]
fn portable_archive_preserves_spaces_and_multiple_review_items() {
    let mut source = Database::new_in_memory().expect("source database");
    source
        .knowledge()
        .create_space("C++", "topic", "长期学习领域")
        .expect("create topic")
        .expect("topic exists");
    let article = source
        .articles()
        .save(ArticleDraft {
            date: "2026-07-18".into(),
            title: "空间归档".into(),
            content: "记录与知识条目共享空间目录。".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec!["C++".into()],
        })
        .expect("save article");
    let mut card = card_draft("confirmed");
    card.title = "RAII".into();
    card.source_article_id = article.id.clone();
    card.projects = vec!["C++".into()];
    let card = source.knowledge().save(card).expect("save card");
    source
        .knowledge()
        .create_review_item(
            &card.id,
            ReviewItemDraft {
                item_type: "compare".into(),
                status: "active".into(),
                prompt: "RAII 与手动释放的差异是什么？".into(),
                answer: "前者由生命周期自动管理，后者依赖调用者遵守约定。".into(),
                hint: "比较异常路径".into(),
            },
        )
        .expect("create review item")
        .expect("review item exists");

    let archive = source
        .portable_archive()
        .export_json()
        .expect("export archive");
    assert_eq!(archive["version"], json!(4));
    assert_eq!(archive["articles"][0]["spaces"], json!(["C++"]));
    assert_eq!(archive["review_items"].as_array().unwrap().len(), 2);

    let mut target = Database::new_in_memory().expect("target database");
    target
        .portable_archive()
        .import_json(archive)
        .expect("import archive");
    let restored_article = target
        .articles()
        .find_by_id(&article.id)
        .expect("find article")
        .expect("article exists");
    assert_eq!(restored_article.spaces, vec!["C++"]);
    let restored_items = target
        .knowledge()
        .list_review_items(&card.id)
        .expect("list restored review items");
    assert_eq!(restored_items.len(), 2);
    assert!(restored_items
        .iter()
        .any(|item| item.prompt.contains("手动释放")));
}

#[test]
fn portable_archive_import_preserves_article_ids_when_dates_collide() {
    let mut source = Database::new_in_memory().expect("source database");
    let source_article = source
        .articles()
        .save(ArticleDraft {
            date: "2026-07-20".into(),
            title: "来源记录".into(),
            content: "归档里的内容".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("save source article");
    let mut source_card = card_draft("draft");
    source_card.title = "归档来源卡".into();
    source_card.source_article_id = source_article.id.clone();
    let source_card = source
        .knowledge()
        .save(source_card)
        .expect("save source card");
    let archive = source
        .portable_archive()
        .export_json()
        .expect("export archive");

    let mut target = Database::new_in_memory().expect("target database");
    let target_article = target
        .articles()
        .save(ArticleDraft {
            date: "2026-07-20".into(),
            title: "目标记录".into(),
            content: "将被归档覆盖".into(),
            mood: "".into(),
            tags: vec![],
            spaces: vec![],
        })
        .expect("save target article");
    let mut local_card = card_draft("draft");
    local_card.title = "本地来源卡".into();
    local_card.source_article_id = target_article.id.clone();
    let local_card = target
        .knowledge()
        .save(local_card)
        .expect("save local card");

    target
        .portable_archive()
        .import_json(archive)
        .expect("import archive");

    let restored_article = target
        .articles()
        .find_by_date("2026-07-20")
        .expect("find collided article")
        .expect("article exists");
    assert_eq!(restored_article.id, target_article.id);
    assert_eq!(restored_article.title, "来源记录");
    assert_eq!(
        target
            .knowledge()
            .find(&source_card.id)
            .expect("find imported card")
            .expect("imported card exists")
            .source_article_id,
        target_article.id
    );
    assert_eq!(
        target
            .knowledge()
            .find(&local_card.id)
            .expect("find local card")
            .expect("local card exists")
            .source_article_id,
        target_article.id
    );
}

#[test]
fn draft_and_outdated_cards_never_due() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    db.knowledge()
        .save(card_draft("draft"))
        .expect("save draft card");
    db.knowledge()
        .save(card_draft("outdated"))
        .expect("save outdated card");

    assert!(db
        .knowledge()
        .due(20, "2026-07-16")
        .expect("due cards")
        .is_empty());
}

#[test]
fn grading_applies_interval_and_ease_updates() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");

    // good：首次复习 interval=3、ease 不变，next_review_at 为今天+3 天
    let graded = db
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("apply good grade")
        .expect("card exists");
    assert_eq!(graded.review_interval_days, 3.0);
    assert_eq!(graded.review_ease, 5.0);
    assert_eq!(graded.review_count, 1);
    assert_eq!(graded.last_reviewed_at, "2026-07-16");
    assert_eq!(graded.next_review_at, "2026-07-19");

    // 评分后不再到期；到期日当天重新进入队列
    assert!(db
        .knowledge()
        .due(20, "2026-07-16")
        .expect("due cards")
        .is_empty());
    assert_eq!(
        db.knowledge()
            .due(20, "2026-07-19")
            .expect("due cards")
            .len(),
        1
    );

    // again：next_review_at 回到今天、ease 下降、interval 归 0
    let again = db
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "again",
            stability: 0.0,
            difficulty: 5.0,
            interval_days: 0.0,
            next_review_at: "2026-07-16",
            today: "2026-07-19",
        })
        .expect("apply again grade")
        .expect("card exists");
    assert_eq!(again.review_interval_days, 0.0);
    assert_eq!(again.review_ease, 5.0);
    assert_eq!(again.review_count, 2);
    assert_eq!(again.next_review_at, "2026-07-16");
}

#[test]
fn status_change_away_from_confirmed_clears_next_review_at() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("apply grade");

    let mut draft = card_draft("draft");
    draft.title = "间隔重复".into();
    let updated = db
        .knowledge()
        .update(&card.id, draft)
        .expect("update card")
        .expect("card exists");
    assert_eq!(updated.status, "draft");
    assert_eq!(updated.next_review_at, "");
    assert!(db
        .knowledge()
        .due(20, "2026-07-19")
        .expect("due cards")
        .is_empty());

    // 重新确认不会自动重新启用复习题；需要用户明确恢复，避免状态切换意外改变学习计划。
    let confirmed = db
        .knowledge()
        .update(&card.id, card_draft("confirmed"))
        .expect("reconfirm card")
        .expect("card exists");
    assert_eq!(confirmed.next_review_at, "");
    let suspended_item = db
        .knowledge()
        .list_review_items(&card.id)
        .expect("review items")
        .into_iter()
        .next()
        .expect("default review item");
    assert_eq!(suspended_item.status, "suspended");
    assert!(db
        .knowledge()
        .due(20, "2026-07-19")
        .expect("due cards")
        .is_empty());

    let resumed = db
        .knowledge()
        .update_review_item(
            &suspended_item.id,
            ReviewItemDraft {
                item_type: suspended_item.item_type,
                status: "active".into(),
                prompt: suspended_item.prompt,
                answer: suspended_item.answer,
                hint: suspended_item.hint,
            },
        )
        .expect("resume review item")
        .expect("review item exists");
    assert_eq!(resumed.status, "active");
    assert_eq!(
        db.knowledge()
            .due(20, "2026-07-19")
            .expect("due cards")
            .len(),
        1
    );
}

#[test]
fn touch_increments_usage_count_and_sets_last_used_at() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");

    let touched = db
        .knowledge()
        .touch(&card.id, "2026-07-16")
        .expect("touch card")
        .expect("card exists");
    assert_eq!(touched.usage_count, 1);
    assert_eq!(touched.last_used_at, "2026-07-16");

    let touched_again = db
        .knowledge()
        .touch(&card.id, "2026-07-17")
        .expect("touch card again")
        .expect("card exists");
    assert_eq!(touched_again.usage_count, 2);
    assert_eq!(touched_again.last_used_at, "2026-07-17");

    assert!(db
        .knowledge()
        .touch("missing-card", "2026-07-17")
        .expect("touch missing card")
        .is_none());
}

#[test]
fn portable_archive_round_trip_preserves_review_and_usage_fields() {
    let mut source = Database::new_in_memory().expect("source database");
    let card = source
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    source
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("apply grade");
    source
        .knowledge()
        .touch(&card.id, "2026-07-16")
        .expect("touch card");

    let archive = source
        .portable_archive()
        .export_json()
        .expect("export archive");
    assert_eq!(archive["knowledge_cards"][0]["review_count"], json!(1));
    assert_eq!(archive["knowledge_cards"][0]["usage_count"], json!(1));

    let mut target = Database::new_in_memory().expect("target database");
    target
        .portable_archive()
        .import_json(archive)
        .expect("import archive");

    let restored = target
        .knowledge()
        .find(&card.id)
        .expect("find card")
        .expect("restored card");
    assert_eq!(restored.review_interval_days, 3.0);
    assert_eq!(restored.review_ease, 5.0);
    assert_eq!(restored.review_count, 1);
    assert_eq!(restored.last_reviewed_at, "2026-07-16");
    assert_eq!(restored.next_review_at, "2026-07-19");
    assert_eq!(restored.usage_count, 1);
    assert_eq!(restored.last_used_at, "2026-07-16");
}

#[test]
fn legacy_archive_without_review_fields_imports_with_defaults() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let archive = json!({
        "version": 2,
        "articles": [],
        "reviews": [],
        "knowledge_cards": [{
            "id": "legacy-card",
            "card_type": "fact",
            "status": "confirmed",
            "title": "旧卡",
            "content": "旧内容",
            "tags": [],
            "source_article_id": "",
            "source_review_id": "",
            "source_date": "2026-07-01",
            "source_excerpt": "片段",
            "created_at": "2026-07-01T09:00:00",
            "updated_at": "2026-07-01T09:00:00"
        }]
    });

    db.portable_archive()
        .import_json(archive)
        .expect("import legacy archive");

    let card = db
        .knowledge()
        .find("legacy-card")
        .expect("find card")
        .expect("imported card");
    assert_eq!(card.review_state, "new");
    assert_eq!(card.review_interval_days, 0.0);
    assert_eq!(card.review_ease, 2.5);
    assert_eq!(card.review_count, 0);
    assert_eq!(card.next_review_at, "");
    assert_eq!(card.usage_count, 0);
    assert_eq!(card.last_used_at, "");
}

#[test]
fn grading_a_non_confirmed_card_does_not_apply_progress() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("draft"))
        .expect("save draft card");

    let graded = db
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("apply grade on draft");
    assert!(
        graded.is_none(),
        "draft cards must not accept review grades"
    );

    let unchanged = db
        .knowledge()
        .find(&card.id)
        .expect("find card")
        .expect("card exists");
    assert_eq!(unchanged.review_count, 0);
    assert_eq!(unchanged.next_review_at, "");
}

#[test]
fn importing_an_archive_over_an_existing_card_keeps_local_review_progress() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("apply grade");
    db.knowledge()
        .touch(&card.id, "2026-07-16")
        .expect("touch card");

    // 旧版档案（无复习字段）覆盖导入同一张卡
    let legacy_archive = json!({
        "version": 2,
        "articles": [],
        "reviews": [],
        "knowledge_cards": [{
            "id": card.id,
            "card_type": "fact",
            "status": "confirmed",
            "title": "标题被覆盖",
            "content": "内容被覆盖",
            "tags": [],
            "source_article_id": "",
            "source_review_id": "",
            "source_date": "2026-07-01",
            "source_excerpt": "片段",
            "created_at": "2026-07-01T09:00:00",
            "updated_at": "2026-07-02T09:00:00"
        }]
    });
    db.portable_archive()
        .import_json(legacy_archive)
        .expect("import legacy archive");

    let restored = db
        .knowledge()
        .find(&card.id)
        .expect("find card")
        .expect("card exists");
    assert_eq!(restored.title, "标题被覆盖");
    // 复习与使用进度保留本地积累值
    assert_eq!(restored.review_interval_days, 3.0);
    assert_eq!(restored.review_count, 1);
    assert_eq!(restored.next_review_at, "2026-07-19");
    assert_eq!(restored.usage_count, 1);
    assert_eq!(restored.last_used_at, "2026-07-16");
}

#[test]
fn grading_writes_review_history_log_and_advances_state() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");

    // 首次评分：state new → learning，review_log 落一条（经 stats 间接验证）
    let graded = db
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("apply grade")
        .expect("card exists");
    assert_eq!(graded.review_state, "learning");

    let stats = db
        .knowledge()
        .review_stats("2026-07-16")
        .expect("review stats");
    assert_eq!(stats.total_reviews, 1);

    // 长间隔 + 高 ease → mature
    let mature = db
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "easy",
            stability: 30.0,
            difficulty: 5.0,
            interval_days: 30.0,
            next_review_at: "2026-08-15",
            today: "2026-07-16",
        })
        .expect("apply grade")
        .expect("card exists");
    assert_eq!(mature.review_state, "mature");
    assert_eq!(mature.review_count, 2);

    // again 打回 learning
    let back = db
        .knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "again",
            stability: 0.0,
            difficulty: 5.0,
            interval_days: 0.0,
            next_review_at: "2026-07-16",
            today: "2026-07-16",
        })
        .expect("apply grade")
        .expect("card exists");
    assert_eq!(back.review_state, "learning");
}

#[test]
fn review_stats_report_totals_streak_and_daily_series() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    let second = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save second card");

    // 07-14 复习 2 次（两张卡），07-15 复习 1 次，07-16（today）复习 1 次
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &first.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-17",
            today: "2026-07-14",
        })
        .expect("grade");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &second.id,
            grade: "hard",
            stability: 1.0,
            difficulty: 5.0,
            interval_days: 1.0,
            next_review_at: "2026-07-15",
            today: "2026-07-14",
        })
        .expect("grade");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &first.id,
            grade: "good",
            stability: 8.0,
            difficulty: 5.0,
            interval_days: 8.0,
            next_review_at: "2026-07-22",
            today: "2026-07-15",
        })
        .expect("grade");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &first.id,
            grade: "good",
            stability: 20.0,
            difficulty: 5.0,
            interval_days: 20.0,
            next_review_at: "2026-08-05",
            today: "2026-07-16",
        })
        .expect("grade");

    let stats = db
        .knowledge()
        .review_stats("2026-07-16")
        .expect("review stats");
    assert_eq!(stats.total_reviews, 4);
    assert_eq!(stats.streak_days, 3); // 07-14 → 07-16 连续三天
    assert_eq!(stats.reviewed_today, 1);
    assert_eq!(stats.due, 1); // first 卡 next=2026-08-05 未到期，second 卡 next=07-15 已到期
    assert_eq!(stats.total_confirmed, 2);
    assert_eq!(stats.mature, 0);
    assert_eq!(stats.daily.len(), 30);
    let by_date = |date: &str| {
        stats
            .daily
            .iter()
            .find(|d| d.date == date)
            .map(|d| d.count)
            .unwrap_or(-1)
    };
    assert_eq!(by_date("2026-07-14"), 2);
    assert_eq!(by_date("2026-07-15"), 1);
    assert_eq!(by_date("2026-07-16"), 1);
    assert_eq!(by_date("2026-07-13"), 0);
}

#[test]
fn review_stats_streak_starts_from_yesterday_when_today_has_no_review() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-15",
        })
        .expect("grade yesterday");

    let stats = db
        .knowledge()
        .review_stats("2026-07-16")
        .expect("review stats");
    assert_eq!(stats.streak_days, 1, "今天未复习则从昨天起算");
    assert_eq!(stats.reviewed_today, 0);
}

#[test]
fn due_queue_limits_new_cards_to_daily_cap() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    // 25 张未评分确认卡 + 1 张到期卡
    for index in 0..25 {
        let mut draft = card_draft("confirmed");
        draft.title = format!("新卡 {index}");
        db.knowledge().save(draft).expect("save new card");
    }
    let mut due_card = card_draft("confirmed");
    due_card.title = "到期卡".into();
    let due_card = db.knowledge().save(due_card).expect("save due card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &due_card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-01",
            today: "2026-07-01",
        })
        .expect("grade due card");

    let due = db.knowledge().due(100, "2026-07-16").expect("due cards");
    // 新卡最多 20 张 + 到期卡 1 张
    assert_eq!(due.len(), 21);
    assert_eq!(
        due.iter().filter(|c| c.next_review_at.is_empty()).count(),
        20
    );
    assert!(due.iter().any(|c| c.knowledge_card_id == due_card.id));
}

#[test]
fn review_stats_reports_new_card_cap_and_upcoming_days() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    // 明天到期
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-17",
            today: "2026-07-14",
        })
        .expect("grade");

    let stats = db.knowledge().review_stats("2026-07-16").expect("stats");
    assert_eq!(stats.new_cards, 0, "没有未评分新卡");
    assert_eq!(stats.upcoming.len(), 7);
    let tomorrow = stats
        .upcoming
        .iter()
        .find(|d| d.date == "2026-07-17")
        .unwrap();
    assert_eq!(tomorrow.count, 1);
}

#[test]
fn review_stats_snapshot_matches_legacy_stats_and_heatmap_endpoints() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("grade card");

    let expected_stats = db
        .knowledge()
        .review_stats("2026-07-16")
        .expect("legacy review stats");
    let expected_heatmap = db
        .knowledge()
        .review_heatmap(7, "2026-07-16")
        .expect("legacy heatmap");
    let snapshot = db
        .knowledge()
        .review_stats_snapshot("2026-07-16", 7)
        .expect("combined review snapshot");
    assert_eq!(snapshot.stats, expected_stats);
    assert_eq!(snapshot.heatmap, expected_heatmap);
}

#[test]
fn review_history_and_heatmap_track_per_day_counts() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let card = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save card");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "good",
            stability: 3.0,
            difficulty: 5.0,
            interval_days: 3.0,
            next_review_at: "2026-07-19",
            today: "2026-07-16",
        })
        .expect("grade");
    db.knowledge()
        .apply_grade(GradeUpdate {
            id: &card.id,
            grade: "again",
            stability: 0.0,
            difficulty: 5.0,
            interval_days: 0.0,
            next_review_at: "2026-07-16",
            today: "2026-07-16",
        })
        .expect("grade again");

    let history = db.knowledge().review_history(&card.id).expect("history");
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].grade, "good");
    assert_eq!(history[1].grade, "again");
    assert_eq!(history[0].reviewed_at, "2026-07-16");
    assert_eq!(history[0].prompt_snapshot, card.title);
    assert_eq!(history[0].answer_snapshot, card.content);
    assert_eq!(history[0].review_item_source_version, 1);

    let heatmap = db
        .knowledge()
        .review_heatmap(7, "2026-07-16")
        .expect("heatmap");
    assert_eq!(heatmap.len(), 7);
    let today = heatmap.iter().find(|d| d.date == "2026-07-16").unwrap();
    assert_eq!(today.count, 2, "同一天评两次记 2 次");
}

#[test]
fn related_ids_are_persisted_and_round_trip() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db
        .knowledge()
        .save(card_draft("confirmed"))
        .expect("save first");
    let mut second = card_draft("confirmed");
    second.title = "关联卡".into();
    let second = db.knowledge().save(second).expect("save second");

    let mut update = card_draft("confirmed");
    update.title = "第一张".into();
    update.related_ids = vec![second.id.clone()];
    let updated = db
        .knowledge()
        .update(&first.id, update)
        .expect("update with related")
        .expect("card exists");
    assert_eq!(updated.related_ids, vec![second.id.clone()]);

    let archive = db.portable_archive().export_json().expect("export");
    let mut target = Database::new_in_memory().expect("target db");
    target
        .portable_archive()
        .import_json(archive)
        .expect("import");
    let restored = target
        .knowledge()
        .find(&first.id)
        .expect("find")
        .expect("exists");
    assert_eq!(restored.related_ids, vec![second.id]);
}

#[test]
fn knowledge_card_limits_and_related_ids_are_normalized_at_persistence_boundary() {
    let mut db = Database::new_in_memory().expect("in-memory database");

    let mut oversized_title = card_draft("draft");
    oversized_title.title = "标题".repeat(81);
    assert!(db.knowledge().save(oversized_title).is_err());

    let mut oversized_content = card_draft("draft");
    oversized_content.content = "正文".repeat(10_001);
    assert!(db.knowledge().save(oversized_content).is_err());

    let first = db.knowledge().save(card_draft("draft")).expect("save card");
    let second = db
        .knowledge()
        .save({
            let mut draft = card_draft("draft");
            draft.title = "被关联的卡".into();
            draft
        })
        .expect("save related card");

    let mut update = card_draft("draft");
    update.related_ids = vec![
        format!("  {} ", second.id),
        second.id.clone(),
        first.id.clone(),
        "x".repeat(129),
    ];
    let updated = db
        .knowledge()
        .update(&first.id, update)
        .expect("update related ids")
        .expect("card exists");
    assert_eq!(updated.declared_related_ids, vec![second.id]);
}

#[test]
fn daily_new_card_quota_accrues_across_refreshes() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    // 30 张未评分新卡
    let mut ids = Vec::new();
    for index in 0..30 {
        let mut draft = card_draft("confirmed");
        draft.title = format!("堆积卡 {index}");
        ids.push(db.knowledge().save(draft).expect("save new card").id);
    }
    // 今天学 15 张（good 后 next_review_at 非空，退出新卡队列）
    for id in ids.iter().take(15) {
        db.knowledge()
            .apply_grade(GradeUpdate {
                id,
                grade: "good",
                stability: 3.0,
                difficulty: 5.0,
                interval_days: 3.0,
                next_review_at: "2026-07-19",
                today: "2026-07-16",
            })
            .expect("grade new card");
    }
    // 今天已学 15 张，剩余额度 5 → due 最多再进 5 张新卡
    let due = db.knowledge().due(100, "2026-07-16").expect("due cards");
    let new_in_due = due.iter().filter(|c| c.next_review_at.is_empty()).count();
    assert_eq!(
        new_in_due, 5,
        "每天最多累计 20 张新卡，已学 15 张只剩 5 张额度"
    );
    // 再次刷新也不会突破额度
    let due_again = db.knowledge().due(100, "2026-07-16").expect("due again");
    assert_eq!(
        due_again
            .iter()
            .filter(|c| c.next_review_at.is_empty())
            .count(),
        5
    );
    // 次日额度恢复
    let next_day = db.knowledge().due(100, "2026-07-17").expect("due next day");
    let new_next_day = next_day
        .iter()
        .filter(|c| c.next_review_at.is_empty())
        .count();
    assert_eq!(new_next_day, 15, "次日已学归零，剩余 15 张新卡可学");
    // stats.due 与可复习数一致：明天 15 张新卡 + 今天 good 的 15 张未到期
    let stats = db.knowledge().stats("2026-07-16").expect("stats");
    assert_eq!(stats.due, 5);
}

#[test]
fn related_ids_are_resolved_bidirectionally_on_read() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut a = card_draft("confirmed");
    a.title = "卡A".into();
    let a = db.knowledge().save(a).expect("save A");
    let mut b = card_draft("confirmed");
    b.title = "卡B".into();
    let b = db.knowledge().save(b).expect("save B");

    // A 声明关联 B（只存单向）
    let mut update = card_draft("confirmed");
    update.title = "卡A".into();
    update.related_ids = vec![b.id.clone()];
    db.knowledge().update(&a.id, update).expect("update A");

    // B 读取时反向合成出 A
    let b_view = db.knowledge().find(&b.id).expect("find B").expect("exists");
    assert_eq!(b_view.related_ids, vec![a.id.clone()], "B 应反向显示 A");
    // A 仍显示 B
    let a_view = db.knowledge().find(&a.id).expect("find A").expect("exists");
    assert_eq!(a_view.related_ids, vec![b.id.clone()]);
    // list 同样双向
    let all = db.knowledge().list().expect("list");
    let b_in_list = all.iter().find(|c| c.id == b.id).unwrap();
    assert!(b_in_list.related_ids.contains(&a.id));
}

#[test]
fn declared_related_ids_precede_reverse_links_in_stable_order() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut target_draft = card_draft("confirmed");
    target_draft.title = "目标".into();
    let target = db.knowledge().save(target_draft).expect("save target");
    let mut direct_draft = card_draft("confirmed");
    direct_draft.title = "声明关联".into();
    let direct = db
        .knowledge()
        .save(direct_draft)
        .expect("save direct target");
    let mut first_draft = card_draft("confirmed");
    first_draft.title = "反向一".into();
    let first = db.knowledge().save(first_draft).expect("save first source");
    let mut second_draft = card_draft("confirmed");
    second_draft.title = "反向二".into();
    let second = db
        .knowledge()
        .save(second_draft)
        .expect("save second source");

    let mut target_update = card_draft("confirmed");
    target_update.title = "目标".into();
    target_update.related_ids = vec![direct.id.clone()];
    db.knowledge()
        .update(&target.id, target_update)
        .expect("declare forward relation");
    for source in [&first, &second] {
        let mut update = card_draft("confirmed");
        update.title = source.title.clone();
        update.related_ids = vec![target.id.clone()];
        db.knowledge()
            .update(&source.id, update)
            .expect("declare reverse relation");
    }

    let target_view = db
        .knowledge()
        .find(&target.id)
        .expect("read target")
        .expect("target exists");
    assert_eq!(target_view.declared_related_ids, vec![direct.id.clone()]);
    assert_eq!(
        target_view.related_ids,
        vec![direct.id, first.id, second.id]
    );
}

#[test]
fn deleting_a_card_hides_related_ids_until_the_card_is_restored() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let mut a = card_draft("confirmed");
    a.title = "卡A".into();
    let a = db.knowledge().save(a).expect("save A");
    let mut b = card_draft("confirmed");
    b.title = "卡B".into();
    let b = db.knowledge().save(b).expect("save B");

    let mut update = card_draft("confirmed");
    update.title = "卡A".into();
    update.related_ids = vec![b.id.clone()];
    db.knowledge().update(&a.id, update).expect("update A");

    assert!(db.knowledge().delete(&b.id).expect("delete B"));
    let a_view = db.knowledge().find(&a.id).expect("find A").expect("exists");
    assert!(
        !a_view.related_ids.contains(&b.id),
        "删除 B 后普通视图不展示指向回收站的关系"
    );
    assert_eq!(db.knowledge().list_trash().expect("trash").len(), 1);
    db.knowledge()
        .batch_update(std::slice::from_ref(&b.id), "restore", &[])
        .expect("restore B");
    let restored_a = db.knowledge().find(&a.id).expect("find A").expect("exists");
    assert!(
        restored_a.related_ids.contains(&b.id),
        "恢复 B 后原有关联应自动回来"
    );
}

#[test]
fn wallpaper_snapshot_starts_with_plain_defaults_and_an_ordinary_sample_asset() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let snapshot = db.wallpapers().snapshot().expect("load wallpaper snapshot");

    assert_eq!(snapshot.revision, 0);
    assert_eq!(snapshot.storage_quota_bytes, 256 * 1024 * 1024);
    assert_eq!(
        snapshot.preferences["stats"].value.wallpaper_ids,
        Vec::<String>::new()
    );
    assert_eq!(
        snapshot.preferences["stats"].surfaces["stats.monthlyOverview"].wallpaper_ids,
        Vec::<String>::new()
    );
    assert_eq!(snapshot.assets.len(), 13);
    assert!(snapshot
        .assets
        .iter()
        .all(|asset| !asset.cache_version.is_empty()));
    let night = snapshot
        .assets
        .iter()
        .find(|asset| asset.id == "anime-night")
        .expect("sample asset");
    assert_eq!(night.name, "二次元夜樱");
    assert!(!night.is_built_in);
    assert_eq!(
        snapshot
            .assets
            .iter()
            .filter(|asset| asset.is_built_in)
            .count(),
        12
    );
    assert_eq!(snapshot.presets.len(), 0);
}

#[test]
fn wallpaper_target_updates_are_versioned_and_do_not_accept_stale_devices() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let first = db.wallpapers().snapshot().expect("initial snapshot");
    let explicit_choice = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 55,
        cycle_daily: false,
    };

    assert!(db
        .wallpapers()
        .update_target("stats.monthlyOverview", &explicit_choice, first.revision,)
        .expect("save target"));
    let changed = db.wallpapers().snapshot().expect("read updated snapshot");
    assert_eq!(changed.revision, first.revision + 1);
    assert_eq!(
        changed.preferences["stats"].surfaces["stats.monthlyOverview"].wallpaper_ids,
        vec!["anime-night"]
    );

    let stale_choice = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: Vec::new(),
        overlay: 64,
        cycle_daily: false,
    };
    assert!(!db
        .wallpapers()
        .update_target("stats.monthlyOverview", &stale_choice, first.revision,)
        .expect("reject stale target update"));
    let after_conflict = db.wallpapers().snapshot().expect("read conflict result");
    assert_eq!(after_conflict.revision, changed.revision);
    assert_eq!(
        after_conflict.preferences["stats"].surfaces["stats.monthlyOverview"].wallpaper_ids,
        vec!["anime-night"]
    );
}

#[test]
fn deleting_wallpaper_asset_removes_every_active_reference_and_asset_bytes() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("initial snapshot");
    let selected = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 55,
        cycle_daily: false,
    };
    assert!(db
        .wallpapers()
        .update_target("stats.monthlyOverview", &selected, before.revision)
        .expect("assign sample to one region"));
    let assigned = db.wallpapers().snapshot().expect("read assigned image");
    let _saved = db
        .wallpapers()
        .save_preset("保留方案快照", None, assigned.revision)
        .expect("save referencing scheme")
        .expect("revision is current");
    let saved = db.wallpapers().snapshot().expect("read saved scheme");

    assert!(db
        .wallpapers()
        .delete_asset("anime-night", saved.revision)
        .expect("delete ordinary sample image"));
    let deleted = db
        .wallpapers()
        .snapshot()
        .expect("read deleted image state");
    assert_eq!(
        deleted.assets.len(),
        12,
        "only the deletable sample is removed"
    );
    assert!(deleted.assets.iter().all(|asset| asset.is_built_in));
    assert!(
        deleted.preferences["stats"].surfaces["stats.monthlyOverview"]
            .wallpaper_ids
            .is_empty()
    );
    assert_eq!(deleted.revision, saved.revision + 1);
    assert_eq!(deleted.presets.len(), 1);
    assert!(
        deleted.presets[0].preferences["stats"].surfaces["stats.monthlyOverview"]
            .wallpaper_ids
            .is_empty()
    );
}

#[test]
fn wallpaper_upload_stores_both_responsive_variants_and_counts_them_toward_quota() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("initial snapshot");
    let upload = crate::models::WallpaperAssetUpload {
        metadata: crate::models::WallpaperAssetMetadata {
            id: "wallpaper-test-pair".into(),
            cache_version: String::new(),
            name: "桌面与移动配套图".into(),
            created_at: 1,
            original_bytes: 14,
            optimized_bytes: 2,
            desktop_width: 2,
            desktop_height: 2,
            mobile_width: Some(3),
            mobile_height: Some(4),
            desktop_thumbnail_bytes: 1,
            mobile_thumbnail_bytes: Some(1),
            is_built_in: false,
            desktop_name: Some("desktop.webp".into()),
            mobile_name: Some("mobile.webp".into()),
        },
        desktop_mime: "image/webp".into(),
        desktop_blob: vec![1, 2],
        mobile_mime: Some("image/webp".into()),
        mobile_blob: Some(vec![3, 4, 5]),
        desktop_thumbnail_mime: "image/webp".into(),
        desktop_thumbnail_blob: vec![6],
        mobile_thumbnail_mime: Some("image/webp".into()),
        mobile_thumbnail_blob: Some(vec![7]),
    };
    assert!(db
        .wallpapers()
        .save_asset(upload, before.revision)
        .expect("store paired image variants"));

    let after = db.wallpapers().snapshot().expect("read uploaded asset");
    assert_eq!(after.revision, before.revision + 1);
    assert_eq!(after.storage_used_bytes, before.storage_used_bytes + 7);
    assert!(!after
        .assets
        .iter()
        .find(|asset| asset.id == "wallpaper-test-pair")
        .unwrap()
        .cache_version
        .is_empty());
    let desktop = db
        .wallpapers()
        .asset_variant(
            "wallpaper-test-pair",
            crate::models::WallpaperAssetVariant::Desktop,
        )
        .expect("read desktop variant")
        .expect("desktop variant exists");
    let mobile = db
        .wallpapers()
        .asset_variant(
            "wallpaper-test-pair",
            crate::models::WallpaperAssetVariant::Mobile,
        )
        .expect("read mobile variant")
        .expect("mobile variant exists");
    assert_eq!(desktop, ("image/webp".into(), vec![1, 2]));
    assert_eq!(mobile, ("image/webp".into(), vec![3, 4, 5]));
}

#[test]
fn wallpaper_batch_apply_touches_only_selected_targets_and_restore_clears_all_targets() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("initial snapshot");
    assert!(db
        .wallpapers()
        .apply_to_targets(
            &["stats.monthlyOverview".into(), "knowledge".into()],
            &["anime-night".into()],
            crate::models::WallpaperApplyMode::Append,
            before.revision,
        )
        .expect("apply to selected page and component"));
    let applied = db.wallpapers().snapshot().expect("read applied state");
    assert_eq!(
        applied.preferences["stats"].value.wallpaper_ids,
        Vec::<String>::new()
    );
    assert_eq!(
        applied.preferences["stats"].surfaces["stats.monthlyOverview"].wallpaper_ids,
        vec!["anime-night"]
    );
    assert_eq!(
        applied.preferences["knowledge"].value.wallpaper_ids,
        vec!["anime-night"]
    );
    assert!(applied.preferences["today"].value.wallpaper_ids.is_empty());

    assert!(db
        .wallpapers()
        .restore_default(applied.revision)
        .expect("restore project defaults"));
    let restored = db.wallpapers().snapshot().expect("read restored state");
    for preference in restored.preferences.values() {
        assert!(preference.value.wallpaper_ids.is_empty());
        assert!(preference
            .surfaces
            .values()
            .all(|value| value.wallpaper_ids.is_empty()));
    }
    assert_eq!(
        restored.assets.len(),
        13,
        "restoring defaults keeps user and built-in assets"
    );
    assert_eq!(restored.revision, applied.revision + 1);
}

#[test]
fn wallpaper_scheme_roundtrip_restores_current_assignments_without_changing_the_snapshot() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let initial = db.wallpapers().snapshot().expect("initial snapshot");
    let chosen = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 58,
        cycle_daily: false,
    };
    assert!(db
        .wallpapers()
        .update_target("stats.monthlyOverview", &chosen, initial.revision)
        .expect("assign sample"));
    let assigned = db.wallpapers().snapshot().expect("read assigned state");
    let preset = db
        .wallpapers()
        .save_preset("阅读氛围", None, assigned.revision)
        .expect("save wallpaper scheme")
        .expect("revision is current");

    let saved = db.wallpapers().snapshot().expect("read saved scheme");
    assert_eq!(saved.presets.len(), 1);
    assert_eq!(saved.presets[0].name, "阅读氛围");
    assert_eq!(saved.presets[0].preferences, saved.preferences);

    assert!(db
        .wallpapers()
        .restore_default(saved.revision)
        .expect("restore plain defaults"));
    let defaults = db.wallpapers().snapshot().expect("read defaults");
    assert!(
        defaults.preferences["stats"].surfaces["stats.monthlyOverview"]
            .wallpaper_ids
            .is_empty()
    );
    assert_eq!(defaults.presets.len(), 1);

    assert!(db
        .wallpapers()
        .apply_preset(&preset.id, defaults.revision)
        .expect("apply saved scheme"));
    let reapplied = db.wallpapers().snapshot().expect("read reapplied scheme");
    assert_eq!(
        reapplied.preferences["stats"].surfaces["stats.monthlyOverview"],
        chosen
    );
    assert_eq!(reapplied.presets.len(), 1);
}

#[test]
fn local_wallpaper_migration_applies_local_state_to_an_empty_server_once() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let initial = db.wallpapers().snapshot().expect("initial snapshot");
    let mut local = crate::models::default_wallpaper_preferences();
    let monthly = local
        .get_mut("stats")
        .unwrap()
        .surfaces
        .get_mut("stats.monthlyOverview")
        .unwrap();
    monthly.wallpaper_ids = vec!["anime-night".into()];
    monthly.overlay = 57;

    assert!(db
        .wallpapers()
        .merge_local_migration("local-migration-1", &local, &[], vec![], initial.revision,)
        .expect("merge local state"));
    let migrated = db.wallpapers().snapshot().expect("migrated snapshot");
    assert_eq!(migrated.preferences, local);
    assert_eq!(migrated.revision, initial.revision + 1);

    assert!(db
        .wallpapers()
        .merge_local_migration("local-migration-1", &local, &[], vec![], initial.revision,)
        .expect("idempotent retry"));
    let retried = db.wallpapers().snapshot().expect("snapshot after retry");
    assert_eq!(retried.revision, migrated.revision);
    assert_eq!(retried.preferences, local);
}

#[test]
fn local_wallpaper_migration_preserves_server_current_configuration_and_saves_local_as_a_preset() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let initial = db.wallpapers().snapshot().expect("initial snapshot");
    let server_choice = crate::models::WallpaperPreferenceValue {
        wallpaper_ids: vec!["anime-night".into()],
        overlay: 62,
        cycle_daily: false,
    };
    assert!(db
        .wallpapers()
        .update_target("stats.monthlyOverview", &server_choice, initial.revision)
        .unwrap());
    let server_state = db.wallpapers().snapshot().expect("server state");
    let mut local = crate::models::default_wallpaper_preferences();
    local.get_mut("today").unwrap().value.wallpaper_ids = vec!["qiguang-rain-platform".into()];

    assert!(db
        .wallpapers()
        .merge_local_migration(
            "local-migration-2",
            &local,
            &[],
            vec![],
            server_state.revision,
        )
        .expect("merge local state into populated server"));
    let merged = db.wallpapers().snapshot().expect("merged snapshot");
    assert_eq!(
        merged.preferences["stats"].surfaces["stats.monthlyOverview"],
        server_choice
    );
    assert!(merged.preferences["today"].value.wallpaper_ids.is_empty());
    assert_eq!(merged.presets.len(), 1);
    assert_eq!(merged.presets[0].preferences, local);
    assert!(merged.presets[0].name.starts_with("本机当前配置"));
}

#[test]
fn legacy_json_archive_import_leaves_existing_wallpaper_state_unchanged() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("wallpaper snapshot");
    let mut assigned = crate::models::default_wallpaper_preferences();
    assigned.get_mut("stats").unwrap().value.wallpaper_ids = vec!["anime-night".into()];
    assert!(db
        .wallpapers()
        .replace_preferences(&assigned, before.revision)
        .unwrap());
    let saved_wallpapers = db.wallpapers().snapshot().expect("assigned wallpapers");

    db.portable_archive()
        .import_json(json!({
            "version": 3,
            "articles": [],
            "reviews": [],
            "knowledge_cards": [],
            "review_items": [],
            "knowledge_projects": [],
        }))
        .expect("import compatible legacy JSON archive");

    let after = db
        .wallpapers()
        .snapshot()
        .expect("wallpapers after JSON import");
    assert_eq!(after.preferences, saved_wallpapers.preferences);
    assert_eq!(after.assets, saved_wallpapers.assets);
    assert_eq!(after.presets, saved_wallpapers.presets);
    assert_eq!(after.revision, saved_wallpapers.revision);
}

#[test]
fn full_package_preserves_changed_shipped_art_as_a_remapped_ordinary_asset() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("initial snapshot");
    let canonical_river = db
        .wallpapers()
        .asset_variant(
            "qiguang-river-tide",
            crate::models::WallpaperAssetVariant::Desktop,
        )
        .unwrap()
        .unwrap();
    let source = before
        .assets
        .iter()
        .find(|asset| asset.id == "qiguang-fog-observatory")
        .unwrap()
        .clone();
    let mut variant = |id: &str, kind| db.wallpapers().asset_variant(id, kind).unwrap().unwrap();
    let desktop = variant(
        "qiguang-fog-observatory",
        crate::models::WallpaperAssetVariant::Desktop,
    );
    let mobile = variant(
        "qiguang-fog-observatory",
        crate::models::WallpaperAssetVariant::Mobile,
    );
    let desktop_thumbnail = variant(
        "qiguang-fog-observatory",
        crate::models::WallpaperAssetVariant::DesktopThumbnail,
    );
    let mobile_thumbnail = variant(
        "qiguang-fog-observatory",
        crate::models::WallpaperAssetVariant::MobileThumbnail,
    );
    let mut packaged = source;
    packaged.id = "qiguang-river-tide".into();
    packaged.is_built_in = true;
    let upload = crate::models::WallpaperAssetUpload {
        metadata: packaged,
        desktop_mime: desktop.0,
        desktop_blob: desktop.1.clone(),
        mobile_mime: Some(mobile.0),
        mobile_blob: Some(mobile.1),
        desktop_thumbnail_mime: desktop_thumbnail.0,
        desktop_thumbnail_blob: desktop_thumbnail.1,
        mobile_thumbnail_mime: Some(mobile_thumbnail.0),
        mobile_thumbnail_blob: Some(mobile_thumbnail.1),
    };
    let mut preferences = crate::models::default_wallpaper_preferences();
    preferences.get_mut("stats").unwrap().value.wallpaper_ids = vec!["qiguang-river-tide".into()];

    assert!(db
        .wallpapers()
        .replace_package(
            &preferences,
            &[],
            1,
            before.revision,
            |_| Ok(upload.clone()),
        )
        .expect("preserve package artwork across app versions"));
    let after = db.wallpapers().snapshot().expect("read imported package");
    let imported_id = &after.preferences["stats"].value.wallpaper_ids[0];
    assert_ne!(imported_id, "qiguang-river-tide");
    assert!(imported_id.starts_with("package-qiguang-river-tide-"));
    assert!(!after
        .assets
        .iter()
        .find(|asset| asset.id == *imported_id)
        .unwrap()
        .cache_version
        .is_empty());
    assert!(
        !after
            .assets
            .iter()
            .find(|asset| asset.id == *imported_id)
            .unwrap()
            .is_built_in
    );
    assert_eq!(
        db.wallpapers()
            .asset_variant(
                "qiguang-river-tide",
                crate::models::WallpaperAssetVariant::Desktop
            )
            .unwrap()
            .unwrap(),
        canonical_river
    );
    assert_eq!(
        db.wallpapers()
            .asset_variant(imported_id, crate::models::WallpaperAssetVariant::Desktop)
            .unwrap()
            .unwrap(),
        (upload.desktop_mime, upload.desktop_blob)
    );
}

#[test]
fn wallpaper_batch_delete_is_atomic_when_one_asset_is_missing() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("initial snapshot");

    assert!(db
        .wallpapers()
        .delete_assets(
            &["anime-night".into(), "missing-wallpaper".into()],
            before.revision
        )
        .is_err());

    let after = db
        .wallpapers()
        .snapshot()
        .expect("state after rejected batch");
    assert_eq!(after.revision, before.revision);
    assert!(after.assets.iter().any(|asset| asset.id == "anime-night"));
}

#[test]
fn wallpaper_full_preference_replace_accepts_builtin_assets_without_changing_defaults() {
    let mut db = Database::new_in_memory().expect("in-memory database");
    let before = db.wallpapers().snapshot().expect("initial snapshot");
    let mut preset = crate::models::default_wallpaper_preferences();
    preset.get_mut("stats").unwrap().value.wallpaper_ids = vec!["qiguang-river-tide".into()];

    assert!(db
        .wallpapers()
        .replace_preferences(&preset, before.revision)
        .expect("apply a read-only built-in preset"));
    let applied = db
        .wallpapers()
        .snapshot()
        .expect("read built-in preset state");
    assert_eq!(
        applied.preferences["stats"].value.wallpaper_ids,
        vec!["qiguang-river-tide"]
    );
    assert!(applied.preferences["today"].value.wallpaper_ids.is_empty());
    assert!(applied.preferences.values().all(|page| page
        .surfaces
        .values()
        .all(|surface| surface.wallpaper_ids.is_empty())));
}
